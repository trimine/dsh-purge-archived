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
function optionalInstalled(name) {
  try { requireDSH.resolve(`@deepseek-ai/${name}`) } catch (error) {
    if (error.code === 'MODULE_NOT_FOUND') return undefined
    throw error
  }
  return installed(name)
}
const hasSessionSearch = optionalInstalled('dsh-session-search-sqlite') !== undefined
const hasSqlitePersistence = optionalInstalled('dsh-session-persistence-sqlite') !== undefined
const { Context } = installed('cordis')
const { buildSessionHeader } = installed('dsh-session')
// Keep the handle separate from its awaited value. Cordis 4.3.1 resolves
// function plugins to undefined; older hosts expose plugin() instead of use().
function use(ctx, pkg, config) {
  const component = pkg.default ?? pkg
  return typeof ctx.use === 'function' ? ctx.use(component, config) : ctx.plugin(component, config)
}

const id = () => `session-${randomUUID()}`
const prefix = 'dsh-purge-integration-'
const userPromptEvent = (seq, text) => ({
  type: 'user/message',
  seq,
  time: Date.now(),
  surfaceOp: 'append',
  data: {
    id: `msg-${seq}`,
    role: 'user',
    source: { kind: 'user' },
    content: [{ type: 'text', text }],
  },
})

