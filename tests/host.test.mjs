import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import { Readable } from 'node:stream'
import { apply } from '../index.js'

const ID = 'session-aaaaaaaa-1111-2222-3333-444444444444'
const OTHER = 'session-bbbbbbbb-1111-2222-3333-444444444444'

/**
 * Isolated fixture: a temporary session directory that mimics the JSONL
 * backend's on-disk shape (one log generation plus a lock file). No real DSH
 * home or user conversation is touched.
 */
async function fixture(t, options = {}) {
  const root = await fs.mkdtemp(path.join(await fs.realpath(os.tmpdir()), 'purge-regress-'))
  t.after(async () => {
    assert.ok(path.basename(root).startsWith('purge-regress-'))
    await fs.rm(root, { recursive: true, force: true })
  })
  const directory = path.join(root, 'project', ID)
  await fs.mkdir(directory, { recursive: true })
  const work = path.join(root, 'work')
  if (options.workspace) {
    await fs.mkdir(path.join(work, 'sub'), { recursive: true })
    await fs.writeFile(path.join(work, 'sub', 'example.txt'), 'example')
    await fs.writeFile(path.join(work, '.hidden'), 'file')
  }
  const log = path.join(directory, 'session.v4.jsonl.zstd')
  const lock = path.join(directory, 'session.lock')
  if (!options.missingLog) {
    await fs.writeFile(log, 'fixture-log')
    await fs.writeFile(lock, '')
  }

  const archived = new Set(options.unarchived ? [] : [ID])
  const cache = new Map(options.cached === false ? [] : [[ID, { rows: {} }]])
  const calls = { open: 0, close: 0, detach: [], emit: [], unarchive: 0 }
  const routes = new Map()
  const listeners = new Map()
  const cleanups = []
  const records = new Map()
  let registered = true
  let logExistsAtClose = null
  let closeCount = 0

  const stat = async (id) => {
    if (options.statError === id) throw new Error('read failed')
    if (id !== ID) return undefined
    try {
      await fs.stat(log)
    } catch {
      return undefined
    }
    return {
      header: { id, version: 4, createdAt: 1, isSeeded: false, cwd: options.cwd ?? (options.workspace ? work : undefined) },
      formatStatus: 'current',
      revision: 'r1',
      sizeBytes: 11,
      location: { kind: options.kind ?? 'jsonl', path: options.location?.(log) ?? log },
    }
  }

  const ctx = {
    logger: { warn() {} },
    effect: (fn) => cleanups.push(fn()),
    on: (name, listener) => listeners.set(name, listener),
    waterfall: async (name, { sessionId }, next) => {
      assert.equal(name, 'workspace/session-activity')
      if (options.activityError) throw new Error('unavailable')
      return options.activity?.(sessionId) ?? next()
    },
    emit: (name, id) => {
      calls.emit.push([name, id])
      listeners.get(name)?.(id)
      if (options.notifyError) throw new AggregateError([new Error('listener failed')])
    },
    storage: {
      backend: { get: () => ({ kv: { open: async () => ({
        loadAll: async () => ({ tables: { requests: Object.fromEntries(records) } }),
        putRecord: async (_, id, value) => records.set(id, value),
        deleteRecord: async (_, id) => {
          if (options.failConsume === id) throw new Error('storage offline')
          records.delete(id)
        },
        close: async () => {},
      }) } }) },
    },
    webServer: {
      register: (route) => {
        assert.equal(route.auth, 'required')
        routes.set(route.path, route.handler)
        return () => routes.delete(route.path)
      },
    },
    workspaceRegistry: {
      get pinnedSessionIds() { return options.pins ?? [] },
      unpinSession: async id => { options.pins = options.pins.filter(pin => pin !== id) },
      get archivedSessionIds() {
        if (options.archiveFailure) throw new Error('offline')
        return [...archived]
      },
      get: id => ctx.workspaceRegistry.list().find(ws => ws.id === id),
      delete: async id => {
        assert.equal(id, 'ws-1')
        assert.equal(await exists(work), false)
        if (options.fail === 'registry') throw new Error('registry offline')
        registered = false
        return true
      },
      list: () => !registered ? (options.otherWorkspaces ?? []) : [
        {
          id: 'ws-1',
          title: 'workspace',
          ...(options.environment ? { defaultEnvironmentId: options.environment } : { path: options.workspacePath ?? work }),
          sessionIds: options.members ?? (options.workspace ? [ID] : []),
          detachSession: async (id) => {
            if (options.fail === 'workspace') throw new Error('workspace unavailable')
            calls.detach.push(id)
            if (options.members) options.members = options.members.filter(member => member !== id)
          },
        },
        ...(options.otherWorkspaces ?? []),
      ],
      unarchiveSession: async (id) => {
        calls.unarchive += 1
        await listeners.get('workspace/session-unarchiving')({ sessionId: id })
        archived.delete(id)
      },
    },
    agents: { get: id => id === ID && options.status ? { id, status: options.status } : undefined },
    sessions: {
      get: id => id === ID && options.attached ? { id } : undefined,
      flush: async () => true,
    },
    sessionPersistence: {
      stat,
      list: async () => options.snapshots ?? [],
      hasStoredJsonl: async () => options.unreadable ?? false,
      open: async (id, access) => {
        calls.open += 1
        await options.onOpen?.(ctx)
        if (options.lockError) throw new Error('invalid log')
        if (options.owned) {
          const error = new Error('already owned')
          error.name = 'SessionAlreadyOwnedError'
          throw error
        }
        assert.equal(access, 'write')
        return {
          id,
          header: { id, createdAt: 1 },
          access: options.access ?? access,
          close: async () => {
            calls.close += 1
            closeCount += 1
            logExistsAtClose = await fs
              .stat(log)
              .then(() => true)
              .catch(() => false)
            if (options.resurrectOnClose) await fs.writeFile(log, 'resurrected')
          },
        }
      },
    },
    storageDomain: {
      get: (name) =>
        name === 'session_projcache'
          ? {
              table: (table) => ({
                keys: () => cache.keys(),
                get: (id) => cache.get(id),
                delete: async (id) => {
                  if (options.fail === 'cache') throw new Error('cache unavailable')
                  return cache.delete(id)
                },
              }),
            }
          : undefined,
    },
    sessionProjections: { getProjectionsFromCache: () => options.projection },
    sessionQuery: { readTitleSnapshots: async ids => ids.map(id => ({
      status: 'fulfilled', value: { session: { id }, title: { title: 'fallback' } },
    })) },
  }

  async function dispose() {
    while (cleanups.length) await cleanups.pop()()
    listeners.clear()
  }
  async function reload(restart = false) {
    await dispose()
    if (restart) for (const record of records.values()) record.host = '1:0'
    await apply(ctx)
  }
  await reload()
  t.after(dispose)

  async function request(route = 'delete', body = { sessionIds: [ID] }) {
    const req = Readable.from([Buffer.from(JSON.stringify(body))])
    req.method = 'POST'
    req.headers = { host: 'localhost', 'content-type': 'application/json', ...options.headers }
    let status
    let payload
    await routes.get('/dsh-purge-archived/' + route)(req, {
      writeHead: (value) => {
        status = value
      },
      end: (text) => {
        payload = JSON.parse(text)
      },
    }, options.auth === false ? undefined : { principal: { kind: options.role ?? 'owner' } })
    return { status, ...payload }
  }

  return {
    request,
    directory,
    work,
    log,
    lock,
    archived,
    cache,
    calls,
    ctx, listeners, records, reload,
    get closeCount() {
      return closeCount
    },
    get logExistsAtClose() {
      return logExistsAtClose
    },
    stat,
  }
}

const exists = (target) =>
  fs
    .stat(target)
    .then(() => true)
    .catch(() => false)

test('cold archived session is deleted while holding the writer lock', async (t) => {
  const f = await fixture(t, { members: [ID] })
  const result = await f.request()
  assert.equal(result.ok, true, JSON.stringify(result))
  assert.equal(result.results[0].reason, 'archived')
  assert.equal(f.calls.open, 1, 'the backend write lock is taken')
  assert.equal(f.calls.close, 1, 'the lock is released')
  assert.equal(f.logExistsAtClose, false, 'log files are gone before the lock is released')
  assert.equal(await exists(f.log), false)
  assert.equal(await exists(f.lock), true, 'do not unlink a persistent backend lock')
  assert.deepEqual(await fs.readdir(f.directory), ['session.lock'])
  assert.equal(f.cache.has(ID), false, 'projection cache is cleared')
  assert.deepEqual(f.calls.detach, [ID], 'workspace membership is detached')
  assert.equal(f.archived.has(ID), false, 'archive mark is cleared')
  assert.deepEqual(f.calls.emit, [['api-session/removed', ID]])
})

test('desktop metadata is preserved and excluded from the scan and multi-generation purge', async t => {
  const f = await fixture(t)
  const old = path.join(f.directory, 'session.jsonl.zstd')
  await fs.writeFile(old, 'history')
  const before = await f.request('scan', {})
  const metadata = ['.DS_Store', '.localized', 'Thumbs.db', 'desktop.ini',
    '._.DS_Store', '._session.lock', '._session.jsonl.zstd', '._session.v4.jsonl.zstd']
  if (process.platform !== 'win32') metadata.push('Icon\r')
  for (const name of metadata) await fs.writeFile(path.join(f.directory, name), `keep ${name}`)
  const scan = await f.request('scan', {})
  assert.equal(scan.entries[0].problem, undefined)
  assert.deepEqual(scan.entries[0].files.map(file => file.path).sort(), [old, f.log, f.lock].sort())
  assert.equal(scan.totalBytes, before.totalBytes)
  assert.equal(scan.entries[0].updatedAt, before.entries[0].updatedAt)
  const [result] = (await f.request()).results
  assert.equal(result.ok, true)
  assert.deepEqual(result.removed, [old, f.log])
  assert.equal(f.logExistsAtClose, false)
  assert.ok(await exists(f.lock))
  for (const name of metadata) assert.equal(await fs.readFile(path.join(f.directory, name), 'utf8'), `keep ${name}`)
  assert.equal(f.archived.size + f.cache.size, 0)
})

for (const name of ['._notes.txt', '._session.v8.jsonl.zstd', '.DS_Store.bak', 'session.v3.jsonl']) {
  test(`desktop metadata does not relax the directory checks for ${name}`, async t => {
    const f = await fixture(t)
    await fs.writeFile(path.join(f.directory, '.DS_Store'), 'keep')
    const extra = path.join(f.directory, name)
    await fs.writeFile(extra, 'extra')
    const scan = await f.request('scan', {})
    assert.equal(scan.entries[0].problem, `Unrecognized session directory entry: ${name}`)
    assert.equal((await f.request()).ok, false)
    assert.equal(f.calls.open, 0)
    assert.ok(await exists(f.log) && await exists(extra) && f.archived.has(ID))
  })
}

for (const type of ['directory', 'hard link', 'symbolic link']) {
  test(`a ${type} with a metadata name blocks deletion`, async t => {
    const f = await fixture(t)
    const extra = path.join(f.directory, '.DS_Store')
    const target = path.join(path.dirname(f.directory), 'keep')
    if (type === 'directory') await fs.mkdir(extra)
    if (type === 'hard link') {
      await fs.writeFile(target, 'keep')
      await fs.link(target, extra)
    }
    if (type === 'symbolic link') {
      await fs.mkdir(target)
      await fs.symlink(target, extra, process.platform === 'win32' ? 'junction' : 'dir')
    }
    try {
      assert.ok((await f.request('scan', {})).entries[0].problem)
      assert.equal((await f.request()).ok, false)
      assert.equal(f.calls.open, 0)
      assert.ok(await exists(f.log) && f.archived.has(ID))
      await fs.lstat(extra)
    } finally {
      // Windows directory junctions use RemoveDirectory, not DeleteFile.
      if (type === 'symbolic link') {
        if (process.platform === 'win32') await fs.rmdir(extra)
        else await fs.unlink(extra)
      }
    }
  })
}

test('a snapshot without a backend location remains ineligible for deletion', async t => {
  const f = await fixture(t)
  f.ctx.sessionPersistence.root = path.dirname(path.dirname(f.directory))
  f.ctx.sessionPersistence.stat = async id => ({ ...await f.stat(id), location: undefined })
  const scan = await f.request('scan', {})
  assert.ok(scan.entries[0].problem)
  assert.equal(scan.danglingCount, 0)
  assert.equal((await f.request()).ok, false)
  assert.equal(f.calls.open, 0)
  assert.ok(await exists(f.log) && f.archived.has(ID) && f.cache.has(ID))
})

