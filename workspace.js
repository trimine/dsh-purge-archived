import { createHash } from 'node:crypto'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { assertPlainPath, assertPlainPathWithin } from './path-safety.js'

// A Workspace is a grouping, not a grant to remove an arbitrary cwd. Only an
// explicit preview can produce a plan. Never accept a filesystem path over HTTP.
const MAX_ENTRIES = 20000
const MAX_DEPTH = 64
const CASE_INSENSITIVE = process.platform === 'win32' || process.platform === 'darwin'
const DERIVED_ORIGINS = new Set(['subagent', 'side', 'rewind'])
const USER_LIBRARIES = ['Desktop', 'Documents', 'Downloads', 'Pictures', 'Music', 'Videos', 'Movies']
const TOP_LEVEL_PROTECTED = /^(users|home|var|opt|private|volumes|mnt|media|tmp|windows|program files(?: \(x86\))?|programdata|documents|downloads|desktop|pictures|music|videos|movies)$/i

function comparePath(value) {
  const resolved = path.resolve(value)
  return CASE_INSENSITIVE ? resolved.toLowerCase() : resolved
}

export function contains(root, target) {
  const relative = path.relative(comparePath(root), comparePath(target))
  return !path.isAbsolute(relative) && relative !== '..' && !relative.startsWith(`..${path.sep}`)
}

async function expandCanonical(paths) {
  const result = new Set()
  for (const candidate of paths) {
    if (typeof candidate !== 'string' || !path.isAbsolute(candidate)) continue
    const resolved = path.resolve(candidate)
    result.add(resolved)
    try {
      result.add(await fs.realpath(resolved))
    } catch {
      // Non-existent or inaccessible optional system folder; keep raw spelling.
    }
  }
  return [...result]
}

async function protectedLists() {
  const home = os.homedir()
  const env = process.env
  const userRoots = [home, env.USERPROFILE, env.OneDrive, env.PUBLIC].filter(p => p && path.isAbsolute(p))
  const rawSystemTrees = [
    env.SystemRoot, env.ProgramFiles, env['ProgramFiles(x86)'], env.ProgramData,
    env.APPDATA, env.DSH_HOME, env.DSH_PROFILE_DIR, env.DSH_INSTALL_DIR,
    // Desktop replaces this whole tree, not just the CLI under DSH_INSTALL_DIR.
    // Restart requests may run before the Workspace controller is available.
    env.DSH_DESKTOP_INSTALLATION_DIRECTORY,
    path.join(home, '.dsh'), path.join(home, '.ssh'), path.join(home, '.gnupg'),
    path.join(home, '.config'), path.join(home, 'Library'), import.meta.dirname,
    ...(process.platform === 'win32' ? [] : [
      '/bin', '/boot', '/dev', '/etc', '/lib', '/lib64', '/proc', '/root', '/run', '/sbin',
      '/sys', '/usr', '/System', '/Library', '/Applications', '/private/etc',
      '/private/var/db', '/private/var/log', '/private/var/root', '/private/var/run', '/private/var/vm',
    ]),
  ]
  const rawProtectedFolders = [
    ...userRoots, os.tmpdir(), env.LOCALAPPDATA, process.cwd(), process.execPath,
    ...(process.platform === 'win32' ? [] : ['/private/tmp', '/private/var', '/private/var/folders']),
    ...userRoots.flatMap(base => USER_LIBRARIES.map(name => path.join(base, name))),
  ]
  const [systemTrees, protectedFolders, localAppData, tmpDirs] = await Promise.all([
    expandCanonical(rawSystemTrees),
    expandCanonical(rawProtectedFolders),
    expandCanonical([env.LOCALAPPDATA]),
    expandCanonical([os.tmpdir(), ...(process.platform === 'win32' ? [] : ['/private/tmp'])]),
  ])
  return { systemTrees, protectedFolders, localAppData, tmpDirs }
}

function refuse(code, detail) {
  throw Object.assign(new Error(code), { workspaceCode: code, ...(detail ? { workspaceDetail: detail } : {}) })
}