async function host(root, phase, [idle, cold, keep, project], compression) {
  const ctx = new Context()
  const routes = new Map()
  const mount = (name, config) => use(ctx, installed(`dsh-${name}`), config)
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
    // Exercise the real Windows Desktop policy without using an installation
    // path or changing the process environment. Older controllers omit it.
    const installation = path.join(root, 'desktop')
    const controller = optionalInstalled('dsh-api-workspace-controller')?.WorkspaceController
    const checkInstallation = process.platform === 'win32' && controller?.Config?.dict?.installationDirectory
    const nativeDelete = typeof controller?.prototype.deleteSession === 'function'
    if (checkInstallation || nativeDelete) {
      await mount('typert-registry')
      await mount('api-remote-access')
      await mount('api-workspace-controller', checkInstallation ? { installationDirectory: installation } : {})
    }
    const search = compression === 'zstd'
    const index = path.join(root, 'test-search.sqlite')
    const useSessionSearch = search && hasSessionSearch
    await mount('session-query-sqlite', {
      path: useSessionSearch ? ':memory:' : index,
      openAt: search && !useSessionSearch ? 'startup' : 'never',
    })
    if (useSessionSearch) {
      await mount('session-search-sqlite', { indexPath: index, warmup: false })
    }
    ctx.provide('webServer', { register(route) {
      assert.equal(route.auth, 'required')
      assert.equal(route.kind, 'exact')
      assert.ok(!routes.has(route.path), `duplicate route after reload: ${route.path}`)
      routes.set(route.path, route.handler)
      return () => routes.delete(route.path)
    } })
    // No scheduler or deliveries in this fixture. The Agent registry contributes
    // the real turn-activity listener to the Workspace waterfall.
    ctx.provide('schedule', {})
    const persistence = ctx.sessionPersistence
    const registry = ctx.workspaceRegistry
    const checkLocations = registry.environments && typeof ctx.sessionQuery.observeSession === 'function' &&
      optionalInstalled('dsh-session-environment') !== undefined
    if (checkLocations) {
      // Mount the real location projections. No Agent turns, grants or prompts.
      ctx.provide('fs', {})
      ctx.provide('sandboxPolicy', {})
      ctx.provide('systemPrompt', { context() {}, getContextOrder: () => 1 })
      await mount('working-directory', { defaultDirectory: root })
      await mount('session-environment')
    }
    // The 0.4.1-alpha.2 Session Controller forwards workspace/session-deleted
    // to the Client. Use its real listener, with no models, uploads or peers.
    const removals = []
    ctx.on('api-session/removed', sessionId => { removals.push(sessionId) })
    if (nativeDelete) {
      ctx.provide('agentDefaultModel', {})
      ctx.provide('llm', {})
      ctx.provide('attachments', { imageLimits: { maxImageBytes: 1024 } })
      ctx.provide('fileUploads', { registerAgentResolver: () => () => {} })
      ctx.provide('typertGateway', { getPendingRemoteEvents: () => [] })
      await mount('api-session-controller')
    }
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
        await writer.append([userPromptEvent(0, `searchable-token-${sessionId}`)])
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
        const purge = use(ctx, plugin)
        await purge
        if (checkInstallation) {
          const nested = path.join(installation, 'resources')
          await mkdir(nested, { recursive: true })
          const protectedWs = await registry.create(nested, 'pre-existing workspace')
          const blocked = await request('empty-workspaces', { action: 'preview', workspaceId: protectedWs.id }, 409)
          assert.equal(blocked.code, 'WORKSPACE_PROTECTED')
          assert.equal(blocked.token, undefined)
          assert.equal(await registry.delete(protectedWs.id), true)
          assert.deepEqual(await readdir(nested), [])
          console.log(`${compression} installation directory protection: passed`)
        }
        const deletedEvents = []
        ctx.on('workspace/session-deleted', ({ sessionIds }) => { deletedEvents.push(...sessionIds) })
        // Simulate deletion outside the plugin with one deliberately missing
        // temporary log. Keep the pin, membership and checkpoint as evidence.
        const orphan = id()
        const header = makeHeader(orphan)
        const writer = await persistence.create(header)
        await writer.append([userPromptEvent(0, `searchable-token-${orphan}`)])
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
            return tables.some(({ name }) => {
              if (!/^[a-z_]+$/.test(name)) return false
              const cols = db.prepare(`PRAGMA table_info(${name})`).all().map(c => c.name)
              const col = cols.includes('session_id') ? 'session_id' : cols.includes('id') ? 'id' : undefined
              return col !== undefined && db.prepare(`SELECT 1 FROM ${name} WHERE ${col} = ?`).get(sessionId) !== undefined
            })
          } finally { db.close() }
        }
        if (search) {
          if (useSessionSearch) {
            for (const sid of [orphan, cold, keep]) {
              const hit = await ctx.sessionSearch.searchSession({ sessionId: sid, query: `searchable-token-${sid}`, limit: 5 })
              assert.equal(hit.items.length, 1, JSON.stringify(hit))
            }
            const beforeOrphan = await ctx.sessionSearch.search({ query: `searchable-token-${orphan}`, limit: 5 })
            assert.ok(beforeOrphan.items.some(hit => hit.sessionId === orphan), JSON.stringify(beforeOrphan))
            const beforeCold = await ctx.sessionSearch.search({ query: `searchable-token-${cold}`, limit: 5 })
            assert.ok(beforeCold.items.some(hit => hit.sessionId === cold), JSON.stringify(beforeCold))
          } else {
            await ctx.sessionQuery.searchSessions({ query: 'fixture', limit: 1 })
          }
          assert.ok(indexed(orphan) && indexed(keep) && indexed(cold))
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
        if (search) {
          assert.ok(!indexed(orphan) && indexed(keep) && indexed(cold))
          if (useSessionSearch) {
            const afterOrphan = await ctx.sessionSearch.search({ query: `searchable-token-${orphan}`, limit: 5 })
            assert.equal(afterOrphan.items.length, 0, JSON.stringify(afterOrphan))
          }
        }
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
        // Simulate an orphan subagent (bare UUID) left behind by the deleted `first` chat.
        const orphanSub = randomUUID()
        const subWriter = await persistence.create(buildSessionHeader(orphanSub, {
          cwd: retired, origin: 'subagent', parentSession: first,
        }))
        await subWriter.flush()
        await subWriter.close()
        const blockedByOrphan = await request('workspace-preview', { sessionId: last, restart: false, removeWorkspace: true }, 409)
        assert.equal(blockedByOrphan.code, 'WORKSPACE_SHARED')
        assert.equal(blockedByOrphan.detail?.kind, 'orphan-subagents')
        assert.equal(blockedByOrphan.detail?.orphanCount, 1)
        const subReview = await request('history', { action: 'preview' })
        assert.ok(subReview.orphans.some(item => item.id === orphanSub), JSON.stringify(subReview))
        const subClean = await request('history', { action: 'clean', token: subReview.token })
        assert.equal(subClean.ok, true, JSON.stringify(subClean))
        assert.equal(subClean.cleaned, 1)
        assert.equal(await persistence.stat(orphanSub), undefined)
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
        if (checkLocations) {
          for (const [type, data] of [['workspace-root/change', { cwd: retired }],
            ['environment/change', { id: retiring.defaultEnvironmentId }]]) {
            const detached = id()
            const writer = await persistence.create(makeHeader(detached))
            try {
              await writer.append([{ type, data, time: Date.now(), seq: 0 }])
            } finally { await writer.close() }
            await workspace.attachSession(detached)
            await workspace.detachSession(detached)
            const blocked = await request('workspace-preview', { sessionId: last, restart: false }, 409)
            assert.equal(blocked.code, 'WORKSPACE_SHARED', JSON.stringify(blocked))
            assert.deepEqual(blocked.detail.otherIds, [detached])
            await registry.archiveSession(detached)
            assert.equal((await request('delete', { sessionId: detached })).ok, true)
          }
          console.log(`${compression} moved and detached sessions: passed`)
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
        if (search) {
          assert.ok(!indexed(cold) && indexed(keep))
          if (useSessionSearch) {
            const afterCold = await ctx.sessionSearch.search({ query: `searchable-token-${cold}`, limit: 5 })
            assert.equal(afterCold.items.length, 0, JSON.stringify(afterCold))
            const stillKeep = await ctx.sessionSearch.search({ query: `searchable-token-${keep}`, limit: 5 })
            assert.ok(stillKeep.items.some(hit => hit.sessionId === keep), JSON.stringify(stillKeep))
          }
        }
        assert.ok(deletedEvents.includes(cold) && deletedEvents.includes(first) && deletedEvents.includes(last), JSON.stringify(deletedEvents))
        for (const sid of [cold, first, last, orphanSub]) {
          assert.equal(removals.filter(id => id === sid).length, 1, 'exactly one removal per deleted session')
        }
        assert.ok(!removals.includes(idle) && !removals.includes(keep))
        assert.equal(await persistence.stat(cold), undefined)
        assert.equal(await readFile(finder, 'utf8'), 'finder')
        assert.equal(await readFile(sidecar, 'utf8'), 'sidecar')
        const idleLog = (await persistence.stat(idle)).location.path
        await writeFile(path.join(path.dirname(idleLog), 'desktop.ini'), 'explorer')
        // A Cordis reload must re-register the routes without consuming the
        // queue. Only the next process may perform the requested deletions.
        await purge.restart()
        await purge
        const reloaded = await request('scan')
        assert.deepEqual(new Set(reloaded.entries.map(row => row.sessionId)), new Set([idle, project]))
        assert.ok(reloaded.entries.every(row => row.pending))
        if (typeof registry.deleteSession === 'function') {
          // External permanent deletion via 0.4 workspaceRegistry.deleteSession() clears pending restart state.
          const external = id()
          const extData = await ctx.sessionData.create(makeHeader(external))
          const extSession = ctx.sessions.prepare(extData, { mode: 'create' })
          await extData.flush()
          const detachExt = ctx.sessions.enter(extSession)
          ctx.sessions.announce(extSession)
          const leaveExt = ctx.agents.enter({ id: external, session: extSession, status: 'idle' })
          let closedExt = false
          const stopDispose = ctx.on('workspace/session-stop', async ({ sessionIds }) => {
            if (!sessionIds.includes(external) || closedExt) return
            closedExt = true
            await extData.close()
            leaveExt()
            detachExt()
          })
          try {
            await workspace.attachSession(external)
            await registry.archiveSession(external)
            // An empty SessionData.flush() need not publish a JSONL generation.
            // Scanning must not flush it or classify it as a missing log.
            const scanned = (await request('scan')).entries.find(e => e.sessionId === external)
            assert.equal(scanned.problem, undefined)
            assert.ok(scanned.logFound === true || scanned.unmaterialized === true)
            const queuedExt = await request('delete', { sessionIds: [external], restartIds: [external] })
            assert.equal(queuedExt.ok, true, JSON.stringify(queuedExt))
            assert.equal((await persistence.stat(external)).location.kind, 'jsonl')
            assert.equal((await request('scan')).entries.find(e => e.sessionId === external)?.pending, true)
            if (nativeDelete) {
              const result = await ctx.workspaceController.deleteSession({ sessionId: external })
              assert.deepEqual(result.deletedSessionIds, [external])
              assert.equal(removals.filter(id => id === external).length, 1)
              console.log(`${compression} native deletion and Session Controller notifications: passed`)
            } else await registry.deleteSession(external)
            assert.equal((await request('scan')).entries.find(e => e.sessionId === external), undefined)
          } finally {
            stopDispose()
            if (!closedExt) {
              await extData.close()
              leaveExt()
              detachExt()
            }
          }
        }
      } finally {
        await data.close()
        leave()
        detach()
      }
    } else {
      assert.deepEqual(new Set(registry.archivedSessionIds), new Set([idle, project]))
      const idleLog = (await persistence.stat(idle)).location.path
      await use(ctx, plugin)
      const scan = await request('scan')
      assert.deepEqual(scan.entries, [], JSON.stringify(scan))
      assert.deepEqual(removals.sort(), [idle, project].sort())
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
        await writeFile(path.join(dedicated, 'leftover.txt'), 'leftover')
        const emptyList = await request('empty-workspaces', { action: 'list' })
        assert.equal(emptyList.ok, true)
        assert.equal(emptyList.workspaces.length, 1)
        assert.equal(emptyList.workspaces[0].id, projectWorkspace.id)
        assert.equal(emptyList.workspaces[0].eligible, true)
        const emptyPreview = await request('empty-workspaces', {
          action: 'preview', workspaceId: projectWorkspace.id, removeWorkspace: true,
        })
        assert.equal(emptyPreview.preview.files, 1)
        const emptyRemoved = await request('empty-workspaces', {
          action: 'clean', workspaceId: projectWorkspace.id,
          token: emptyPreview.token, name: emptyPreview.preview.name, removeWorkspace: true,
        })
        assert.equal(emptyRemoved.ok, true, JSON.stringify(emptyRemoved))
        assert.equal(emptyRemoved.workspaceRemoved, true)
        await assert.rejects(readdir(dedicated), { code: 'ENOENT' })
        assert.equal(registry.get(projectWorkspace.id), undefined)
      }
      assert.equal(registry.list().length, 1)
      assert.equal(await persistence.stat(project), undefined)
    }
    assert.ok(await persistence.stat(keep))
    console.log(`${compression} ${phase}: passed`)
  } finally {
    await ctx.fiber.dispose()
  }
}