for (const [name, options] of Object.entries({
  'wrong backend': { kind: 'other' },
  'wrong parent': { location: log => path.join(path.dirname(path.dirname(log)), path.basename(log)) },
  'wrong filename': { location: log => path.join(path.dirname(log), 'notes.txt') },
})) {
  test(`reject ${name} without deleting files or metadata`, async t => {
    const f = await fixture(t, options)
    assert.equal((await f.request()).ok, false)
    assert.equal(f.calls.open, 0)
    assert.equal(await fs.readFile(f.log, 'utf8'), 'fixture-log')
    assert.ok(f.archived.has(ID) && f.cache.has(ID))
    assert.deepEqual(f.calls.emit, [])
  })
}
for (const type of ['file', 'directory']) {
  test(`unknown ${type} aborts before the first unlink`, async t => {
    const f = await fixture(t)
    const extra = path.join(f.directory, 'zzz-personal')
    if (type === 'file') await fs.writeFile(extra, 'keep'); else await fs.mkdir(extra)
    const old = path.join(f.directory, 'session.jsonl.zstd')
    await fs.writeFile(old, 'old')
    assert.equal((await f.request()).ok, false)
    assert.equal(f.calls.open, 0)
    assert.ok(await exists(extra) && await exists(f.log) && await exists(old))
    assert.ok(f.cache.has(ID) && f.archived.has(ID))
    assert.deepEqual(f.calls.emit, [])
  })
}
for (const fail of ['cache', 'workspace']) {
  test(`${fail} failure keeps the entry visible and retry finishes cleanup`, async t => {
    const options = { fail, members: [ID] }
    const f = await fixture(t, options)
    const first = await f.request()
    assert.equal(first.results[0].code, 'CLEANUP_INCOMPLETE')
    assert.equal(await exists(f.log), false)
    assert.ok(f.archived.has(ID))
    assert.equal(f.calls.unarchive, 0)
    assert.deepEqual(f.calls.emit, [])
    options.fail = null
    assert.equal((await f.request()).ok, true)
    assert.equal(f.calls.open, 1)
    assert.equal(f.cache.has(ID) || f.archived.has(ID), false)
    assert.deepEqual(f.calls.emit, [['api-session/removed', ID]])
  })
}

test('a running session is refused before any lock or deletion', async (t) => {
  const f = await fixture(t, { status: 'running' })
  const result = await f.request()
  assert.equal(result.ok, false)
  assert.equal(result.results[0].code, 'SESSION_ACTIVE')
  assert.equal(f.calls.open, 0)
  assert.equal(await exists(f.log), true)
})

test('a writer owned by someone else is reported as in use', async (t) => {
  const f = await fixture(t, { owned: true })
  const result = await f.request()
  assert.equal(result.results[0].code, 'SESSION_IN_USE')
  assert.equal(await exists(f.log), true)
})

test('an unarchived conversation is never deleted', async (t) => {
  const f = await fixture(t, { unarchived: true })
  const result = await f.request()
  assert.equal(result.ok, false)
  assert.equal(result.results[0].code, 'NOT_ARCHIVED')
  assert.equal(f.calls.open, 0)
  assert.equal(await exists(f.log), true)
})

test('a resurrected log is detected and registry state is left untouched', async (t) => {
  const f = await fixture(t, { resurrectOnClose: true })
  const result = await f.request()
  assert.equal(result.ok, false)
  assert.equal(result.results[0].code, 'LOG_STILL_PRESENT')
  assert.equal(f.archived.has(ID), true, 'archive mark survives for a retry')
  assert.equal(f.calls.detach.length, 0)
})

test('a dangling entry only clears registry and cache', async (t) => {
  const f = await fixture(t, { missingLog: true })
  const result = await f.request()
  assert.equal(result.ok, true, JSON.stringify(result))
  assert.equal(result.results[0].reason, 'dangling')
  assert.equal(f.calls.open, 0, 'no lock is needed without a stored log')
  assert.equal(f.cache.has(ID), false)
  assert.equal(f.archived.has(ID), false)
})

test('scan reports real locations, cache state and deletion availability', async (t) => {
  const f = await fixture(t)
  const result = await f.request('scan', {})
  assert.equal(result.ok, true)
  assert.equal(result.deletionAvailable, true)
  const entry = result.entries.find((item) => item.sessionId === ID)
  assert.equal(entry.logFound, true)
  assert.equal(entry.cacheFound, true)
  assert.deepEqual(entry.directories, [f.directory])
  assert.equal(entry.sizeBytes, 11, 'the lock file does not count toward size')
  assert.equal(entry.files.some((file) => file.path.endsWith('session.lock')), true)
})

test('unauthenticated requests are rejected', async (t) => {
  const f = await fixture(t, { auth: false })
  assert.equal((await f.request()).status, 401)
  assert.equal((await f.request('scan', {})).status, 401)
  assert.equal(await exists(f.log), true)
})

test('an unreadable archive state blocks scan and deletion', async (t) => {
  const f = await fixture(t, { archiveFailure: true })
  assert.equal((await f.request('scan', {})).ok, false)
  const result = await f.request()
  assert.equal(result.ok, false)
  assert.equal(f.calls.open, 0)
  assert.equal(await exists(f.log), true)
})

test('duplicate ids run once and malformed ids reject the batch', async (t) => {
  const f = await fixture(t)
  const dup = await f.request('delete', { sessionIds: [ID, ID] })
  assert.equal(dup.results.length, 1)
  const g = await fixture(t)
  const bad = await g.request('delete', { sessionIds: [ID, '../escape'] })
  assert.equal(bad.status, 400)
  assert.equal(await exists(g.log), true)
})

test('an unrelated id is not deleted by another id', async (t) => {
  const f = await fixture(t)
  const result = await f.request('delete', { sessionIds: [OTHER] })
  assert.equal(result.results[0].code, 'NOT_ARCHIVED')
  assert.equal(await exists(f.log), true)
})

const defer = f => f.request('delete', { sessionIds: [ID], restartIds: [ID] })

async function lazySession(t) {
  const f = await fixture(t, { missingLog: true })
  const header = { id: ID, version: 4, createdAt: 1, isSeeded: false }
  const session = { id: ID, header }
  const snapshot = { header, revision: 'pending' }
  f.ctx.sessions.get = id => id === ID ? session : undefined
  f.ctx.sessionPersistence.stat = async id => (await f.stat(id)) ?? (id === ID ? snapshot : undefined)
  f.ctx.sessionPersistence.list = async () => [await f.ctx.sessionPersistence.stat(ID)]
  f.ctx.sessions.flush = async target => {
    assert.equal(target, session)
    await fs.writeFile(f.log, 'materialized')
    return true
  }
  return f
}

test('a lazy JSONL session stays read-only on scan and needs explicit restart consent', async t => {
  const f = await lazySession(t)
  const scan = await f.request('scan')
  assert.equal(scan.entries[0].problem, undefined)
  assert.equal(scan.entries[0].unmaterialized, true)
  assert.equal(scan.entries[0].logFound, undefined)
  assert.equal(scan.danglingCount, 0)
  assert.equal((await f.request()).results[0].code, 'SESSION_RESIDENT')
  assert.equal((await f.request('delete', { sessionId: ID, missingIds: [ID] })).ok, false)
  assert.equal(await exists(f.log), false)
  assert.equal(f.records.size, 0)
  assert.equal((await defer(f)).results[0].reason, 'deferred')
  assert.equal(await fs.readFile(f.log, 'utf8'), 'materialized')
  assert.equal(f.records.size, 1)
  f.ctx.sessions.get = () => undefined
  f.ctx.sessionPersistence.stat = f.stat
  await f.reload(true)
  assert.equal(await exists(f.log), false)
  assert.equal(f.archived.size + f.records.size, 0)
})

test('scan rechecks a JSONL log published between list and the existence probe', async t => {
  const f = await lazySession(t)
  f.ctx.sessionPersistence.hasStoredJsonl = async () => {
    await fs.writeFile(f.log, 'published')
    return true
  }
  const [row] = (await f.request('scan')).entries
  assert.equal(row.problem, undefined)
  assert.equal(row.logFound, true)
  assert.equal(row.unmaterialized, undefined)
  assert.equal(row.files[0].path, f.log)
  assert.equal(await fs.readFile(f.log, 'utf8'), 'published')
})

for (const change of ['wrong session', 'existing artifact', 'no listener', 'no path', 'replaced', 'active']) {
  test(`lazy JSONL refuses restart deletion: ${change}`, async t => {
    const f = await lazySession(t)
    const session = f.ctx.sessions.get(ID)
    if (change === 'wrong session') session.header = { ...session.header, createdAt: 2 }
    if (change === 'existing artifact') f.ctx.sessionPersistence.hasStoredJsonl = async () => true
    const flush = f.ctx.sessions.flush
    let attempts = 0
    f.ctx.sessions.flush = async target => {
      attempts++
      if (change === 'no listener') return false
      if (change === 'no path') return true
      await flush(target)
      if (change === 'replaced') f.ctx.sessionPersistence.stat = async id => ({ ...await f.stat(id), header: { id, createdAt: 2 } })
      if (change === 'active') f.ctx.agents.get = () => ({ id: ID, status: 'running' })
      return true
    }
    assert.equal((await defer(f)).ok, false)
    assert.equal(attempts, ['wrong session', 'existing artifact'].includes(change) ? 0 : 1)
    assert.equal(f.records.size + f.calls.open, 0)
    assert.ok(f.archived.has(ID) && f.cache.has(ID))
  })
}

test('new and updated metadata do not invalidate restart deletion or get removed', async t => {
  const options = { status: 'idle' }
  const f = await fixture(t, options)
  const finder = path.join(f.directory, '.DS_Store')
  const sidecar = path.join(f.directory, '._session.v4.jsonl.zstd')
  await fs.writeFile(finder, 'old')
  assert.equal((await defer(f)).ok, true)
  await fs.writeFile(finder, 'updated')
  await fs.writeFile(sidecar, 'keep')
  options.status = undefined
  await f.reload(true)
  assert.equal(f.calls.open, 1)
  assert.equal(await exists(f.log), false)
  assert.equal(await fs.readFile(finder, 'utf8'), 'updated')
  assert.equal(await fs.readFile(sidecar, 'utf8'), 'keep')
  assert.equal(f.archived.size + f.cache.size + f.records.size, 0)
})

for (const resident of [{ status: 'idle', attached: true }, { attached: true }]) {
  test(`idle ${resident.status ? 'Agent' : 'Session'} is selectable, requires consent and purges on a new Host`, async t => {
    const options = { ...resident, owned: true }
    const f = await fixture(t, options)
    const scan = await f.request('scan', {})
    assert.equal(scan.deferAvailable, true)
    assert.equal(scan.entries[0].live, false)
    assert.equal(scan.entries[0].resident, true)
    assert.equal((await f.request()).results[0].code, 'SESSION_RESIDENT')
    assert.equal(f.records.size, 0)
    assert.equal((await defer(f)).results[0].reason, 'deferred')
    assert.equal((await defer(f)).results[0].code, 'ALREADY_PENDING')
    assert.equal((await f.request('scan', {})).entries[0].pending, true)
    assert.ok(f.archived.has(ID) && f.cache.has(ID) && await exists(f.log))
    Object.assign(options, { status: undefined, attached: false, owned: false })
    await f.reload()
    assert.equal(f.calls.open, 0, 'reloading the plugin is not a restart')
    assert.ok(f.records.has(ID))
    await f.reload(true)
    assert.equal(f.records.size, 0)
    assert.equal(await exists(f.log), false)
    assert.equal(f.calls.open, 1)
    assert.equal(f.calls.close, 1)
    assert.equal(f.archived.size, 0)
    assert.equal(f.cache.size, 0)
    assert.deepEqual(f.calls.emit, [['api-session/removed', ID]])
  })
}