async function verifyRoot(ctx, root, logDirectory) {
  const volume = path.parse(root).root
  if (!path.isAbsolute(root) || path.resolve(root) !== root || root === volume ||
      (process.platform === 'win32' && !/^[a-z]:\\/i.test(root)) ||
      /[\x00-\x1f\u202a-\u202e\u2066-\u2069]/u.test(root) ||
      (logDirectory && (contains(root, logDirectory) || contains(logDirectory, root)))) refuse('WORKSPACE_PROTECTED')
  if (path.dirname(root) === volume && TOP_LEVEL_PROTECTED.test(path.basename(root))) {
    refuse('WORKSPACE_PROTECTED')
  }
  const { systemTrees, protectedFolders, localAppData, tmpDirs } = await protectedLists()
  const insideTmp = tmpDirs.some(dir => contains(dir, root))
  if (protectedFolders.some(folder => contains(root, folder)) ||
      (localAppData.some(dir => contains(dir, root)) && !insideTmp) ||
      systemTrees.some(tree => contains(root, tree) || contains(tree, root))) {
    refuse('WORKSPACE_PROTECTED')
  }
  await assertPlainPath(root)
  // The controller may have its own installationDirectory. Only probe the
  // registry's root, and never treat a failed probe as an empty result.
  const controller = ctx.get?.('workspaceController')
  if (typeof controller?.checkResources === 'function') {
    let check
    try {
      check = await controller.checkResources({ resources: [{ kind: 'dir', path: root }] })
    } catch {
      refuse('WORKSPACE_UNVERIFIED')
    }
    const inside = check?.insideInstallationDirectory // optional since 0.4.1-alpha.1
    if (inside !== undefined && !Array.isArray(inside)) refuse('WORKSPACE_UNVERIFIED')
    if (inside?.length) refuse('WORKSPACE_PROTECTED')
    if (!Array.isArray(check?.unavailable) || check.unavailable.length) refuse('WORKSPACE_UNVERIFIED')
  }
  const base = await inspectNode(root)
  if (!base.isDirectory() || await fs.realpath(root) !== root) refuse('WORKSPACE_UNVERIFIED')
  return base
}

// 0.3 registers a path. 0.4 registers an environment; membership alone is
// no longer evidence of a directory and even secondary resources can overlap.
function directories(registry, workspace) {
  const id = workspace.defaultEnvironmentId
  const store = registry.environments
  if (id === undefined && store === undefined) {
    if (typeof workspace.path !== 'string' || !path.isAbsolute(workspace.path)) refuse('WORKSPACE_UNVERIFIED')
    return [workspace.path]
  }
  const environment = id && store?.get(id)
  if (!environment || environment.id !== id || !Array.isArray(environment.resources) ||
      !environment.resources.length || environment.resources.some(resource =>
        resource?.kind !== 'dir' || typeof resource.path !== 'string' || !path.isAbsolute(resource.path))) {
    refuse('WORKSPACE_UNVERIFIED')
  }
  const paths = environment.resources.map(resource => resource.path)
  if (store.mainDirectory(id) !== paths[0]) refuse('WORKSPACE_UNVERIFIED')
  return paths
}

function workspaceTarget(ctx, sessionId) {
  const registry = ctx.workspaceRegistry
  const list = registry.list()
  const matches = list.filter(ws => ws.sessionIds.includes(sessionId))
  const ws = matches[0]
  if (matches.length !== 1 || !ws.id) refuse('WORKSPACE_UNVERIFIED')
  if (ws.sessionIds.length !== 1) refuse('WORKSPACE_SHARED', { kind: 'members', count: ws.sessionIds.length })
  const accounted = durableSessionIds(ctx, ws)
  if (accounted.length !== 1 || accounted[0] !== sessionId) refuse('WORKSPACE_RESIDUE')
  const paths = directories(registry, ws)
  if (paths.length !== 1) refuse('WORKSPACE_MULTIPLE_DIRECTORIES')
  const [root] = paths
  const overlapping = list.filter(other => other !== ws && directories(registry, other).some(dir =>
    contains(root, dir) || contains(dir, root)))
  if (overlapping.length) {
    refuse('WORKSPACE_SHARED', {
      kind: 'workspaces',
      workspaces: overlapping.slice(0, 10).map(other => ({ id: other.id, title: other.title || other.id })),
      count: overlapping.length,
    })
  }
  return { id: ws.id, environmentId: ws.defaultEnvironmentId, root }
}

function durableSessionIds(ctx, ws) {
  const table = ctx.storageDomain?.get('workspace')?.table('workspaces')
  if (!table) return ws.sessionIds
  const record = table.get(ws.id)
  if (!Array.isArray(record?.sessionIds)) refuse('WORKSPACE_UNVERIFIED')
  return record.sessionIds
}