async function verifySqlitePersistenceFailClosed(root) {
  const ctx = new Context()
  const routes = new Map()
  const mount = (name, config) => use(ctx, installed(`dsh-${name}`), config)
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
    await mount('session-persistence-sqlite', { root: path.join(root, 'sqlite-sessions') })
    await mount('session-data-persisted')
    await mount('session-projection')
    await mount('session-projection-cache', { writeEveryEvents: 200, writeIntervalMs: 5000 })
    await mount('agent')
    await mount('workspace')
    await mount('session-query-sqlite', { path: ':memory:', openAt: 'never' })
    ctx.provide('webServer', { register(route) { routes.set(route.path, route.handler); return () => routes.delete(route.path) } })
    ctx.provide('schedule', {})
    await use(ctx, plugin)
    const dir = path.join(root, 'proj')
    await mkdir(dir)
    const ws = await ctx.workspaceRegistry.create(dir, 'sqlite-proj')
    const sid = id()
    const writer = await ctx.sessionPersistence.create(buildSessionHeader(sid, { cwd: dir }))
    await writer.flush()
    await writer.close()
    await ws.attachSession(sid)
    await ctx.workspaceRegistry.archiveSession(sid)
    const scan = await request('scan')
    assert.equal(scan.deletionAvailable, false)
    assert.equal(scan.entries.length, 1)
    const del = await request('delete', { sessionId: sid })
    assert.equal(del.ok, false)
    assert.equal(del.results[0].code, 'UNSUPPORTED_SAFE_DELETE')
    assert.ok(await ctx.sessionPersistence.stat(sid))
    console.log('sqlite persistence fail-closed: passed')
  } finally {
    await ctx.fiber.dispose()
  }
}