for (const reason of ['undo', 'unarchive', 'changed log', 'new generation', 'expired', 'active', 'occupied', 'loaded', 'invalid record']) {
  test(`restart skips ${reason} without silently retrying later`, async t => {
    const options = { status: 'idle' }
    const f = await fixture(t, options)
    assert.equal((await defer(f)).ok, true)
    options.status = undefined
    if (reason === 'undo') assert.equal((await f.request('cancel', { sessionId: ID })).ok, true)
    if (reason === 'unarchive') {
      await f.ctx.workspaceRegistry.unarchiveSession(ID)
      assert.equal(f.records.size, 0)
      f.archived.add(ID)
    }
    if (reason === 'changed log') await fs.appendFile(f.log, 'new event')
    if (reason === 'new generation') await fs.writeFile(path.join(f.directory, 'session.v3.jsonl.zstd'), 'old')
    if (reason === 'expired') f.records.get(ID).confirmedAt = Date.now() - 8 * 86400000
    if (reason === 'active') options.activity = () => [{ kind: 'job' }]
    if (reason === 'occupied') options.owned = true
    if (reason === 'loaded') options.attached = true
    if (reason === 'invalid record') f.records.get(ID).identity = null
    await f.reload(true)
    assert.equal(f.records.size, 0)
    if (reason === 'occupied') assert.equal((await f.request('scan', {})).entries[0].deferredFailure, 'SESSION_IN_USE')
    Object.assign(options, { owned: false, activity: undefined, attached: false })
    await f.reload(true)
    assert.ok(await exists(f.log) && f.archived.has(ID) && f.cache.has(ID))
    assert.deepEqual(f.calls.detach, [])
  })
}

for (const kind of ['turn', 'job', 'subagent', 'schedule']) {
  test(`active ${kind} blocks immediate and restart deletion`, async t => {
    const f = await fixture(t, { activity: () => [{ kind }] })
    const entry = (await f.request('scan', {})).entries[0]
    assert.equal(entry.live, true)
    assert.deepEqual(entry.activity, [kind])
    assert.equal((await f.request()).results[0].code, 'SESSION_ACTIVE')
    assert.equal((await defer(f)).results[0].code, 'SESSION_ACTIVE')
    assert.equal(f.records.size + f.calls.open, 0)
  })
}

for (const change of ['restored', 'running', 'read handle', 'failed activity check', 'changed log', 'resident']) {
  test(`writer is always closed without deletion when recheck detects ${change}`, async t => {
    const options = { onOpen: async ctx => {
      if (change === 'restored') await ctx.workspaceRegistry.unarchiveSession(ID)
      if (change === 'running') options.status = 'running'
      if (change === 'read handle') options.access = 'read'
      if (change === 'failed activity check') options.activityError = true
      if (change === 'changed log') await fs.appendFile(f.log, 'changed')
      if (change === 'resident') options.attached = true
    } }
    const f = await fixture(t, options)
    assert.equal((await f.request()).ok, false)
    assert.equal(f.calls.close, 1)
    assert.ok(await exists(f.log) && f.cache.has(ID))
    assert.deepEqual(f.calls.detach, [])
  })
}

test('scans only archived rows and isolates errors from healthy titles and details', async t => {
  const f = await fixture(t, { members: [ID, OTHER], statError: OTHER, projection: { values: { title: 'cached' } } })
  assert.equal((await f.request('scan', {})).entries.length, 1)
  f.archived.add(OTHER)
  const scan = await f.request('scan', {})
  assert.equal(scan.entries[0].title, 'cached')
  assert.equal(scan.entries[0].header.formatVersion, 4)
  assert.equal(scan.entries[0].cacheFound, true)
  assert.match(scan.entries[1].problem, /read failed/)
  assert.equal(scan.danglingCount, 0)
  assert.equal((await f.request()).ok, true)
})

test('an unreadable log is never treated as a missing log', async t => {
  const f = await fixture(t, { missingLog: true, unreadable: true })
  assert.equal((await f.request('scan', {})).entries[0].problem, 'UNREADABLE_LOG')
  assert.equal((await f.request()).ok, false)
  assert.ok(f.archived.has(ID) && f.cache.has(ID))
})

test('missing-log confirmation cannot authorize removing a newly present log', async t => {
  const f = await fixture(t)
  assert.equal((await f.request('delete', { sessionId: ID, missingIds: [ID] })).results[0].code, 'SESSION_CHANGED')
  assert.equal(f.calls.open, 0)
  assert.ok(await exists(f.log))
})

test('writer failures retain diagnostics distinct from activity', async t => {
  const f = await fixture(t, { lockError: true })
  const [row] = (await f.request()).results
  assert.equal(row.code, 'LOCK_UNAVAILABLE')
  assert.match(row.message, /invalid log/)
})

test('unknown activity or agent status fails closed', async t => {
  for (const options of [{ activityError: true }, { status: 'other' }]) {
    const f = await fixture(t, options)
    assert.ok((await f.request('scan', {})).entries[0].problem)
    assert.equal((await defer(f)).results[0].code, 'ACTIVITY_UNAVAILABLE')
    assert.equal(f.calls.open + f.records.size, 0)
  }
})

test('owner Peer, same origin and JSON are required on all routes', async t => {
  const options = { role: 'guest' }
  const f = await fixture(t, options)
  for (const route of ['scan', 'delete', 'cancel', 'workspace-preview', 'history']) {
    options.role = 'guest'
    options.headers = {}
    assert.equal((await f.request(route)).status, 403)
    options.role = 'owner'
    options.headers = { origin: 'https://elsewhere.invalid' }
    assert.equal((await f.request(route)).status, 403)
    options.headers = { 'content-type': 'application/json-other' }
    assert.equal((await f.request(route)).status, 415)
  }
  assert.equal(f.calls.open, 0)
})

test('notification errors do not suggest repeating an already committed purge', async t => {
  const f = await fixture(t, { notifyError: true })
  const [result] = (await f.request()).results
  assert.ok(result.ok && result.warnings.length === 1)
  assert.equal(f.archived.size, 0)
})

const historyPreview = f => f.request('history', { action: 'preview' })
const historyClean = (f, plan) => f.request('history', { action: 'clean', token: plan.token })
const orphan = async (t, options = {}) => {
  const f = await fixture(t, options)
  f.cache.set(OTHER, { rows: { title: 'sensitive title' } })
  return f
}

test('residue review is read-only and only clears verified absent records, not surviving chats or files', async t => {
  const opts = { workspace: true, pins: [OTHER], members: [ID, OTHER] }
  const f = await orphan(t, opts)
  const plan = await historyPreview(f)
  assert.equal(plan.status, 200)
  assert.deepEqual(plan.rows, [{ id: OTHER, cache: true, pin: true, workspaces: 1 }])
  assert.ok(plan.token && !JSON.stringify(plan).includes('sensitive title'))
  assert.equal(f.cache.size, 2)
  assert.deepEqual(opts.pins, [OTHER])
  assert.equal((await historyClean(f, plan)).cleaned, 1)
  assert.deepEqual(opts.members, [ID])
  assert.deepEqual(opts.pins, [])
  assert.deepEqual([...f.cache.keys()], [ID])
  assert.equal(f.calls.open + f.calls.unarchive, 0)
  assert.ok(f.archived.has(ID) && await exists(f.log) && await exists(path.join(f.work, '.hidden')))
  assert.equal((await historyClean(f, plan)).code, 'HISTORY_EXPIRED')
})

test('residue scan works without an archive and protects an unarchived chat with storage', async t => {
  const f = await orphan(t, { unarchived: true })
  assert.deepEqual((await historyPreview(f)).rows.map(r => r.id), [OTHER])
  assert.ok(await exists(f.log) && f.cache.has(ID))
})

for (const reason of ['log', 'listed', 'resident', 'archived', 'cache changed', 'writer', 'unreadable',
  'activity', 'missing probe', 'new pin', 'storage replaced', 'new review', 'expired', 'stat error']) {
  test(`history plan protects the target on ${reason}`, async t => {
    const options = {}
    const f = await orphan(t, options)
    const plan = await historyPreview(f)
    const backend = f.ctx.sessionPersistence
    assert.ok(plan.token)
    if (reason === 'log') backend.stat = async () => ({ header: { id: OTHER } })
    if (reason === 'listed') options.snapshots = [{ header: { id: OTHER } }]
    if (reason === 'resident') f.ctx.sessions.get = () => ({})
    if (reason === 'archived') f.archived.add(OTHER)
    if (reason === 'cache changed') f.cache.get(OTHER).rows.title = 'recent'
    if (reason === 'writer') backend.reserveDeletion = async () => { throw new Error('busy') }
    if (reason === 'unreadable') options.unreadable = true
    if (reason === 'activity') options.activity = () => [{ kind: 'schedule' }]
    if (reason === 'missing probe') delete backend.hasStoredJsonl
    if (reason === 'new pin') options.pins = [OTHER]
    if (reason === 'storage replaced') backend.identity = Symbol()
    if (reason === 'new review') await historyPreview(f)
    if (reason === 'stat error') options.statError = OTHER
    if (reason === 'expired') {
      const now = Date.now()
      t.mock.method(Date, 'now', () => now + 301000)
    }
    const result = await historyClean(f, plan)
    assert.ok(!result.ok || (result.cleaned === 0 && result.failed + result.skipped === 1), JSON.stringify(result))
    assert.ok(f.cache.has(OTHER) && f.cache.has(ID) && await exists(f.log))
    assert.equal(f.calls.open, 0)
  })
}

test('history cleanup never accepts arbitrary paths, targets, or a recycled preview', async t => {
  const f = await orphan(t)
  const plan = await historyPreview(f)
  for (const extra of [{ path: f.work }, { sessionId: ID }, { rows: plan.rows }]) {
    assert.equal((await f.request('history', { action: 'clean', token: plan.token, ...extra })).status, 400)
  }
  assert.equal((await f.request('history', { action: 'clean', token: 'bad' })).status, 409)
  assert.ok(f.cache.has(OTHER))
  await f.reload()
  assert.equal((await historyClean(f, plan)).code, 'HISTORY_EXPIRED')
})

test('several filtered workspace members cannot be implicitly pruned by one review', async t => {
  const f = await orphan(t)
  const get = f.ctx.storageDomain.get
  f.ctx.storageDomain.get = name => name === 'workspace' ? {
    table: () => ({ get: () => ({ sessionIds: [ID, OTHER] }) }),
  } : get(name)
  const plan = await historyPreview(f)
  assert.equal(plan.rows.length, 0)
  assert.equal(plan.skipped, 1)
  assert.equal(f.calls.detach.length, 0)
})

test('a reservation for a missing chat is released without deleting its storage', async t => {
  const f = await orphan(t)
  const calls = []
  f.ctx.sessionPersistence.reserveDeletion = async id => {
    calls.push(id)
    return { delete: async () => calls.push('delete'), release: async () => calls.push('release') }
  }
  assert.equal((await historyClean(f, await historyPreview(f))).cleaned, 1)
  assert.deepEqual(calls, [OTHER, 'release'])
})

for (const mode of ['disabled', 'unused', 'synced', 'failed']) {
  test(`history uses the public search method only on confirmation: ${mode}`, async t => {
    const f = await fixture(t)
    const query = f.ctx.sessionQuery
    query.config = { path: ':memory:', openAt: mode === 'disabled' ? 'never' : mode === 'unused' ? 'first-search' : 'startup' }
    let calls = 0
    query.searchSessions = async (args, options) => {
      calls++
      assert.equal(args.limit, 1)
      assert.match(args.query, /^[0-9a-f]{32}$/)
      assert.ok(options.signal)
      if (mode === 'failed') throw new Error('not ready')
      return { items: [] }
    }
    const plan = await historyPreview(f)
    assert.equal(calls, 0)
    assert.equal(plan.rows.length, 0)
    if (['disabled', 'unused'].includes(mode)) {
      assert.equal(plan.token, undefined)
      assert.equal(plan.search, mode)
    } else {
      assert.equal((await historyClean(f, plan)).search, mode)
      assert.equal(calls, 1)
    }
    assert.equal(f.calls.open, 0)
  })
}

test('one index sync per committed batch, none for scans, unauthorized or merely queued requests', async t => {
  const options = { status: 'idle' }
  const f = await fixture(t, options)
  let syncs = 0
  Object.assign(f.ctx.sessionQuery, {
    config: { openAt: 'startup', path: ':memory:' },
    searchSessions: async () => { syncs++; return { items: [] } },
  })
  await f.request('scan', {})
  await f.request('delete', { sessionId: OTHER })
  assert.equal((await defer(f)).ok, true)
  assert.equal(syncs, 0)
  options.status = undefined
  await f.reload(true)
  await f.request('scan', {})
  assert.equal(syncs, 1)
  f.archived.add(ID)
  f.archived.add(OTHER)
  const batch = await f.request('delete', { sessionIds: [ID, OTHER], missingIds: [ID, OTHER] })
  assert.equal(batch.search, 'synced')
  assert.equal(syncs, 2)
})