// A 0.4 Workspace mutation also prunes every member whose header is not
// indexed. Never mutate an unrelated workspace or prune an unreviewed sibling.
export function detachTargets(ctx, sessionId) {
  const registry = ctx.workspaceRegistry
  const candidates = registry.environments && typeof registry.resolveBySession === 'function'
    ? [registry.resolveBySession(sessionId)].filter(Boolean) : registry.list()
  return candidates.filter(ws => {
    const accounted = durableSessionIds(ctx, ws)
    if (!accounted.includes(sessionId)) return false
    const visible = new Set(ws.sessionIds)
    if (accounted.some(id => id !== sessionId && !visible.has(id))) refuse('WORKSPACE_RESIDUE')
    return true
  })
}

function emptyWorkspaceTarget(ctx, workspaceId) {
  const registry = ctx.workspaceRegistry
  const list = registry.list()
  const ws = list.find(item => item?.id === workspaceId)
  if (!ws || !ws.id) refuse('WORKSPACE_UNVERIFIED')
  if (ws.sessionIds.length !== 0) refuse('WORKSPACE_SHARED', { kind: 'members', count: ws.sessionIds.length })
  if (durableSessionIds(ctx, ws).length !== 0) refuse('WORKSPACE_RESIDUE')
  const paths = directories(registry, ws)
  if (paths.length !== 1) refuse('WORKSPACE_MULTIPLE_DIRECTORIES')
  const [root] = paths
  const overlapping = list.filter(other => other !== ws && directories(registry, other).some(dir =>
    contains(root, dir) || contains(dir, root)))
  if (overlapping.length) {
    refuse('WORKSPACE_SHARED', {
      kind: 'workspaces',
      workspaces: overlapping.slice(0, 10).map(other => ({ id: other.id, title: other.title || other.id })),
      count: overlapping.length,
    })
  }
  return { id: ws.id, title: ws.title, environmentId: ws.defaultEnvironmentId, root }
}

export function missingRootParent(header, allSnapshots, liveIds) {
  if (!DERIVED_ORIGINS.has(header?.origin) || !header.parentSession) return null
  const seen = new Set([header.id])
  let parentId = header.parentSession
  while (typeof parentId === 'string' && parentId.length > 0) {
    if (seen.has(parentId)) return null
    seen.add(parentId)
    if (liveIds.has(parentId)) return null
    const parent = allSnapshots.get(parentId)
    if (!parent) return parentId
    if (!DERIVED_ORIGINS.has(parent.header?.origin) || !parent.header.parentSession) return null
    parentId = parent.header.parentSession
  }
  return null
}

function isOrphanDerived(header, allSnapshots, liveIds) {
  return missingRootParent(header, allSnapshots, liveIds) !== null
}

function isDescendantOf(header, targetId, allSnapshots) {
  if (!targetId || !DERIVED_ORIGINS.has(header?.origin) || !header.parentSession) return false
  const seen = new Set([header.id])
  let parentId = header.parentSession
  while (typeof parentId === 'string' && parentId.length > 0) {
    if (parentId === targetId) return true
    if (seen.has(parentId)) return false
    seen.add(parentId)
    const parent = allSnapshots.get(parentId)
    if (!parent || !DERIVED_ORIGINS.has(parent.header?.origin) || !parent.header.parentSession) return false
    parentId = parent.header.parentSession
  }
  return false
}

// A Session can move its local cwd or keep following an environment after
// detachment. Keep only these two values, never a lease or conversation body.
async function sessionLocation(ctx, { header, revision }, locations) {
  const id = header.id
  const backend = ctx.sessionPersistence.identity ?? ctx.sessionPersistence
  const cached = locations.get(id)
  if (revision !== undefined && cached?.revision === revision && cached.backend === backend &&
      cached.createdAt === header.createdAt && !ctx.sessions.get(id)) return cached
  const lease = await ctx.sessionQuery.observeSession(id, { projectionMode: 'none' })
  try {
    if (lease.header.id !== id || lease.header.createdAt !== header.createdAt) refuse('WORKSPACE_UNVERIFIED')
    if (lease.source === 'prepared' && lease.revision !== revision) refuse('WORKSPACE_CHANGED')
    const directory = lease.data?.getState?.('workingDirectory')
    const environment = lease.data?.getState?.('environment')
    for (const state of [directory, environment]) {
      if (state && (state.meta.error || !state.meta.registered)) refuse('WORKSPACE_UNVERIFIED')
    }
    const result = { cwd: directory?.value, environmentId: environment?.value?.id }
    if (lease.source === 'prepared' && revision !== undefined) {
      locations.set(id, { ...result, revision, backend, createdAt: header.createdAt })
    }
    return result
  } finally {
    lease[Symbol.dispose]()
  }
}

