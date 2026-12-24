// Run with the installed DSH Node runtime (Desktop: ELECTRON_RUN_AS_NODE=1).
// Two independent Hosts share only a fresh temporary persistence root. No HTTP
// listener, model request, live profile, or real user session is involved.
import { strict as assert } from 'node:assert'
import { spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, readFile, readdir, rm, realpath, writeFile, unlink } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { Readable } from 'node:stream'
import * as plugin from '../index.js'

const requireDSH = createRequire(path.join(process.env.DSH_INSTALL_DIR, 'package.json'))
const installed = name => requireDSH(`@deepseek-ai/${name}`)
const { Context } = installed('cordis')
const { buildSessionHeader } = installed('dsh-session')
const id = () => `session-${randomUUID()}`
const prefix = 'dsh-purge-integration-'

async function host(root, phase, [idle, cold, keep, project], compression) {
  const ctx = new Context()
  const routes = new Map()
  function mount(name, config) {
    const pkg = installed(`dsh-${name}`)
    return ctx.plugin(pkg.default ?? pkg, config).await()
  }
  async function request(action, body = {}, expectedStatus = 200) {
    const req = Readable.from([Buffer.from(JSON.stringify(body))])
    req.method = 'POST'
    req.headers = { host: 'localhost', 'content-type': 'application/json' }
    let result, status
    await routes.get(`/dsh-purge-archived/${action}`)(req, {
      writeHead(value) { status = value },
      end(text) { result = JSON.parse(text) },
    }, { principal: { kind: 'owner' }, signal: new AbortController().signal })
    assert.equal(status, expectedStatus, JSON.stringify(result))
    return result
  }

  try {
    await mount('storage')
    await mount('storage-json', { root: path.join(root, 'kv') })
    await mount('storage-domain', { backend: 'json' })
    await mount('session-store')
    await mount('session-persistence-jsonl', { root: path.join(root, 'logs'), compression })
    await mount('session-data-persisted')
    await mount('session-projection')
    await mount('session-projection-cache', { writeEveryEvents: 200, writeIntervalMs: 5000 })
    await mount('agent')
    await mount('workspace')
    const search = compression === 'zstd'
    const index = path.join(root, 'test-search.sqlite')
    await mount('session-query-sqlite', { path: index, openAt: search ? 'startup' : 'never' })
    ctx.provide('webServer', { register(route) {
      assert.equal(route.auth, 'required')
      routes.set(route.path, route.handler)
      return () => routes.delete(route.path)
    } })
    // No scheduler or deliveries in this fixture. The Agent registry contributes
    // the real turn-activity listener to the Workspace waterfall.
    ctx.provide('schedule', {})
    const persistence = ctx.sessionPersistence
    const registry = ctx.workspaceRegistry
    const regular = path.join(root, 'regular')
    if (phase === 'create') await mkdir(regular)
    const workspace = await registry.create(regular, 'temporary')
    const dedicated = path.join(root, 'dedicated')
    if (phase === 'create') await mkdir(dedicated)
    const projectWorkspace = await registry.create(dedicated, 'dedicated')
    const scope = compression === 'zstd' ? { removeWorkspace: true } : {}
    const retired = path.join(root, 'retired')
    const makeHeader = sessionId => buildSessionHeader(sessionId, { cwd: regular })
    if (phase === 'create') {
      for (const sessionId of [cold, keep]) {
        const writer = await persistence.create(makeHeader(sessionId))
        await writer.flush()
        await writer.close()
        await workspace.attachSession(sessionId)
      }
      await registry.archiveSession(cold)
      const data = await ctx.sessionData.create(makeHeader(idle))
      const session = ctx.sessions.prepare(data, { mode: 'create' })
      await data.flush()
      const detach = ctx.sessions.enter(session)
      ctx.sessions.announce(session)
      const leave = ctx.agents.enter({ id: idle, session, status: 'idle' })
      try {
        await workspace.attachSession(idle)
        await registry.archiveSession(idle)
        await assert.rejects(persistence.open(idle, 'write'), { name: 'SessionAlreadyOwnedError' })
        const coldLog = (await persistence.stat(cold)).location.path
        const finder = path.join(path.dirname(coldLog), '.DS_Store')
        const sidecar = path.join(path.dirname(coldLog), `._${path.basename(coldLog)}`)
        await writeFile(finder, 'finder')
        await writeFile(sidecar, 'sidecar')
        await ctx.plugin(plugin).await()
        // Simulate deletion outside the plugin with one deliberately missing
        // temporary log. Keep the pin, membership and checkpoint as evidence.
        const orphan = id()
        const header = makeHeader(orphan)
        const writer = await persistence.create(header)
        await writer.flush()
        await writer.close()
        await workspace.attachSession(orphan)
        await registry.pinSession(orphan)
        const table = ctx.storageDomain.get('session_projcache').table('sessions')
        const checkpoint = { identity: { formatVersion: header.version, createdAt: header.createdAt,
          cwd: regular, isSeeded: false, inheritedEventCount: 0 }, rows: {} }
        await (table.set ?? table.put).call(table, orphan, checkpoint)
        assert.ok(table.get(orphan))
        const indexed = sessionId => {
          // Read-only verification against a test database, never a profile.
          const { DatabaseSync } = process.getBuiltinModule('node:sqlite')
          const db = new DatabaseSync(index, { readOnly: true })
          try {
            const tables = db.prepare("SELECT name FROM sqlite_schema WHERE type='table' AND name LIKE '%session%'").all()
            return tables.some(({ name }) => /^[a-z_]+$/.test(name) && db.prepare(`PRAGMA table_info(${name})`).all().some(c => c.name === 'id') &&
              db.prepare(`SELECT 1 FROM ${name} WHERE id = ?`).get(sessionId) !== undefined)
          } finally { db.close() }
        }
        if (search) {
          await ctx.sessionQuery.searchSessions({ query: 'fixture', limit: 1 })
          assert.ok(indexed(orphan) && indexed(keep))
        }
        const file = (await persistence.stat(orphan)).location.path
        assert.equal(await realpath(file), file)
        assert.equal(path.basename(path.dirname(file)), orphan)
        assert.equal(path.dirname(path.dirname(path.dirname(file))), path.join(root, 'logs'))
        await unlink(file)
        const review = await request('history', { action: 'preview' })
        assert.deepEqual(review.rows, [{ id: orphan, cache: true, pin: true, workspaces: 1 }])
        assert.equal(review.search, search ? 'ready' : 'disabled')
        if (search) assert.ok(indexed(orphan))
        const resultHistory = await request('history', { action: 'clean', token: review.token })
        assert.equal(resultHistory.cleaned, 1, JSON.stringify(resultHistory))
        assert.equal(resultHistory.search, search ? 'synced' : 'disabled')
        assert.equal(table.get(orphan), undefined)
        assert.ok(!registry.pinnedSessionIds.includes(orphan) && !workspace.sessionIds.includes(orphan))
        if (search) assert.ok(!indexed(orphan) && indexed(keep) && indexed(cold))
        else await assert.rejects(realpath(index), { code: 'ENOENT' })
        assert.ok((await persistence.stat(keep)) && (await persistence.stat(cold)))
        // Two real members, including one not archived. The first deletion
        // keeps its files; only the last can remove the directory and record.
        await mkdir(retired)
        const retiring = await registry.create(retired, 'temporary')
        const first = id(), last = id()
        for (const sessionId of [first, last]) {
          const writer = await persistence.create(buildSessionHeader(sessionId, { cwd: retired }))
          await writer.flush()
          await writer.close()
          await retiring.attachSession(sessionId)
        }
        await writeFile(path.join(retired, '.previous'), 'previous chat')
        await registry.archiveSession(first)
        const denied = await request('workspace-preview', { sessionId: first, restart: false, removeWorkspace: true }, 409)
        assert.equal(denied.code, 'WORKSPACE_SHARED')
        assert.equal((await request('delete', { sessionId: first })).ok, true)
        await registry.archiveSession(last)
        assert.deepEqual([...retiring.sessionIds], [last])
        const rowAfterDelete = (await request('scan')).entries.find(row => row.sessionId === last)
        assert.equal(rowAfterDelete.workspaceMemberCount, 1)
        if (registry.environments) {
          // In 0.4 an additional resource in another environment may point to
          // the very same folder. It must invalidate an existing preview.
          const env = workspace.defaultEnvironmentId
          const resources = registry.environments.require(env).resources
          const stale = await request('workspace-preview', { sessionId: last, restart: false, removeWorkspace: true })
          await registry.environments.setResources(env, [...resources, { kind: 'dir', path: retired }])
          const changed = await request('delete', { sessionId: last,
            workspace: { name: 'retired', token: stale.token, removeWorkspace: true } })
          assert.equal(changed.results[0].code, 'WORKSPACE_SHARED')
          assert.ok(await persistence.stat(last))
          assert.equal(await readFile(path.join(retired, '.previous'), 'utf8'), 'previous chat')
          await registry.environments.setResources(env, resources)
        }
        const finalPlan = await request('workspace-preview', { sessionId: last, restart: false, removeWorkspace: true })
        assert.equal(finalPlan.preview.files, 1)
        const removal = await request('delete', { sessionId: last,
          workspace: { name: 'retired', token: finalPlan.token, removeWorkspace: true } })
        assert.equal(removal.results[0].workspaceRemoved, true, JSON.stringify(removal))
        assert.equal(registry.get(retiring.id), undefined)
        await assert.rejects(readdir(retired), { code: 'ENOENT' })
        assert.ok(registry.get(workspace.id), 'another workspace with the same title survives')
        const projectData = await ctx.sessionData.create(buildSessionHeader(project, { cwd: dedicated }))
        const projectSession = ctx.sessions.prepare(projectData, { mode: 'create' })
        await projectData.flush()
        const exitProject = ctx.sessions.enter(projectSession)
        ctx.sessions.announce(projectSession)
        try {
          await projectWorkspace.attachSession(project)
          await registry.archiveSession(project)
          await writeFile(path.join(dedicated, 'example.txt'), 'temporary')
          const preview = await request('workspace-preview', { sessionId: project, restart: true, ...scope })
          assert.equal(preview.preview.files, 1)
          const queued = await request('delete', { sessionIds: [project], restartIds: [project],
            workspace: { token: preview.token, name: 'dedicated', ...scope } })
          assert.equal(queued.results[0].pendingWorkspace, true, JSON.stringify(queued))
          assert.equal(await readFile(path.join(dedicated, 'example.txt'), 'utf8'), 'temporary')
        } finally {
          await projectData.close()
          exitProject()
        }
        const scan = await request('scan')
        assert.equal(scan.entries.length, 3)
        assert.equal(scan.entries.find(entry => entry.sessionId === cold).problem, undefined)
        const row = scan.entries.find(entry => entry.sessionId === idle)
        assert.equal(row.live, false)
        assert.equal(row.resident, true)
        assert.equal(row.problem, undefined)
        const result = await request('delete', { sessionIds: [cold, idle], restartIds: [idle] })
        assert.equal(result.ok, true, JSON.stringify(result))
        assert.deepEqual(result.results.map(item => item.reason), ['archived', 'deferred'])
        assert.equal(result.search, search ? 'synced' : 'disabled')
        if (search) assert.ok(!indexed(cold) && indexed(keep))
        assert.equal(await persistence.stat(cold), undefined)
        assert.equal(await readFile(finder, 'utf8'), 'finder')
        assert.equal(await readFile(sidecar, 'utf8'), 'sidecar')
        const idleLog = (await persistence.stat(idle)).location.path
        await writeFile(path.join(path.dirname(idleLog), 'desktop.ini'), 'explorer')
        assert.ok((await request('scan')).entries.every(row => row.pending))
      } finally {
        await data.close()
        leave()
        detach()
      }
    } else {
      assert.deepEqual(new Set(registry.archivedSessionIds), new Set([idle, project]))
      const idleLog = (await persistence.stat(idle)).location.path
      await ctx.plugin(plugin).await()
      const scan = await request('scan')
      assert.deepEqual(scan.entries, [], JSON.stringify(scan))
      assert.equal(await persistence.stat(idle), undefined)
      assert.equal(await readFile(path.join(path.dirname(idleLog), 'desktop.ini'), 'utf8'), 'explorer')
      assert.equal(ctx.storageDomain.get('session_projcache').table('sessions').get(idle), undefined)
      assert.deepEqual([...registry.archivedSessionIds], [])
      assert.deepEqual([...workspace.sessionIds], [keep])
      await assert.rejects(readdir(retired), { code: 'ENOENT' })
      if (scope.removeWorkspace) {
        await assert.rejects(readdir(dedicated), { code: 'ENOENT' })
        assert.equal(registry.get(projectWorkspace.id), undefined)
      } else {
        assert.deepEqual(await readdir(dedicated), [])
        assert.deepEqual([...projectWorkspace.sessionIds], [])
      }
      assert.equal(registry.list().length, scope.removeWorkspace ? 1 : 2)
      assert.equal(await persistence.stat(project), undefined)
    }
    assert.ok(await persistence.stat(keep))
    console.log(`${compression} ${phase}: passed`)
  } finally {
    await ctx.fiber.dispose()
  }
}

const temp = await realpath(tmpdir())
if (process.argv.length === 2) {
  console.log(`DSH workspace ${installed('dsh-workspace/package.json').version}, Node ${process.version}`)
  for (const compression of ['zstd', 'none']) {
    const root = await mkdtemp(path.join(temp, prefix))
    const ids = [id(), id(), id(), id()]
    try {
      for (const phase of ['create', 'restart']) {
        const child = spawnSync(process.execPath, [import.meta.filename, root, phase, compression, ...ids], {
          stdio: 'inherit', timeout: 30000, windowsHide: true,
        })
        if (child.error) throw child.error
        assert.equal(child.status, 0, `${phase} process failed`)
      }
    } finally {
      assert.equal(path.dirname(root), temp)
      assert.ok(path.basename(root).startsWith(prefix))
      assert.equal(await realpath(root), root)
      await rm(root, { recursive: true, force: true })
    }
  }
} else {
  const [root, phase, compression, ...ids] = process.argv.slice(2)
  assert.equal(path.dirname(root), temp)
  assert.ok(path.basename(root).startsWith(prefix))
  assert.equal(await realpath(root), root)
  await host(root, phase, ids, compression)
}