test('failure to reconcile search does not turn an irreversible purge into a retry', async t => {
  const f = await fixture(t)
  f.ctx.sessionQuery.config = { path: ':memory:', openAt: 'startup' }
  f.ctx.sessionQuery.searchSessions = async () => { throw new Error('index locked') }
  const outcome = await f.request()
  assert.equal(outcome.ok, true)
  assert.equal(outcome.search, 'failed')
  assert.equal(f.archived.size, 0)
  assert.equal(await exists(f.log), false)
  assert.equal(f.calls.open, 1)
})

test('history plans cannot expand beyond one batch or include a late cache entry', async t => {
  const f = await fixture(t)
  for (let i = 0; i < 101; i++) f.cache.set(`session-cccccccc-1111-2222-3333-${String(i).padStart(12, '0')}`, { rows: {} })
  const plan = await historyPreview(f)
  assert.equal(plan.rows.length, 100)
  assert.equal(plan.more, true)
  f.cache.set(OTHER, { rows: {} })
  const result = await historyClean(f, plan)
  assert.equal(result.cleaned, 100)
  assert.equal(f.cache.size, 3)
  assert.ok(f.cache.has(OTHER) && f.cache.has(ID))
})

test('0.4 native reservation deletes backend-only logs without opening a writer', async t => {
  const f = await fixture(t)
  let released = 0
  f.ctx.sessionPersistence.capabilities = () => ({ delete: true })
  f.ctx.sessionPersistence.reserveDeletion = async id => {
    assert.equal(id, ID)
    return { delete: async () => { await fs.unlink(f.log) }, release: async () => { released++ } }
  }
  assert.ok((await f.request()).ok)
  assert.equal(released, 1)
  assert.equal(f.calls.open, 0)
})

test('a new unknown file aborts native retirement and releases the reservation', async t => {
  const f = await fixture(t)
  const calls = []
  f.ctx.sessionPersistence.capabilities = () => ({ delete: true })
  f.ctx.sessionPersistence.reserveDeletion = async () => {
    await fs.writeFile(path.join(f.directory, 'personal'), 'keep')
    return { delete: async () => calls.push('delete'), release: async () => calls.push('release') }
  }
  assert.equal((await f.request()).ok, false)
  assert.deepEqual(calls, ['release'])
  assert.ok(await exists(f.log) && f.archived.has(ID))
})

const previewWork = (f, restart = false) => f.request('workspace-preview', { sessionId: ID, restart })
const previewRemoval = (f, restart = false) => f.request('workspace-preview', { sessionId: ID, restart, removeWorkspace: true })
const confirmRemoval = (f, plan, restart = false) => f.request('delete', {
  sessionId: ID, workspace: { token: plan.token, name: plan.preview.name, removeWorkspace: true }, restartIds: restart ? [ID] : [],
})

test('only the last chat may remove the workspace, including files left by other chats', async t => {
  const options = { workspace: true, members: [ID, OTHER] }
  const f = await fixture(t, options)
  assert.equal((await f.request('scan')).entries[0].workspaceMemberCount, 2)
  assert.equal((await previewRemoval(f)).code, 'WORKSPACE_SHARED')
  options.members = [ID]
  const plan = await previewRemoval(f)
  assert.equal(plan.preview.removeWorkspace, true)
  assert.equal(plan.preview.files, 2)
  const result = await confirmRemoval(f, plan)
  assert.equal(result.results[0].workspaceRemoved, true, JSON.stringify(result))
  assert.equal(await exists(f.work), false)
  assert.equal(f.ctx.workspaceRegistry.get('ws-1'), undefined)
  assert.equal(f.archived.size + f.cache.size, 0)
})

test('hidden workspace members block removal, including after a successful preview', async t => {
  const f = await fixture(t, { workspace: true })
  const get = f.ctx.storageDomain.get
  const sessionIds = [ID]
  f.ctx.storageDomain.get = name => name === 'workspace'
    ? { table: () => ({ get: () => ({ sessionIds }) }) } : get(name)
  const preview = await previewRemoval(f)
  assert.ok(preview.ok)
  sessionIds.push(OTHER)
  assert.equal((await confirmRemoval(f, preview)).results[0].code, 'WORKSPACE_RESIDUE')
  assert.equal((await previewWork(f)).code, 'WORKSPACE_RESIDUE')
  assert.equal((await f.request()).results[0].code, 'WORKSPACE_RESIDUE')
  assert.equal(f.calls.open, 0)
  assert.deepEqual(f.calls.detach, [])
  assert.ok(await exists(f.log) && await exists(path.join(f.work, '.hidden')))
})

test('0.4 detaches a missing archived member from its durable owner only', async t => {
  const unrelated = []
  const f = await fixture(t, { missingLog: true, otherWorkspaces: [
    { id: 'ws-2', sessionIds: [], detachSession: async id => unrelated.push(id) },
  ] })
  const registry = f.ctx.workspaceRegistry
  registry.environments = {}
  registry.resolveBySession = id => id === ID ? registry.get('ws-1') : undefined
  const get = f.ctx.storageDomain.get
  f.ctx.storageDomain.get = name => name === 'workspace'
    ? { table: () => ({ get: key => ({ sessionIds: [key === 'ws-1' ? ID : OTHER] }) }) } : get(name)
  assert.equal((await f.request()).ok, true)
  assert.deepEqual(f.calls.detach, [ID])
  assert.deepEqual(unrelated, [])
})

test('an empty-only token cannot remove the root, and vice versa', async t => {
  const f = await fixture(t, { workspace: true })
  const empty = await previewWork(f)
  assert.equal((await confirmRemoval(f, empty)).results[0].code, 'WORKSPACE_CONFIRMATION_REQUIRED')
  const remove = await previewRemoval(f)
  const mismatch = await f.request('delete', { sessionId: ID, workspace: { token: remove.token, name: 'work' } })
  assert.equal(mismatch.results[0].code, 'WORKSPACE_CONFIRMATION_REQUIRED')
  assert.equal((await confirmRemoval(f, remove)).ok, false)
  assert.ok(await exists(f.log) && await exists(f.work))
})

test('0.4 checks all resources of other workspaces, not just their main directories', async t => {
  const options = { workspace: true, environment: 'env1', otherWorkspaces: [
    { id: 'ws-2', defaultEnvironmentId: 'env2', sessionIds: [] },
  ] }
  const f = await fixture(t, options)
  const other = path.join(path.dirname(f.work), 'other')
  const dirs = { env1: [f.work], env2: [other] }
  f.ctx.workspaceRegistry.environments = {
    get: id => ({ id, resources: dirs[id].map(path => ({ kind: 'dir', path })) }),
    mainDirectory: id => dirs[id][0],
  }
  const plan = await previewRemoval(f)
  dirs.env2.push(path.join(f.work, 'sub'))
  assert.equal((await confirmRemoval(f, plan)).results[0].code, 'WORKSPACE_SHARED')
  dirs.env2 = [f.work]
  assert.equal((await previewRemoval(f)).code, 'WORKSPACE_SHARED')
  dirs.env2 = [other]
  dirs.env1.push(other)
  assert.equal((await previewRemoval(f)).code, 'WORKSPACE_MULTIPLE_DIRECTORIES')
  dirs.env1 = [path.join(f.work, 'sub')]
  assert.equal((await previewRemoval(f)).code, 'WORKSPACE_UNVERIFIED')
  assert.ok(await exists(f.log) && await exists(f.work))
})

test('a member arriving during the final activity check blocks even the first log unlink', async t => {
  const options = { workspace: true }
  const f = await fixture(t, options)
  const plan = await previewRemoval(f)
  options.onOpen = () => {
    options.activity = () => { options.members = [ID, OTHER]; return [] }
  }
  const result = await confirmRemoval(f, plan)
  assert.equal(result.results[0].code, 'WORKSPACE_SHARED')
  assert.equal(f.closeCount, 1)
  assert.ok(await exists(f.log) && await exists(path.join(f.work, '.hidden')))
  assert.ok(f.ctx.workspaceRegistry.get('ws-1'))
})

for (const arrival of ['file', 'member']) {
  test(`a late ${arrival} prevents removing the reviewed root and registration`, async t => {
    const options = { workspace: true }
    const f = await fixture(t, options)
    const plan = await previewRemoval(f)
    const newcomer = path.join(f.work, 'unreviewed')
    const original = fs.rmdir
    t.mock.method(fs, 'rmdir', async (dir, ...args) => {
      const result = await original(dir, ...args)
      if (dir === path.join(f.work, 'sub')) {
        if (arrival === 'file') await fs.writeFile(newcomer, 'keep')
        else options.members = [ID, OTHER]
      }
      return result
    })
    const outcome = await confirmRemoval(f, plan)
    assert.equal(outcome.results[0].code, 'WORKSPACE_INCOMPLETE', JSON.stringify(outcome))
    assert.ok(f.archived.has(ID) && f.ctx.workspaceRegistry.get('ws-1') && await exists(f.work))
    if (arrival === 'file') assert.equal(await fs.readFile(newcomer, 'utf8'), 'keep')
  })
}

test('remove requests reject malformed scope and never accept client-selected paths', async t => {
  const f = await fixture(t, { workspace: true })
  const plan = await previewRemoval(f)
  const workspace = { token: plan.token, name: 'work', removeWorkspace: true }
  for (const body of [
    { sessionId: ID, removeWorkspace: true },
    { sessionId: ID, workspace: { ...workspace, path: f.directory } },
    { sessionId: ID, workspace: { ...workspace, removeWorkspace: 'true' } },
    { sessionIds: [ID, OTHER], workspace },
    { sessionId: ID, missingIds: [ID], workspace },
  ]) assert.equal((await f.request('delete', body)).status, 400)
  assert.equal((await f.request('workspace-preview', { sessionId: ID, restart: false, path: f.work })).status, 400)
  assert.equal(f.calls.open, 0)
  assert.ok(await exists(f.log) && await exists(f.work))
})

for (const change of ['none', 'new member', 'undo', 'downgrade', 'invalid scope', 'edited file']) {
  test(`restart deletion of the root and registration: ${change}`, async t => {
    const options = { workspace: true, attached: true }
    const f = await fixture(t, options)
    const plan = await previewRemoval(f, true)
    assert.equal((await confirmRemoval(f, plan, true)).results[0].pendingRemoval, true)
    assert.equal((await f.request('scan')).entries[0].pendingRemoval, true)
    if (change === 'new member') options.members = [OTHER, ID]
    if (change === 'undo') await f.request('cancel', { sessionId: ID })
    if (change === 'downgrade') delete f.records.get(ID).removeWorkspace
    if (change === 'invalid scope') f.records.get(ID).removeWorkspace = 'yes'
    if (change === 'edited file') await fs.writeFile(path.join(f.work, '.hidden'), 'edited')
    options.attached = false
    await f.reload(true)
    assert.equal(await exists(f.log), change !== 'none')
    assert.equal(await exists(f.work), change !== 'none')
    assert.equal(Boolean(f.ctx.workspaceRegistry.get('ws-1')), change !== 'none')
    assert.equal(f.records.size, 0)
  })
}

test('failed deregistration is not presented as a completed workspace deletion', async t => {
  const f = await fixture(t, { workspace: true, fail: 'registry' })
  const outcome = await confirmRemoval(f, await previewRemoval(f))
  assert.equal(outcome.results[0].code, 'WORKSPACE_REGISTRY_INCOMPLETE')
  assert.equal(await exists(f.work), false)
  assert.ok(f.archived.has(ID) && f.ctx.workspaceRegistry.get('ws-1'))
})

test('a backend that opts out of deletion cannot be overridden by the JSONL probe', async t => {
  const f = await fixture(t, { workspace: true })
  f.ctx.sessionPersistence.capabilities = () => ({ delete: false })
  assert.equal((await f.request('scan')).deletionAvailable, false)
  assert.equal((await previewRemoval(f)).code, 'UNSUPPORTED_SAFE_DELETE')
  assert.equal((await f.request()).results[0].code, 'UNSUPPORTED_SAFE_DELETE')
  assert.ok(await exists(f.log) && await exists(f.work))
})

const confirmWork = (f, plan, restart = false) => f.request('delete', {
  sessionId: ID, workspace: { token: plan.token, name: plan.preview.name }, restartIds: restart ? [ID] : [],
})

test('preview is read-only and ordinary deletion preserves all workspace files', async t => {
  const f = await fixture(t, { workspace: true })
  const plan = await previewWork(f)
  assert.deepEqual(plan.preview, { path: f.work, name: 'work', files: 2, directories: 1, bytes: 11, git: false })
  assert.equal(f.calls.open, 0)
  assert.ok(await exists(f.log))
  assert.equal((await f.request()).ok, true)
  assert.deepEqual((await fs.readdir(f.work)).sort(), ['.hidden', 'sub'])
})