async function checkUsers(ctx, root, sessionId, environmentId, locations, prefetched) {
  const snapshots = prefetched ?? await ctx.sessionPersistence.list()
  const liveSessions = typeof ctx.sessions?.list === 'function' ? ctx.sessions.list() : []
  const allSnapshots = new Map()
  for (const snap of snapshots) {
    if (snap?.header?.id) allSnapshots.set(snap.header.id, snap)
  }
  const liveIds = new Set()
  for (const session of liveSessions) {
    if (session?.id) liveIds.add(session.id)
  }
  const orphanSubagents = []
  const ownSubagents = []
  const otherSessions = []
  const inside = dir => typeof dir === 'string' && path.isAbsolute(dir) && contains(root, dir)
  const canObserve = environmentId !== undefined && typeof ctx.sessionQuery.observeSession === 'function'
  for (const snapshot of snapshots) {
    const { header, location } = snapshot
    if (location?.path && contains(root, location.path)) refuse('WORKSPACE_PROTECTED')
    if (header.id === sessionId || liveIds.has(header.id)) continue
    if (!inside(header.cwd)) {
      if (!canObserve) continue
      const current = await sessionLocation(ctx, snapshot, locations)
      if (!inside(current.cwd) && current.environmentId !== environmentId) continue
    }
    if (isOrphanDerived(header, allSnapshots, liveIds)) {
      orphanSubagents.push({ id: header.id, origin: header.origin, parentSession: header.parentSession })
    } else if (isDescendantOf(header, sessionId, allSnapshots)) {
      ownSubagents.push({ id: header.id, origin: header.origin, parentSession: header.parentSession })
    } else {
      otherSessions.push({ id: header.id, origin: header.origin || null })
    }
  }
  const workingDirectory = typeof ctx.get === 'function' ? ctx.get('workingDirectory') : ctx.workingDirectory
  const liveBlockers = []
  for (const session of liveSessions) {
    if (!session || session.id === sessionId) continue
    const followed = environmentId && session.readonlyView?.().getState?.('environment')
    if (followed && (followed.meta.error || !followed.meta.registered)) refuse('WORKSPACE_UNVERIFIED')
    if (inside(session.header?.cwd) || inside(allSnapshots.get(session.id)?.header?.cwd) ||
        inside(workingDirectory?.get?.(session)) || (followed && followed.value?.id === environmentId)) liveBlockers.push(session.id)
  }
  if (orphanSubagents.length || ownSubagents.length || otherSessions.length || liveBlockers.length) {
    const otherCount = otherSessions.length + liveBlockers.length
    const kind = otherCount > 0
      ? 'sessions'
      : orphanSubagents.length > 0 && ownSubagents.length > 0
        ? 'subagents'
        : orphanSubagents.length > 0
          ? 'orphan-subagents'
          : 'own-subagents'
    refuse('WORKSPACE_SHARED', {
      kind,
      orphanCount: orphanSubagents.length,
      ownSubagentCount: ownSubagents.length,
      otherCount,
      totalCount: orphanSubagents.length + ownSubagents.length + otherCount,
      orphanIds: orphanSubagents.slice(0, 10).map(item => item.id),
      ownSubagentIds: ownSubagents.slice(0, 10).map(item => item.id),
      otherIds: [...otherSessions.map(item => item.id), ...liveBlockers].slice(0, 10),
    })
  }
}