const temp = await realpath(tmpdir())
if (process.argv.length === 2) {
  const version = installed('dsh-workspace/package.json').version
  console.log(`DSH workspace ${version}, Node ${process.version}`)
  const boot = optionalInstalled('dsh-app-boot')
  if (boot?.evaluatePluginCompatibility) {
    const manifest = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))
    assert.equal(boot.getDshRuntimeVersion(), version)
    assert.equal(boot.evaluatePluginCompatibility(manifest), undefined)
    console.log(`DSH ${version} version gate: passed`)
    if (boot.bundlePatchPaths && boot.loadOverlayPatches && boot.composeEntries) {
      const dir = path.resolve(import.meta.dirname, '..')
      const layers = boot.bundlePatchPaths(dir, manifest.dsh.bundle).map(file => boot.loadOverlayPatches('dsh', file))
      const entries = boot.composeEntries(layers)
      assert.deepEqual(entries.map(({ id, name }) => [id, name]), [['purge-archived', manifest.name]])
      const own = createRequire(import.meta.url)
      assert.equal(own.resolve(`${manifest.name}/client`), path.join(dir, 'client.js'))
      for (const name of manifest.dsh.client.inject) requireDSH.resolve(`${name}/client`)
      console.log(`DSH ${version} bundle patch and client entry resolution: passed`)
    }
  }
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
  if (hasSqlitePersistence) {
    const root = await mkdtemp(path.join(temp, prefix))
    try {
      const child = spawnSync(process.execPath, [import.meta.filename, root, 'sqlite-fail-closed'], {
        stdio: 'inherit', timeout: 30000, windowsHide: true,
      })
      if (child.error) throw child.error
      assert.equal(child.status, 0, 'sqlite-fail-closed process failed')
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
  if (phase === 'sqlite-fail-closed') await verifySqlitePersistenceFailClosed(root)
  else await host(root, phase, ids, compression)
}