test('0.4.1 installation policy is rechecked before deleting the last chat with its workspace', async t => {
  const f = await fixture(t, { workspace: true })
  let protectedNow = false
  const controller = { async checkResources({ resources }) {
    assert.deepEqual(resources, [{ kind: 'dir', path: f.work }])
    return protectedNow ? { unavailable: [], insideInstallationDirectory: resources } : { unavailable: [] }
  } }
  f.ctx.get = key => key === 'workspaceController' ? controller : undefined
  const plan = await previewRemoval(f)
  assert.equal(plan.ok, true)
  protectedNow = true
  assert.equal((await confirmRemoval(f, plan)).results[0].code, 'WORKSPACE_PROTECTED')
  assert.equal((await previewWork(f)).code, 'WORKSPACE_PROTECTED')
  assert.ok(await exists(f.log) && f.archived.has(ID))
  assert.equal((await f.request()).ok, true, 'chat-only deletion is still allowed')
  assert.ok(await exists(path.join(f.work, '.hidden')))
})

test('empty workspace cleanup refuses installation paths and inconclusive resource checks', async t => {
  const f = await fixture(t, { workspace: true, members: [], missingLog: true, unarchived: true })
  const resource = { kind: 'dir', path: f.work }
  const controller = { checkResources: async () => ({ unavailable: [], insideInstallationDirectory: [] }) }
  f.ctx.get = key => key === 'workspaceController' ? controller : undefined
  const preview = () => f.request('empty-workspaces', { action: 'preview', workspaceId: 'ws-1' })
  const plan = await preview()
  assert.equal(plan.ok, true)
  controller.checkResources = async () => ({ unavailable: [], insideInstallationDirectory: [resource] })
  const [row] = (await f.request('empty-workspaces', { action: 'list' })).workspaces
  assert.equal(row.eligible, false)
  assert.equal(row.code, 'WORKSPACE_PROTECTED')
  const clean = await f.request('empty-workspaces', { action: 'clean', workspaceId: 'ws-1', token: plan.token, name: 'work' })
  assert.equal(clean.code, 'WORKSPACE_PROTECTED')
  for (const response of [{ unavailable: [resource] }, { unavailable: [], insideInstallationDirectory: false }, null]) {
    controller.checkResources = async () => response
    assert.equal((await preview()).code, 'WORKSPACE_UNVERIFIED')
  }
  controller.checkResources = async () => { throw new Error('controller unavailable') }
  assert.equal((await preview()).code, 'WORKSPACE_UNVERIFIED')
  assert.ok(await exists(path.join(f.work, '.hidden')))
})

test('Desktop installation tree is protected on restart even before the controller mounts', async t => {
  const options = { workspace: true, attached: true }
  const f = await fixture(t, options)
  const key = 'DSH_DESKTOP_INSTALLATION_DIRECTORY'
  const previous = process.env[key]
  t.after(() => {
    if (previous === undefined) delete process.env[key]
    else process.env[key] = previous
  })
  process.env[key] = f.work.slice(0, -1) // a common prefix is not a parent
  const plan = await previewRemoval(f, true)
  assert.equal((await confirmRemoval(f, plan, true)).ok, true)
  options.attached = false
  process.env[key] = path.dirname(f.work)
  await f.reload(true)
  assert.equal(f.records.size, 0)
  assert.ok(await exists(f.log) && f.archived.has(ID) && await exists(path.join(f.work, '.hidden')))
  for (const folder of [f.work, path.join(f.work, 'sub')]) {
    process.env[key] = folder
    assert.equal((await previewWork(f)).code, 'WORKSPACE_PROTECTED')
  }
})

test('a separate confirmation clears the reviewed tree including hidden files and keeps its root', async t => {
  const f = await fixture(t, { workspace: true })
  await fs.mkdir(path.join(f.work, '.git'))
  const plan = await previewWork(f)
  assert.equal(plan.preview.git, true)
  const outcome = await confirmWork(f, plan)
  assert.equal(outcome.ok, true, JSON.stringify(outcome))
  assert.deepEqual(outcome.results[0].workspaceCleared, plan.preview)
  assert.deepEqual(await fs.readdir(f.work), [])
  assert.equal(await exists(f.log), false)
  assert.ok(await exists(f.lock))
  assert.equal(f.archived.size, 0)
})

test('the server never accepts a path as confirmation or a workspace request for a batch', async t => {
  const f = await fixture(t, { workspace: true })
  const plan = await previewWork(f)
  const workspace = { name: 'work', token: plan.token }
  for (const body of [
    { sessionId: ID, workspace: { path: f.work } }, { sessionIds: [ID, OTHER], workspace },
    { sessionId: ID, missingIds: [ID], workspace }, { sessionId: ID, workspace: null },
  ]) assert.equal((await f.request('delete', body)).status, 400)
  const wrong = await f.request('delete', { sessionId: ID, workspace: { ...workspace, name: 'another' } })
  assert.equal(wrong.results[0].code, 'WORKSPACE_CONFIRMATION_REQUIRED')
  assert.equal((await confirmWork(f, plan)).ok, false, 'consent is single-use')
  assert.equal(f.calls.open, 0)
  assert.ok(await exists(f.log) && await exists(path.join(f.work, '.hidden')))
})

for (const change of ['file edited', 'file added', 'workspace shared', 'path changed', 'log changed', 'unarchived', 'lock held', 'stale preview']) {
  test(`workspace confirmation stops before removing data when ${change}`, async t => {
    const options = { workspace: true }
    const f = await fixture(t, options)
    const plan = await previewWork(f)
    if (change === 'file edited') await fs.appendFile(path.join(f.work, '.hidden'), 'more')
    if (change === 'file added') await fs.writeFile(path.join(f.work, 'new'), 'new')
    if (change === 'workspace shared') options.members = [ID, OTHER]
    if (change === 'path changed') options.workspacePath = f.directory
    if (change === 'log changed') await fs.appendFile(f.log, 'log')
    if (change === 'unarchived') await f.ctx.workspaceRegistry.unarchiveSession(ID)
    if (change === 'lock held') options.owned = true
    if (change === 'stale preview') await previewWork(f)
    const result = await confirmWork(f, plan)
    assert.equal(result.ok, false)
    assert.ok(await exists(f.log) && f.cache.has(ID) && await exists(path.join(f.work, '.hidden')))
  })
}

for (const reason of ['no ownership', 'home', 'drive root', 'nested project', 'detached session', 'hard link', 'junction', 'missing log', 'active']) {
  test(`workspace preview refuses ${reason}`, async t => {
    const options = { workspace: true, missingLog: reason === 'missing log' }
    const f = await fixture(t, options)
    if (reason === 'no ownership') options.members = []
    if (reason === 'home') options.cwd = options.workspacePath = os.homedir()
    if (reason === 'drive root') options.cwd = options.workspacePath = path.parse(f.work).root
    if (reason === 'nested project') options.otherWorkspaces = [{ sessionIds: [], path: path.join(f.work, 'sub') }]
    if (reason === 'detached session') options.snapshots = [{ header: { id: OTHER, cwd: f.work } }]
    if (reason === 'hard link') await fs.link(f.log, path.join(f.work, 'duplicate'))
    const link = path.join(f.work, 'alias')
    if (reason === 'junction') await fs.symlink(f.directory, link, process.platform === 'win32' ? 'junction' : 'dir')
    if (reason === 'active') options.activity = () => [{ kind: 'job' }]
    try {
      const res = await previewWork(f)
      assert.equal(res.status, 409)
      assert.equal(res.token, undefined)
      assert.equal(f.calls.open, 0)
      assert.ok(f.archived.has(ID) && await exists(path.join(f.work, '.hidden')))
    } finally {
      if (reason === 'junction') {
        if (process.platform === 'win32') await fs.rmdir(link)
        else await fs.unlink(link)
      }
    }
  })
}

for (const mode of ['restart', 'changed before restart', 'undo', 'unarchive', 'corrupt request']) {
  test(`workspace confirmation for loaded chat handles ${mode}`, async t => {
    const options = { workspace: true, attached: true, status: 'idle' }
    const f = await fixture(t, options)
    const plan = await previewWork(f, true)
    assert.equal((await confirmWork(f, plan, true)).ok, true)
    assert.equal((await f.request('scan', {})).entries[0].pendingWorkspace, true)
    assert.ok(await exists(f.log) && await exists(path.join(f.work, '.hidden')))
    assert.equal(JSON.stringify(f.records.get(ID)).includes(f.work), false)
    if (mode === 'undo') await f.request('cancel', { sessionId: ID })
    if (mode === 'unarchive') await f.ctx.workspaceRegistry.unarchiveSession(ID)
    if (mode === 'changed before restart') await fs.writeFile(path.join(f.work, 'new'), 'keep')
    if (mode === 'corrupt request') f.records.get(ID).workspaceDigest = 'invalid'
    options.attached = false
    options.status = undefined
    await f.reload(true)
    assert.equal(f.records.size, 0)
    assert.equal(await exists(f.log), mode !== 'restart')
    assert.equal(await exists(path.join(f.work, '.hidden')), mode !== 'restart')
    if (mode === 'changed before restart') assert.ok(await exists(path.join(f.work, 'new')))
  })
}

test('workspace is untouched if the log reappears after close', async t => {
  const f = await fixture(t, { workspace: true, resurrectOnClose: true })
  const result = await confirmWork(f, await previewWork(f))
  assert.equal(result.results[0].code, 'LOG_STILL_PRESENT')
  assert.ok(await exists(path.join(f.work, '.hidden')) && f.archived.has(ID))
})

test('failure to consume one stored request does not stop unrelated restart requests', async t => {
  const options = { status: 'idle' }
  const f = await fixture(t, options)
  await defer(f)
  const record = f.records.get(ID)
  f.records.clear()
  f.records.set(OTHER, { ...record })
  f.records.set(ID, record)
  options.failConsume = OTHER
  options.status = undefined
  await f.reload(true)
  assert.deepEqual([...f.records.keys()], [OTHER])
  assert.equal(await exists(f.log), false)
})

test('unavailable JSONL existence probe disables deletion, including missing entries', async t => {
  const f = await fixture(t, { missingLog: true })
  delete f.ctx.sessionPersistence.hasStoredJsonl
  const scan = await f.request('scan', {})
  assert.equal(scan.deletionAvailable, false)
  assert.equal(scan.danglingCount, 0)
  assert.equal((await f.request()).results[0].code, 'UNSUPPORTED_SAFE_DELETE')
  assert.ok(f.archived.has(ID))
})

for (const changed of [false, true]) {
  test(`retry after interrupted log removal only recognizes the original sidecar (changed=${changed})`, async t => {
    const f = await fixture(t)
    const old = path.join(f.directory, 'session.v3.jsonl.zstd')
    const metadata = path.join(f.directory, '._session.v3.jsonl.zstd')
    await fs.writeFile(old, 'older')
    await fs.writeFile(metadata, 'preserve')
    const unlink = fs.unlink
    const mocked = t.mock.method(fs, 'unlink', async file => {
      if (file === f.log) throw new Error('busy')
      return unlink(file)
    })
    try {
      assert.equal((await f.request()).results[0].code, 'LOG_DELETE_FAILED')
    } finally { mocked.mock.restore() }
    assert.equal(await exists(old), false)
    if (changed) await fs.appendFile(metadata, 'changed')
    assert.equal(Boolean((await f.request('scan', {})).entries[0].problem), changed)
    assert.equal((await f.request()).ok, !changed)
    assert.equal(await exists(f.log), changed)
    assert.equal(await exists(metadata), true)
  })
}

test('expired workspace confirmation cannot delete the chat or its files', async t => {
  const f = await fixture(t, { workspace: true })
  const plan = await previewWork(f)
  const now = Date.now()
  const clock = t.mock.method(Date, 'now', () => now + 301000)
  try {
    const result = await confirmWork(f, plan)
    assert.equal(result.results[0].code, 'WORKSPACE_CONFIRMATION_REQUIRED')
  } finally { clock.mock.restore() }
  assert.ok(await exists(f.log) && await exists(path.join(f.work, '.hidden')))
})

const THIRD = 'session-cccccccc-1111-2222-3333-444444444444'