async function walkWorkspace(root, base, hash, removeWorkspace) {
  const entries = []
  const preview = { path: root, name: path.basename(root), files: 0, directories: 0, bytes: 0, git: false }
  if (removeWorkspace) preview.removeWorkspace = true
  async function visit(file, info, depth) {
    const directory = info.isDirectory()
    const key = identity(info, directory)
    hash.update(JSON.stringify([path.relative(root, file), key, String(info.ctimeNs), String(info.mtimeNs)]))
    if (depth > MAX_DEPTH || preview.files + preview.directories > MAX_ENTRIES) refuse('WORKSPACE_TOO_LARGE')
    if (directory) {
      if (depth) await assertPlainPathWithin(root, file)
      if (await fs.realpath(file) !== file) refuse('WORKSPACE_UNSAFE_ENTRY')
      const children = await fs.readdir(file, { withFileTypes: true })
      if (children.length > MAX_ENTRIES) refuse('WORKSPACE_TOO_LARGE')
      for (const childEntry of children.sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0)) {
        if (!childEntry.isDirectory() && !childEntry.isFile()) refuse('WORKSPACE_UNSAFE_ENTRY')
        const name = childEntry.name
        if (name.toLowerCase() === '.git') preview.git = true
        const child = path.join(file, name)
        const childInfo = await inspectNode(child, base.dev)
        if (childEntry.isDirectory() !== childInfo.isDirectory()) refuse('WORKSPACE_CHANGED')
        if (childInfo.isDirectory()) preview.directories++
        else {
          preview.files++
          preview.bytes += Number(childInfo.size)
        }
        await visit(child, childInfo, depth + 1)
      }
    }
    if (depth) entries.push({ file, directory, key })
  }
  await visit(root, base, 0)
  return { entries, preview }
}

function identity(info, directory) {
  // Removing a child changes its parent's timestamps. Use stable node identity
  // during removal, but include directory timestamps in the consent fingerprint.
  return [info.dev, info.ino, ...(directory ? [] : [info.size, info.mtimeNs, info.ctimeNs])].join(':')
}

async function inspectNode(file, device) {
  const info = await fs.lstat(file, { bigint: true })
  if ((!info.isDirectory() && !info.isFile()) || (info.isFile() && info.nlink !== 1n) ||
      (device !== undefined && info.dev !== device) || !info.ino ||
      (process.getuid && info.uid !== BigInt(process.getuid()))) refuse('WORKSPACE_UNSAFE_ENTRY')
  return info
}

export async function planWorkspace(ctx, sessionId, facts, removeWorkspace = false) {
  const registry = ctx.workspaceRegistry
  const { id, environmentId, root } = workspaceTarget(ctx, sessionId)
  const cwd = facts.header?.cwd
  if (!root || !cwd || !path.isAbsolute(cwd) || !facts.directory) {
    refuse('WORKSPACE_UNVERIFIED')
  }
  const base = await verifyRoot(ctx, root, facts.directory)
  if (removeWorkspace && (typeof registry.delete !== 'function' || typeof registry.get !== 'function')) {
    refuse('WORKSPACE_UNVERIFIED')
  }
  const guard = () => {
    const current = workspaceTarget(ctx, sessionId)
    if (current.id !== id || current.root !== root || current.environmentId !== environmentId ||
        (removeWorkspace && registry.get(id)?.id !== id)) refuse('WORKSPACE_CHANGED')
  }
  if (path.resolve(cwd) !== root) {
    try {
      await assertPlainPath(cwd)
      if (await fs.realpath(cwd) !== root) refuse('WORKSPACE_UNVERIFIED')
    } catch (error) {
      if (error?.workspaceCode) throw error
      refuse('WORKSPACE_UNVERIFIED')
    }
  }
  // Detached sessions and subagents can still share this tree without a visible row.
  const locations = new Map()
  const checkWorkspaceUsers = () => checkUsers(ctx, root, sessionId, environmentId, locations)
  await checkWorkspaceUsers()
  const hash = createHash('sha256')
  // Keep 1.3's 0.3 empty-only fingerprint. Never reinterpret one as consent
  // to remove a root, deregister a workspace, or operate on a new environment.
  hash.update(JSON.stringify([sessionId, id, root]))
  if (environmentId) hash.update(JSON.stringify(['environment', environmentId]))
  if (removeWorkspace) hash.update('remove-workspace')
  const { entries, preview } = await walkWorkspace(root, base, hash, removeWorkspace)
  guard()
  return { preview, digest: hash.digest('hex'), guard, checkUsers: checkWorkspaceUsers, base, entries, registry, id }
}

