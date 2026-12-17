// Run with the installed DSH Node runtime (Desktop: ELECTRON_RUN_AS_NODE=1).
// Two independent Hosts share only a fresh temporary persistence root. No HTTP
// listener, model request, live profile, or real user session is involved.
import { strict as assert } from 'node:assert'
import { spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, readFile, readdir, rm, realpath, writeFile } from 'node:fs/promises'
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
  async function request(action, body = {}) {
    const req = Readable.from([Buffer.from(JSON.stringify(body))])
    req.method = 'POST'
    req.headers = { host: 'localhost', 'content-type': 'application/json' }
    let result
    await routes.get(`/dsh-purge-archived/${action}`)(req, {
      writeHead(status) { assert.equal(status, 200) },
      end(text) { result = JSON.parse(text) },
    }, { principal: { kind: 'owner' }, signal: new AbortController().signal })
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
    await mount('session-query-sqlite', { path: ':memory:', openAt: 'never' })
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
        const projectData = await ctx.sessionData.create(buildSessionHeader(project, { cwd: dedicated }))
        const projectSession = ctx.sessions.prepare(projectData, { mode: 'create' })
        await projectData.flush()
        const exitProject = ctx.sessions.enter(projectSession)
        ctx.sessions.announce(projectSession)
        try {
          await projectWorkspace.attachSession(project)
          await registry.archiveSession(project)
          await writeFile(path.join(dedicated, 'example.txt'), 'temporary')
          const preview = await request('workspace-preview', { sessionId: project, restart: true })
          assert.equal(preview.preview.files, 1)
          const queued = await request('delete', { sessionIds: [project], restartIds: [project],
            workspace: { token: preview.token, name: 'dedicated' } })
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
      assert.deepEqual(await readdir(dedicated), [])
      assert.equal(await persistence.stat(project), undefined)
      assert.deepEqual([...projectWorkspace.sessionIds], [])
    }
    assert.ok(await persistence.stat(keep))
    console.log(`${compression} ${phase}: passed`)
  } finally {
    await ctx.fiber.dispose()
  }
}

const temp = await realpath(tmpdir())
if (process.argv.length === 2) {
  console.log(`DSH ${installed('dsh/package.json').version}, Node ${process.version}`)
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