test('multiple verified absent hidden members in one workspace are reviewed and cleaned together', async t => {
  const opts = { pins: [OTHER, THIRD] }
  const f = await orphan(t, opts)
  f.cache.set(THIRD, { rows: { title: 'also gone' } })
  let durableMembers = [OTHER, THIRD]
  const get = f.ctx.storageDomain.get
  f.ctx.storageDomain.get = name => name === 'workspace' ? {
    table: () => ({ get: () => ({ sessionIds: [...durableMembers] }) }),
  } : get(name)
  const origList = f.ctx.workspaceRegistry.list
  f.ctx.workspaceRegistry.list = () => origList().map(ws => ({
    ...ws,
    detachSession: async (id) => {
      f.calls.detach.push(id)
      // Simulate DSH WorkspaceEntity.mutate pruning all filtered hidden members.
      durableMembers = []
    },
  }))
  const plan = await historyPreview(f)
  assert.equal(plan.status, 200)
  assert.deepEqual(plan.rows.map(r => r.id).sort(), [OTHER, THIRD].sort())
  const result = await historyClean(f, plan)
  assert.equal(result.ok, true, JSON.stringify(result))
  assert.equal(result.cleaned, 2)
  assert.equal(result.skipped + result.failed, 0)
  assert.deepEqual(durableMembers, [])
  assert.deepEqual(opts.pins, [])
  assert.equal(f.cache.has(OTHER), false)
  assert.equal(f.cache.has(THIRD), false)
  assert.equal(f.calls.detach.length, 1, 'second sibling recognizes batch detach without failing digest')
})

test('if a hidden sibling stops being absent before history clean, workspace detach is refused', async t => {
  const f = await orphan(t)
  f.cache.set(THIRD, { rows: {} })
  let durableMembers = [OTHER, THIRD]
  const get = f.ctx.storageDomain.get
  f.ctx.storageDomain.get = name => name === 'workspace' ? {
    table: () => ({ get: () => ({ sessionIds: [...durableMembers] }) }),
  } : get(name)
  const plan = await historyPreview(f)
  assert.equal(plan.rows.length, 2)
  f.archived.add(THIRD)
  const result = await historyClean(f, plan)
  assert.equal(result.cleaned, 0)
  assert.equal(f.calls.detach.length, 0)
  assert.ok(f.cache.has(OTHER) && f.cache.has(THIRD))
})

test('0.4 native deletion maps workspacePlan.guard() errors to workspace codes', async t => {
  const options = { workspace: true }
  const f = await fixture(t, options)
  let released = 0, deleted = 0
  f.ctx.sessionPersistence.capabilities = () => ({ delete: true })
  f.ctx.sessionPersistence.reserveDeletion = async () => {
    options.activity = () => { options.members = [ID, OTHER]; return [] }
    return { delete: async () => { deleted++ }, release: async () => { released++ } }
  }
  const plan = await previewRemoval(f)
  const result = await confirmRemoval(f, plan)
  assert.equal(result.results[0].code, 'WORKSPACE_SHARED')
  assert.equal(deleted, 0)
  assert.equal(released, 1)
  assert.ok(await exists(f.log) && await exists(f.work))
})

test('scan serializes behind delete and stopping returns 503 without hanging', async t => {
  let releaseOpen
  const f = await fixture(t, {
    onOpen: () => new Promise(resolve => { releaseOpen = resolve }),
  })
  const deleting = f.request('delete', { sessionIds: [ID] })
  while (!releaseOpen) await new Promise(resolve => setImmediate(resolve))
  const scanning = f.request('scan', {})
  releaseOpen()
  const [delResult, scanResult] = await Promise.all([deleting, scanning])
  assert.equal(delResult.ok, true)
  assert.equal(scanResult.ok, true)
  assert.equal(scanResult.entries.length, 0, 'scan waits for in-flight delete to finish')

  // Verify stopping returns 503 immediately instead of hanging queued requests.
  let releaseSecond
  const g = await fixture(t, {
    onOpen: () => new Promise(resolve => { releaseSecond = resolve }),
  })
  const inFlight = g.request('delete', { sessionIds: [ID] })
  while (!releaseSecond) await new Promise(resolve => setImmediate(resolve))
  const queuedHistory = g.request('history', { action: 'preview' })
  const reloading = g.reload()
  releaseSecond()
  const [, historyRes] = await Promise.all([inFlight, queuedHistory, reloading])
  assert.equal(historyRes.status, 503)
  assert.equal(historyRes.code, 'SERVICE_UNAVAILABLE')
})

test('case-differing cwd on case-insensitive OS and nested project named media are allowed', async t => {
  const f = await fixture(t, { workspace: true })
  const mediaDir = path.join(path.dirname(f.work), 'nested-app', 'media')
  await fs.mkdir(mediaDir, { recursive: true })
  await fs.writeFile(path.join(mediaDir, 'asset.txt'), 'ok')
  const altCaseCwd = process.platform === 'win32'
    ? mediaDir[0].toLowerCase() + mediaDir.slice(1).replace('media', 'MEDIA')
    : mediaDir
  const g = await fixture(t, { workspace: true, workspacePath: mediaDir, cwd: altCaseCwd })
  const plan = await previewWork(g)
  assert.equal(plan.status, 200, JSON.stringify(plan))
  assert.equal(plan.preview.files, 1)
  const res = await confirmWork(g, plan)
  assert.equal(res.ok, true, JSON.stringify(res))
  assert.deepEqual(await fs.readdir(mediaDir), [])
})

test('live session workingDirectory inside workspace blocks workspace preview', async t => {
  const f = await fixture(t, { workspace: true })
  f.ctx.sessions.list = () => [{ id: OTHER, header: { id: OTHER, cwd: os.tmpdir() } }]
  f.ctx.workingDirectory = { get: () => path.join(f.work, 'sub') }
  const res = await previewWork(f)
  assert.equal(res.status, 409)
  assert.equal(res.code, 'WORKSPACE_SHARED')
})

test('0.4 checks local moves and followed environments, sharing only current cold lookups', async t => {
  const snapshot = { header: { id: OTHER, createdAt: 1, cwd: os.tmpdir() }, revision: 'a' }
  const f = await fixture(t, { workspace: true, members: [], environment: 'first', snapshots: [snapshot],
    otherWorkspaces: [{ id: 'ws-2', defaultEnvironmentId: 'second', sessionIds: [] }] })
  const second = path.join(path.dirname(f.work), 'second')
  await fs.mkdir(second)
  const mainDirectory = id => id === 'first' ? f.work : second
  f.ctx.workspaceRegistry.environments = {
    get: id => ({ id, resources: [{ kind: 'dir', path: mainDirectory(id) }] }), mainDirectory,
  }
  let reads = 0, released = 0, error = false, revision = 'a'
  const values = { workingDirectory: second, environment: null }
  f.ctx.sessionQuery.observeSession = async (id, opts) => {
    assert.equal(id, OTHER)
    assert.equal(opts.projectionMode, 'none')
    reads++
    return { source: 'prepared', header: snapshot.header, revision,
      data: { getState: key => ({ value: values[key], meta: { registered: true, error } }) },
      [Symbol.dispose]() { released++ } }
  }
  const list = await f.request('empty-workspaces', { action: 'list' })
  assert.equal(list.workspaces[0].eligible, true)
  assert.equal(list.workspaces[1].code, 'WORKSPACE_SHARED')
  assert.equal(reads, 1)
  const review = () => f.request('empty-workspaces', { action: 'preview', workspaceId: 'ws-1' })
  const preview = await review()
  assert.ok(preview.ok)
  values.environment = { id: 'first' }
  revision = snapshot.revision = 'b'
  const result = await f.request('empty-workspaces', { action: 'clean', workspaceId: 'ws-1',
    token: preview.token, name: preview.preview.name })
  assert.equal(result.code, 'WORKSPACE_SHARED')
  assert.ok(await exists(path.join(f.work, '.hidden')))
  error = true
  assert.equal((await review()).code, 'WORKSPACE_UNVERIFIED')
  revision = 'c'
  assert.equal((await review()).code, 'WORKSPACE_CHANGED')
  assert.equal(reads, released)
})

test('a live detached session following the same environment counts as a single blocker', async t => {
  const f = await fixture(t, { workspace: true, environment: 'env' })
  f.ctx.workspaceRegistry.environments = {
    get: id => ({ id, resources: [{ kind: 'dir', path: f.work }] }), mainDirectory: () => f.work,
  }
  const header = { id: OTHER, cwd: os.tmpdir() }
  f.ctx.sessionPersistence.list = async () => [{ header }]
  f.ctx.sessions.list = () => [{ id: OTHER, header, readonlyView: () => ({
    getState: key => key === 'environment' ? { value: { id: 'env' }, meta: { registered: true } } : undefined,
  }) }]
  const result = await previewRemoval(f)
  assert.equal(result.code, 'WORKSPACE_SHARED')
  assert.deepEqual(result.detail.otherIds, [OTHER])
  assert.equal(result.detail.otherCount, 1)
})

test('CLEANUP_INCOMPLETE preserves workspaceRemoved after successful workspace deletion', async t => {
  const options = { workspace: true, fail: 'cache' }
  const f = await fixture(t, options)
  const plan = await previewRemoval(f)
  const outcome = await confirmRemoval(f, plan)
  assert.equal(outcome.results[0].code, 'CLEANUP_INCOMPLETE')
  assert.equal(outcome.results[0].workspaceRemoved, true)
  assert.equal(await exists(f.work), false)
})

test('minor backward clock skew preserves pending restart request while large skew drops with warning', async t => {
  const warnings = []
  const options = { status: 'idle' }
  const f = await fixture(t, options)
  f.ctx.logger.warn = msg => warnings.push(msg)
  assert.equal((await defer(f)).ok, true)
  // 2 minutes ahead (small NTP backward jump): tolerated and executed on restart.
  f.records.get(ID).confirmedAt = Date.now() + 2 * 60 * 1000
  options.status = undefined
  await f.reload(true)
  assert.equal(await exists(f.log), false)

  const options2 = { status: 'idle' }
  const g = await fixture(t, options2)
  const warnings2 = []
  g.ctx.logger.warn = msg => warnings2.push(msg)
  assert.equal((await defer(g)).ok, true)
  // 10 minutes ahead: dropped with sanitized warning.
  g.records.get(ID).confirmedAt = Date.now() + 10 * 60 * 1000
  options2.status = undefined
  await g.reload(true)
  assert.equal(await exists(g.log), true)
  assert.ok(warnings2.some(line => line.includes('CLOCK_SKEW')))
})

test('Sec-Fetch-Site cross-site and unknown delete keys are rejected', async t => {
  const options = { headers: { 'sec-fetch-site': 'cross-site' } }
  const f = await fixture(t, options)
  assert.equal((await f.request('scan', {})).status, 403)
  options.headers = {}
  assert.equal((await f.request('delete', { sessionId: ID, unknownField: true })).status, 400)
  assert.equal((await f.request('cancel', { sessionId: ID, restartIds: [ID] })).status, 400)
})

test('scan reuses sessionPersistence.list() snapshots without redundant stat() calls', async t => {
  const f = await fixture(t)
  let statCalls = 0
  const snap = await f.stat(ID)
  f.ctx.sessionPersistence.list = async () => [snap]
  f.ctx.sessionPersistence.stat = async () => { statCalls++; return snap }
  const scan = await f.request('scan', {})
  assert.equal(scan.ok, true)
  assert.equal(scan.entries.length, 1)
  assert.equal(scan.entries[0].logFound, true)
  assert.equal(statCalls, 0)
})

test('history preview only sets more=true when an eligible entry exists past the limit', async t => {
  const f = await fixture(t)
  for (let i = 0; i < 100; i++) f.cache.set(`session-dddddddd-1111-2222-3333-${String(i).padStart(12, '0')}`, { rows: {} })
  // 101st candidate is archived (ineligible), so more must remain false.
  const plan = await historyPreview(f)
  assert.equal(plan.rows.length, 100)
  assert.equal(plan.more, false)
})

test('history index probe accepts a real SQLite file behind a symlinked ancestor directory', async t => {
  const f = await fixture(t)
  const realDir = path.join(path.dirname(f.directory), 'real-idx')
  const linkDir = path.join(path.dirname(f.directory), 'link-idx')
  await fs.mkdir(realDir)
  const dbFile = path.join(realDir, 'search.sqlite')
  await fs.writeFile(dbFile, 'sqlite-bytes')
  await fs.symlink(realDir, linkDir, process.platform === 'win32' ? 'junction' : 'dir')
  try {
    f.ctx.sessionQuery.config = { openAt: 'startup', path: path.join(linkDir, 'search.sqlite') }
    f.ctx.sessionQuery.searchSessions = async () => ({ items: [] })
    const plan = await historyPreview(f)
    assert.equal(plan.search, 'ready')
  } finally {
    if (process.platform === 'win32') await fs.rmdir(linkDir)
    else await fs.unlink(linkDir)
  }
})