export async function listEmptyWorkspaces(ctx) {
  const registry = ctx.workspaceRegistry
  const snapshots = await ctx.sessionPersistence.list()
  const locations = new Map()
  const canRemove = typeof registry.delete === 'function' && typeof registry.get === 'function'
  const items = []
  for (const ws of registry.list()) {
    if (!ws?.id || !Array.isArray(ws.sessionIds) || ws.sessionIds.length !== 0) continue
    let root = null
    let name = null
    try {
      const paths = directories(registry, ws)
      if (paths.length === 1) {
        root = paths[0]
        name = path.basename(root)
      }
    } catch {
      // Handled by emptyWorkspaceTarget below.
    }
    try {
      const target = emptyWorkspaceTarget(ctx, ws.id)
      root = target.root
      name = path.basename(root)
      await verifyRoot(ctx, root)
      await checkUsers(ctx, root, null, target.environmentId, locations, snapshots)
      items.push({ id: ws.id, title: ws.title || name || ws.id, path: root, name, eligible: true, canRemove })
    } catch (error) {
      items.push({
        id: ws.id,
        title: ws.title || name || ws.id,
        path: root,
        name,
        eligible: false,
        canRemove: false,
        code: error?.workspaceCode ?? 'WORKSPACE_UNVERIFIED',
        ...(error?.workspaceDetail ? { detail: error.workspaceDetail } : {}),
      })
    }
  }
  return items
}

export async function planEmptyWorkspace(ctx, workspaceId, removeWorkspace = false) {
  const registry = ctx.workspaceRegistry
  const { id, title, environmentId, root } = emptyWorkspaceTarget(ctx, workspaceId)
  const base = await verifyRoot(ctx, root)
  if (removeWorkspace && (typeof registry.delete !== 'function' || typeof registry.get !== 'function')) {
    refuse('WORKSPACE_UNVERIFIED')
  }
  const guard = () => {
    const current = emptyWorkspaceTarget(ctx, workspaceId)
    if (current.id !== id || current.root !== root || current.environmentId !== environmentId ||
        (removeWorkspace && registry.get(id)?.id !== id)) refuse('WORKSPACE_CHANGED')
  }
  const locations = new Map()
  const checkWorkspaceUsers = () => checkUsers(ctx, root, null, environmentId, locations)
  await checkWorkspaceUsers()
  const hash = createHash('sha256')
  hash.update(JSON.stringify(['empty-workspace', id, root]))
  if (environmentId) hash.update(JSON.stringify(['environment', environmentId]))
  if (removeWorkspace) hash.update('remove-workspace')
  const { entries, preview } = await walkWorkspace(root, base, hash, removeWorkspace)
  guard()
  return {
    preview: { ...preview, id, title: title || preview.name || id },
    digest: hash.digest('hex'),
    guard,
    checkUsers: checkWorkspaceUsers,
    base,
    entries,
    registry,
    id,
  }
}

// Post-order and non-recursive by design. A newly arrived file is never part
// of the approved list and a non-empty directory cannot be removed by rmdir.
export async function emptyWorkspace(plan, canContinue) {
  const { preview: { path: root }, guard, base, entries } = plan
  async function checkRoot() {
    await assertPlainPath(root)
    const now = await inspectNode(root, base.dev)
    if (!now.isDirectory() || now.ino !== base.ino || await fs.realpath(root) !== root) refuse('WORKSPACE_CHANGED')
  }
  function checkConsent() {
    if (!canContinue()) refuse('WORKSPACE_CHANGED')
    guard()
  }
  if (!plan.skipInitialCheckUsers) await plan.checkUsers()
  await checkRoot()
  checkConsent()
  let checkedParent
  for (const { file, directory, key } of entries) {
    const parent = path.dirname(file)
    if (parent !== checkedParent) {
      await checkRoot()
      if (parent !== root) {
        await assertPlainPathWithin(root, parent)
        if (await fs.realpath(parent) !== parent) refuse('WORKSPACE_CHANGED')
      }
      checkedParent = parent
    }
    const now = await inspectNode(file, base.dev)
    if (now.isDirectory() !== directory || identity(now, directory) !== key) refuse('WORKSPACE_CHANGED')
    checkConsent()
    if (directory) await fs.rmdir(file)
    else await fs.unlink(file)
    if (directory && checkedParent === file) checkedParent = undefined
  }
  await plan.checkUsers()
  await checkRoot()
  if ((await fs.readdir(root)).length) refuse('WORKSPACE_CHANGED')
  checkConsent()
  if (!plan.preview.removeWorkspace) return

  // Never use a recursive remove: even a late, unreviewed file must survive.
  // Delete the registration last, by its original stable id, not by path/title.
  await fs.rmdir(root)
  try {
    checkConsent()
    if (await plan.registry.delete(plan.id) !== true || plan.registry.get(plan.id) !== undefined ||
        plan.registry.list().some(ws => ws.id === plan.id)) refuse('WORKSPACE_REGISTRY_INCOMPLETE')
  } catch {
    refuse('WORKSPACE_REGISTRY_INCOMPLETE')
  }
}