test('empty-workspaces lists, previews, empties, and removes an empty workspace with leftover files', async t => {
  // Empty folder only (keeps root and registration).
  const f = await fixture(t, { workspace: true, members: [], unarchived: true, missingLog: true })
  const list = await f.request('empty-workspaces', { action: 'list' })
  assert.equal(list.status, 200, JSON.stringify(list))
  assert.equal(list.ok, true)
  assert.equal(list.workspaces.length, 1)
  assert.equal(list.workspaces[0].id, 'ws-1')
  assert.equal(list.workspaces[0].eligible, true)
  assert.equal(list.workspaces[0].canRemove, true)

  const preview = await f.request('empty-workspaces', { action: 'preview', workspaceId: 'ws-1' })
  assert.equal(preview.status, 200, JSON.stringify(preview))
  assert.equal(preview.preview.files, 2)
  assert.equal(preview.preview.directories, 1)
  assert.equal(preview.preview.removeWorkspace, undefined)

  // Scope mismatch (empty-only token cannot remove workspace).
  const mismatch = await f.request('empty-workspaces', {
    action: 'clean', workspaceId: 'ws-1', token: preview.token, name: preview.preview.name, removeWorkspace: true,
  })
  assert.equal(mismatch.status, 409)
  assert.equal(mismatch.code, 'WORKSPACE_CONFIRMATION_REQUIRED')
  assert.equal(await exists(path.join(f.work, 'sub', 'example.txt')), true)

  // Re-preview and empty folder.
  const preview2 = await f.request('empty-workspaces', { action: 'preview', workspaceId: 'ws-1' })
  const cleaned = await f.request('empty-workspaces', {
    action: 'clean', workspaceId: 'ws-1', token: preview2.token, name: preview2.preview.name,
  })
  assert.equal(cleaned.status, 200, JSON.stringify(cleaned))
  assert.equal(cleaned.ok, true)
  assert.equal(cleaned.workspaceRemoved, false)
  assert.equal(await exists(f.work), true)
  assert.deepEqual(await fs.readdir(f.work), [])
  assert.equal(f.ctx.workspaceRegistry.list().length, 1)

  // Full removal (deletes files, root folder, and registration).
  const g = await fixture(t, { workspace: true, members: [], unarchived: true, missingLog: true })
  const rmPreview = await g.request('empty-workspaces', { action: 'preview', workspaceId: 'ws-1', removeWorkspace: true })
  assert.equal(rmPreview.status, 200, JSON.stringify(rmPreview))
  assert.equal(rmPreview.preview.removeWorkspace, true)
  const removed = await g.request('empty-workspaces', {
    action: 'clean', workspaceId: 'ws-1', token: rmPreview.token, name: rmPreview.preview.name, removeWorkspace: true,
  })
  assert.equal(removed.status, 200, JSON.stringify(removed))
  assert.equal(removed.ok, true)
  assert.equal(removed.workspaceRemoved, true)
  assert.equal(await exists(g.work), false)
  assert.equal(g.ctx.workspaceRegistry.list().length, 0)
})

test('empty-workspaces rejects residue, shared sessions, file changes, and malformed payloads', async t => {
  // Hidden durable member blocks empty workspace cleanup with WORKSPACE_RESIDUE.
  const f = await fixture(t, { workspace: true, members: [], unarchived: true, missingLog: true })
  const origGet = f.ctx.storageDomain.get
  f.ctx.storageDomain.get = name => name === 'workspace'
    ? { table: () => ({ get: id => id === 'ws-1' ? { sessionIds: [OTHER] } : undefined }) }
    : origGet(name)
  const listResidue = await f.request('empty-workspaces', { action: 'list' })
  assert.equal(listResidue.status, 200)
  assert.equal(listResidue.workspaces[0].eligible, false)
  assert.equal(listResidue.workspaces[0].code, 'WORKSPACE_RESIDUE')
  const prevResidue = await f.request('empty-workspaces', { action: 'preview', workspaceId: 'ws-1' })
  assert.equal(prevResidue.status, 409)
  assert.equal(prevResidue.code, 'WORKSPACE_RESIDUE')

  // File added after preview aborts clean without deleting.
  const g = await fixture(t, { workspace: true, members: [], unarchived: true, missingLog: true })
  const plan = await g.request('empty-workspaces', { action: 'preview', workspaceId: 'ws-1' })
  assert.equal(plan.status, 200)
  await fs.writeFile(path.join(g.work, 'late.txt'), 'new')
  const aborted = await g.request('empty-workspaces', {
    action: 'clean', workspaceId: 'ws-1', token: plan.token, name: plan.preview.name,
  })
  assert.equal(aborted.status, 409)
  assert.equal(aborted.code, 'WORKSPACE_CHANGED')
  assert.equal(await exists(path.join(g.work, 'late.txt')), true)
  assert.equal(await exists(path.join(g.work, 'sub', 'example.txt')), true)

  // Snapshot with cwd inside workspace marks it shared.
  const h = await fixture(t, {
    workspace: true, members: [], unarchived: true, missingLog: true,
    snapshots: [{ header: { id: OTHER, cwd: path.join(g.work, 'sub') } }],
  })
  h.ctx.sessionPersistence.list = async () => [{ header: { id: OTHER, cwd: h.work } }]
  const listShared = await h.request('empty-workspaces', { action: 'list' })
  assert.equal(listShared.workspaces[0].eligible, false)
  assert.equal(listShared.workspaces[0].code, 'WORKSPACE_SHARED')

  // Malformed requests return 400.
  assert.equal((await g.request('empty-workspaces', { action: 'unknown' })).status, 400)
  assert.equal((await g.request('empty-workspaces', { action: 'list', extra: 1 })).status, 400)
  assert.equal((await g.request('empty-workspaces', { action: 'preview', workspaceId: 'ws-1', path: g.work })).status, 400)
  assert.equal((await g.request('empty-workspaces', { action: 'clean', workspaceId: 'ws-1', token: 't' })).status, 400)
})

test('history cleanup degrades gracefully when pinnedSessionIds or persistence identity is omitted', async t => {
  const f = await fixture(t, { unarchived: true, missingLog: true })
  Object.defineProperty(f.ctx.workspaceRegistry, 'pinnedSessionIds', { get: () => undefined, configurable: true })
  delete f.ctx.sessionPersistence.identity
  const preview = await f.request('history', { action: 'preview' })
  assert.equal(preview.status, 200, JSON.stringify(preview))
  assert.equal(preview.rows.length, 1)
  assert.equal(preview.rows[0].id, ID)
  assert.equal(preview.rows[0].pin, false)
  const cleaned = await f.request('history', { action: 'clean', token: preview.token })
  assert.equal(cleaned.status, 200, JSON.stringify(cleaned))
  assert.equal(cleaned.cleaned, 1)
})

test('WORKSPACE_SHARED reports specific blocker details for workspaces, orphan subagents, own subagents, and sessions', async t => {
  const SUB_ORPHAN = 'd856e13a-c0bb-400f-904f-a3d98d700a32'
  const SUB_OWN = 'ff39664b-18f1-483d-849e-b268d45c4989'
  const DELETED_PARENT = 'session-c12c944e-b96c-4e44-b11a-72edc6c05bd4'

  // 1. Overlapping workspace.
  const f1 = await fixture(t, { workspace: true })
  f1.ctx.workspaceRegistry.list = () => [
    { id: 'ws-1', title: 'main', path: f1.work, sessionIds: [ID], detachSession: async () => {} },
    { id: 'ws-2', title: 'Nested App', path: path.join(f1.work, 'sub'), sessionIds: [], detachSession: async () => {} },
  ]
  const overlap = await previewRemoval(f1)
  assert.equal(overlap.status, 409)
  assert.equal(overlap.code, 'WORKSPACE_SHARED')
  assert.equal(overlap.detail.kind, 'workspaces')
  assert.deepEqual(overlap.detail.workspaces, [{ id: 'ws-2', title: 'Nested App' }])

  // 2. Orphan subagent only.
  const f2 = await fixture(t, { workspace: true })
  const mainSnap = await f2.stat(ID)
  f2.ctx.sessionPersistence.list = async () => [
    mainSnap,
    { header: { id: SUB_ORPHAN, version: 4, createdAt: 2, cwd: f2.work, origin: 'subagent', parentSession: DELETED_PARENT } },
  ]
  const orphanRes = await previewRemoval(f2)
  assert.equal(orphanRes.code, 'WORKSPACE_SHARED')
  assert.equal(orphanRes.detail.kind, 'orphan-subagents')
  assert.equal(orphanRes.detail.orphanCount, 1)
  assert.deepEqual(orphanRes.detail.orphanIds, [SUB_ORPHAN])

  // 3. Own subagent belonging to the chat being deleted.
  f2.ctx.sessionPersistence.list = async () => [
    mainSnap,
    { header: { id: SUB_OWN, version: 4, createdAt: 2, cwd: f2.work, origin: 'subagent', parentSession: ID } },
  ]
  const ownRes = await previewRemoval(f2)
  assert.equal(ownRes.code, 'WORKSPACE_SHARED')
  assert.equal(ownRes.detail.kind, 'own-subagents')
  assert.equal(ownRes.detail.ownSubagentCount, 1)
  assert.deepEqual(ownRes.detail.ownSubagentIds, [SUB_OWN])

  // 4. Both orphan subagent and own subagent.
  f2.ctx.sessionPersistence.list = async () => [
    mainSnap,
    { header: { id: SUB_ORPHAN, version: 4, createdAt: 2, cwd: f2.work, origin: 'subagent', parentSession: DELETED_PARENT } },
    { header: { id: SUB_OWN, version: 4, createdAt: 2, cwd: f2.work, origin: 'subagent', parentSession: ID } },
  ]
  const bothRes = await previewRemoval(f2)
  assert.equal(bothRes.code, 'WORKSPACE_SHARED')
  assert.equal(bothRes.detail.kind, 'subagents')
  assert.equal(bothRes.detail.orphanCount, 1)
  assert.equal(bothRes.detail.ownSubagentCount, 1)

  // 5. Forked normal chat (origin undefined) is treated as an unrelated session, never an orphan subagent.
  f2.ctx.sessionPersistence.list = async () => [
    mainSnap,
    { header: { id: OTHER, version: 4, createdAt: 2, cwd: f2.work, parentSession: DELETED_PARENT } },
  ]
  const forkRes = await previewRemoval(f2)
  assert.equal(forkRes.code, 'WORKSPACE_SHARED')
  assert.equal(forkRes.detail.kind, 'sessions')
  assert.equal(forkRes.detail.otherCount, 1)
  assert.equal(forkRes.detail.orphanCount, 0)
})

test('history cleans verified orphan subagent logs (including bare UUIDs and grandchildren) and unblocks workspace removal', async t => {
  const SUB1 = 'd856e13a-c0bb-400f-904f-a3d98d700a32'
  const SUB2 = 'ff39664b-18f1-483d-849e-b268d45c4989'
  const LIVE_SUB = '0bd10e93-df5b-4d20-936a-68dc97885abb'
  const FORK_CHAT = 'session-cccccccc-1111-2222-3333-444444444444'
  const DELETED_PARENT = 'session-c12c944e-b96c-4e44-b11a-72edc6c05bd4'
  const f = await fixture(t, { workspace: true, members: [], unarchived: true, missingLog: true })
  const baseDir = path.dirname(f.directory)
  const sub1Dir = path.join(baseDir, SUB1)
  const sub2Dir = path.join(baseDir, SUB2)
  const liveSubDir = path.join(baseDir, LIVE_SUB)
  const forkDir = path.join(baseDir, FORK_CHAT)
  const liveParentDir = path.join(baseDir, OTHER)
  for (const dir of [sub1Dir, sub2Dir, liveSubDir, forkDir, liveParentDir]) await fs.mkdir(dir, { recursive: true })
  const files = new Map([
    [SUB1, { path: path.join(sub1Dir, 'session.v4.jsonl.zstd'), header: { id: SUB1, version: 4, createdAt: 10, cwd: f.work, origin: 'subagent', parentSession: DELETED_PARENT } }],
    [SUB2, { path: path.join(sub2Dir, 'session.v4.jsonl.zstd'), header: { id: SUB2, version: 4, createdAt: 11, cwd: f.work, origin: 'subagent', parentSession: SUB1 } }],
    [LIVE_SUB, { path: path.join(liveSubDir, 'session.v4.jsonl.zstd'), header: { id: LIVE_SUB, version: 4, createdAt: 12, cwd: baseDir, origin: 'subagent', parentSession: OTHER } }],
    [FORK_CHAT, { path: path.join(forkDir, 'session.v4.jsonl.zstd'), header: { id: FORK_CHAT, version: 4, createdAt: 13, cwd: baseDir, parentSession: DELETED_PARENT } }],
    [OTHER, { path: path.join(liveParentDir, 'session.v4.jsonl.zstd'), header: { id: OTHER, version: 4, createdAt: 14, cwd: baseDir } }],
  ])
  for (const [, entry] of files) await fs.writeFile(entry.path, 'subagent-log')
  await fs.writeFile(path.join(sub1Dir, '.DS_Store'), 'finder')
  f.cache.clear()
  f.cache.set(SUB1, { rows: {} })
  f.cache.set(SUB2, { rows: {} })

  const snapOf = async id => {
    const entry = files.get(id)
    if (!entry || !await exists(entry.path)) return undefined
    return { header: entry.header, formatStatus: 'current', revision: 'r1', sizeBytes: 12, location: { kind: 'jsonl', path: entry.path } }
  }
  f.ctx.sessionPersistence.stat = snapOf
  f.ctx.sessionPersistence.list = async () => (await Promise.all([...files.keys()].map(snapOf))).filter(Boolean)
  f.ctx.sessionPersistence.open = async (id, access) => {
    const entry = files.get(id)
    assert.equal(access, 'write')
    return { id, header: entry.header, access: 'write', close: async () => {} }
  }

  // Empty workspace list initially reports orphan-subagents blocker.
  const blockedList = await f.request('empty-workspaces', { action: 'list' })
  assert.equal(blockedList.workspaces[0].eligible, false)
  assert.equal(blockedList.workspaces[0].code, 'WORKSPACE_SHARED')
  assert.equal(blockedList.workspaces[0].detail.kind, 'orphan-subagents')
  assert.equal(blockedList.workspaces[0].detail.orphanCount, 2)

  // History preview selects ONLY SUB1 and SUB2 (never LIVE_SUB, FORK_CHAT, or OTHER).
  const preview = await historyPreview(f)
  assert.equal(preview.status, 200, JSON.stringify(preview))
  assert.deepEqual(preview.rows, [])
  assert.deepEqual(preview.orphans.map(o => o.id).sort(), [SUB1, SUB2].sort())
  assert.ok(preview.token)

  // Clean removes both orphan logs and their bare-UUID caches, preserves .DS_Store, keeps live/forked logs.
  const cleaned = await historyClean(f, preview)
  assert.equal(cleaned.status, 200, JSON.stringify(cleaned))
  assert.equal(cleaned.cleaned, 2)
  assert.equal(await exists(files.get(SUB1).path), false)
  assert.equal(await exists(path.join(sub1Dir, '.DS_Store')), true)
  assert.equal(await exists(files.get(SUB2).path), false)
  assert.equal(f.cache.has(SUB1), false)
  assert.equal(f.cache.has(SUB2), false)
  assert.equal(await exists(files.get(LIVE_SUB).path), true)
  assert.equal(await exists(files.get(FORK_CHAT).path), true)
  assert.equal(await exists(files.get(OTHER).path), true)

  // Empty workspace is now eligible and can be fully removed!
  const unblockedList = await f.request('empty-workspaces', { action: 'list' })
  assert.equal(unblockedList.workspaces[0].eligible, true)
  const rmPreview = await f.request('empty-workspaces', { action: 'preview', workspaceId: 'ws-1', removeWorkspace: true })
  assert.equal(rmPreview.status, 200, JSON.stringify(rmPreview))
  const rmDone = await f.request('empty-workspaces', {
    action: 'clean', workspaceId: 'ws-1', token: rmPreview.token, name: rmPreview.preview.name, removeWorkspace: true,
  })
  assert.equal(rmDone.ok, true)
  assert.equal(rmDone.workspaceRemoved, true)
  assert.equal(await exists(f.work), false)
})

test('history orphan cleanup skips if parent reappears or orphan log changes before clean', async t => {
  const SUB1 = 'd856e13a-c0bb-400f-904f-a3d98d700a32'
  const DELETED_PARENT = 'session-c12c944e-b96c-4e44-b11a-72edc6c05bd4'
  const f = await fixture(t, { workspace: true, members: [], unarchived: true, missingLog: true })
  const subDir = path.join(path.dirname(f.directory), SUB1)
  await fs.mkdir(subDir, { recursive: true })
  const subLog = path.join(subDir, 'session.v4.jsonl.zstd')
  await fs.writeFile(subLog, 'orig')
  f.cache.clear()
  let parentArchived = false
  const subHeader = { id: SUB1, version: 4, createdAt: 10, cwd: f.work, origin: 'subagent', parentSession: DELETED_PARENT }
  const snap = { header: subHeader, formatStatus: 'current', revision: 'r1', sizeBytes: 4, location: { kind: 'jsonl', path: subLog } }
  f.ctx.sessionPersistence.stat = async id => id === SUB1 ? snap : undefined
  f.ctx.sessionPersistence.list = async () => [snap]
  f.ctx.sessionPersistence.open = async (id, access) => ({ id, header: subHeader, access, close: async () => {} })

  // Case 1: parent appears in archived set before clean -> skipped, log preserved.
  const plan1 = await historyPreview(f)
  assert.equal(plan1.orphans.length, 1)
  f.archived.add(DELETED_PARENT)
  parentArchived = true
  const res1 = await historyClean(f, plan1)
  assert.equal(res1.cleaned, 0)
  assert.equal(res1.skipped, 1)
  assert.equal(await exists(subLog), true)
  if (parentArchived) f.archived.delete(DELETED_PARENT)

  // Case 2: orphan log changes on disk before clean -> skipped, log preserved.
  const plan2 = await historyPreview(f)
  assert.equal(plan2.orphans.length, 1)
  await fs.writeFile(subLog, 'modified-content')
  const res2 = await historyClean(f, plan2)
  assert.equal(res2.cleaned, 0)
  assert.equal(res2.skipped, 1)
  assert.equal(await exists(subLog), true)
})

test('0.4 ctx.sessionSearch reconciles deletions and standalone sync when sessionQuery is disabled', async t => {
  const f = await fixture(t)
  f.ctx.sessionQuery.config = { path: ':memory:', openAt: 'never' }
  const calls = { drain: 0, within: [], streams: 0, query: 0 }
  f.ctx.sessionQuery.searchSessions = async () => { calls.query++; return { items: [] } }
  f.ctx.sessionPersistence.drainFlushed = () => { calls.drain++ }
  f.ctx.sessionSearch = {
    capabilities: () => ({ enabled: true, indexedFields: ['title', 'prompt', 'response'], maxLimit: 100 }),
    async searchSession(query, options) {
      calls.within.push(query.sessionId)
      assert.equal(query.limit, 1)
      assert.match(query.query, /^[0-9a-f]{32}$/)
      assert.ok(options.signal)
      throw Object.assign(new Error('not stored'), { code: 'SESSION_SEARCH_SESSION_NOT_FOUND' })
    },
    async *stream(query, options) {
      calls.streams++
      assert.equal(query.limit, 1)
      assert.match(query.query, /^[0-9a-f]{32}$/)
      assert.ok(options.signal)
      yield { type: 'done', hasMore: false, complete: true }
    },
  }
  f.ctx.get = key => (key === 'sessionSearch' ? f.ctx.sessionSearch : undefined)

  // Standalone sync in history check works even though sessionQuery.openAt === 'never'.
  const plan = await historyPreview(f)
  assert.equal(plan.search, 'ready')
  assert.ok(plan.token)
  assert.equal(calls.streams, 0)
  const synced = await historyClean(f, plan)
  assert.equal(synced.ok, true)
  assert.equal(synced.search, 'synced')
  assert.equal(calls.streams, 1)
  assert.equal(calls.drain, 1)
  assert.equal(calls.query, 0)

  // Permanent deletion drains flushed events and verifies forgotten ID via searchSession.
  const outcome = await f.request()
  assert.equal(outcome.ok, true)
  assert.equal(outcome.search, 'synced')
  assert.deepEqual(calls.within, [ID])
  assert.equal(calls.drain, 2)
  assert.equal(calls.query, 0)
})

test('0.4 ctx.sessionSearch reports disabled without opening and reports failed safely without retrying delete', async t => {
  const f = await fixture(t)
  f.ctx.sessionQuery.config = { path: ':memory:', openAt: 'never' }
  let enabled = false
  let calls = 0
  f.ctx.sessionSearch = {
    capabilities: () => ({ enabled, indexedFields: ['title'], maxLimit: 100 }),
    async searchSession() {
      calls++
      // Returning normally for a deleted session means it is still indexed.
      return { sessionId: ID, items: [], hasMore: false, complete: true }
    },
    async *stream() {
      calls++
      yield { type: 'done', hasMore: false, complete: false, progress: { state: 'failed' } }
    },
  }
  f.ctx.get = key => (key === 'sessionSearch' ? f.ctx.sessionSearch : undefined)

  const disabledPlan = await historyPreview(f)
  assert.equal(disabledPlan.search, 'disabled')
  assert.equal(disabledPlan.token, undefined)
  assert.equal(calls, 0)

  enabled = true
  const failedPlan = await historyPreview(f)
  assert.equal(failedPlan.search, 'ready')
  const failedSync = await historyClean(f, failedPlan)
  assert.equal(failedSync.search, 'failed')
  assert.equal(calls, 1)

  const del = await f.request()
  assert.equal(del.ok, true)
  assert.equal(del.search, 'failed')
  assert.equal(await exists(f.log), false)
  assert.equal(f.archived.size, 0)
  assert.equal(calls, 2)
})

test('0.4.1 Session Controller forwarding emits one removal even if another listener fails', async t => {
  const f = await fixture(t)
  f.ctx.parallel = async (name, payload) => {
    assert.equal(name, 'workspace/session-deleted')
    assert.deepEqual(payload.sessionIds, [ID])
    assert.equal(await exists(f.log), false)
    f.ctx.emit('api-session/removed', ID)
    await f.listeners.get(name)(payload)
    throw new Error('another listener failed')
  }
  const result = await f.request()
  assert.equal(result.ok, true)
  assert.deepEqual(f.calls.emit, [['api-session/removed', ID]])
  assert.match(result.results[0].warnings[0], /another listener failed/)
})

test('a removal forwarded for a different session does not suppress the legacy fallback', async t => {
  const f = await fixture(t)
  f.ctx.parallel = async () => { f.ctx.emit('api-session/removed', OTHER) }
  assert.equal((await f.request()).ok, true)
  assert.deepEqual(f.calls.emit, [['api-session/removed', OTHER], ['api-session/removed', ID]])
})

test('0.4 workspace/session-deleted is emitted on deletion and cancels pending restart requests on external deletion', async t => {
  const options = { status: 'idle', workspace: true }
  const f = await fixture(t, options)
  const parallelCalls = []
  let failNextNotice = false
  f.ctx.parallel = async (name, payload) => {
    parallelCalls.push([name, payload])
    if (failNextNotice) throw new AggregateError([new Error('downstream failed')])
  }

  // Queue an idle session with workspace preview, then simulate external deletion via workspace/session-deleted.
  const preview = await previewWork(f, true)
  assert.equal(preview.ok, true)
  const deferred = await f.request('delete', {
    sessionIds: [ID], restartIds: [ID],
    workspace: { token: preview.token, name: preview.preview.name },
  })
  assert.equal(deferred.ok, true)
  assert.equal((await f.request('scan')).entries[0].pending, true)

  const onDeleted = f.listeners.get('workspace/session-deleted')
  assert.equal(typeof onDeleted, 'function')
  await onDeleted({ sessionIds: [ID] })
  assert.equal((await f.request('scan')).entries[0].pending, false)

  // Now make the session cold and delete through the plugin: workspace/session-deleted is emitted.
  options.status = undefined
  failNextNotice = true
  const outcome = await f.request()
  assert.equal(outcome.ok, true)
  assert.ok(outcome.results[0].warnings.some(w => w.includes('deletion notice')))
  assert.deepEqual(parallelCalls, [['workspace/session-deleted', { sessionIds: [ID] }]])
  assert.deepEqual(f.calls.emit, [['api-session/removed', ID]])
})
