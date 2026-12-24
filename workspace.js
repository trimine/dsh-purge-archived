import { createHash } from 'node:crypto'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { assertPlainPath } from './path-safety.js'

// A Workspace is a grouping, not a grant to remove an arbitrary cwd. Only an
// explicit preview can produce a plan. Never accept a filesystem path over HTTP.
const MAX_ENTRIES = 20000
const MAX_DEPTH = 64
const home = os.homedir()
const env = process.env
const systemTrees = [
  env.SystemRoot, env.ProgramFiles, env['ProgramFiles(x86)'], env.ProgramData,
  env.APPDATA, env.DSH_HOME, env.DSH_PROFILE_DIR, env.DSH_INSTALL_DIR,
  path.join(home, '.dsh'), path.join(home, '.ssh'), path.join(home, '.gnupg'),
  path.join(home, '.config'), path.join(home, 'Library'), import.meta.dirname,
  ...(process.platform === 'win32' ? [] : [
    '/bin', '/boot', '/dev', '/etc', '/lib', '/lib64', '/proc', '/root', '/run', '/sbin',
    '/sys', '/usr', '/System', '/Library', '/Applications', '/private/etc',
  ]),
].filter(p => p && path.isAbsolute(p))
const protectedFolders = [
  home, os.tmpdir(), env.PUBLIC, env.OneDrive, env.LOCALAPPDATA, process.cwd(), process.execPath,
  ...['Desktop', 'Documents', 'Downloads', 'Pictures', 'Music', 'Videos', 'Movies'].map(name => path.join(home, name)),
].filter(p => p && path.isAbsolute(p))

function contains(root, target) {
  const relative = path.relative(root, target)
  return !path.isAbsolute(relative) && relative !== '..' && !relative.startsWith(`..${path.sep}`)
}

function refuse(code) {
  throw Object.assign(new Error(code), { workspaceCode: code })
}

function protect(root, logDirectory) {
  const volume = path.parse(root).root
  if (!path.isAbsolute(root) || path.resolve(root) !== root || root === volume ||
      (process.platform === 'win32' && !/^[a-z]:\\/i.test(root)) ||
      /[\x00-\x1f\u202a-\u202e\u2066-\u2069]/u.test(root) ||
      protectedFolders.some(folder => contains(root, folder)) ||
      (env.LOCALAPPDATA && contains(env.LOCALAPPDATA, root) && !contains(os.tmpdir(), root)) ||
      systemTrees.some(tree => contains(root, tree) || contains(tree, root)) ||
      /^(users|home|var|opt|private|volumes|mnt|media|tmp|windows|program files(?: \(x86\))?|programdata|documents|downloads|desktop|pictures|music|videos)$/i.test(path.basename(root)) ||
      contains(root, logDirectory) || contains(logDirectory, root)) refuse('WORKSPACE_PROTECTED')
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

function workspaceTarget(registry, sessionId) {
  const list = registry.list()
  const matches = list.filter(ws => ws.sessionIds.includes(sessionId))
  const ws = matches[0]
  if (matches.length !== 1 || !ws.id) refuse('WORKSPACE_UNVERIFIED')
  if (ws.sessionIds.length !== 1) refuse('WORKSPACE_SHARED')
  const paths = directories(registry, ws)
  if (paths.length !== 1) refuse('WORKSPACE_MULTIPLE_DIRECTORIES')
  const [root] = paths
  if (list.some(other => other !== ws && directories(registry, other).some(dir =>
    contains(root, dir) || contains(dir, root)))) refuse('WORKSPACE_SHARED')
  return { id: ws.id, environmentId: ws.defaultEnvironmentId, root }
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
  const { id, environmentId, root } = workspaceTarget(registry, sessionId)
  const cwd = facts.header?.cwd
  if (!root || !cwd || !path.isAbsolute(cwd) || !facts.directory || path.resolve(cwd) !== root) {
    refuse('WORKSPACE_UNVERIFIED')
  }
  protect(root, facts.directory)
  if (removeWorkspace && (typeof registry.delete !== 'function' || typeof registry.get !== 'function')) {
    refuse('WORKSPACE_UNVERIFIED')
  }
  const guard = () => {
    const current = workspaceTarget(registry, sessionId)
    if (current.id !== id || current.root !== root || current.environmentId !== environmentId ||
        (removeWorkspace && registry.get(id)?.id !== id)) refuse('WORKSPACE_CHANGED')
  }
  await assertPlainPath(root)
  const base = await inspectNode(root)
  if (!base.isDirectory() || await fs.realpath(root) !== root) refuse('WORKSPACE_UNVERIFIED')
  // Detached sessions and subagents can still share this tree without a visible row.
  async function checkUsers() {
    for (const { header, location } of await ctx.sessionPersistence.list()) {
      if (location?.path && contains(root, location.path)) refuse('WORKSPACE_PROTECTED')
      if (header.id !== sessionId && header.cwd && path.isAbsolute(header.cwd) && contains(root, header.cwd)) {
        refuse('WORKSPACE_SHARED')
      }
    }
  }
  await checkUsers()
  const hash = createHash('sha256')
  // Keep 1.3's 0.3 empty-only fingerprint. Never reinterpret one as consent
  // to remove a root, deregister a workspace, or operate on a new environment.
  hash.update(JSON.stringify([sessionId, id, root]))
  if (environmentId) hash.update(JSON.stringify(['environment', environmentId]))
  if (removeWorkspace) hash.update('remove-workspace')
  const entries = []
  const preview = { path: root, name: path.basename(root), files: 0, directories: 0, bytes: 0, git: false }
  if (removeWorkspace) preview.removeWorkspace = true
  async function visit(file, info, depth) {
    const directory = info.isDirectory()
    const key = identity(info, directory)
    hash.update(JSON.stringify([path.relative(root, file), key, String(info.ctimeNs), String(info.mtimeNs)]))
    if (depth > MAX_DEPTH || preview.files + preview.directories > MAX_ENTRIES) refuse('WORKSPACE_TOO_LARGE')
    if (directory) {
      await assertPlainPath(file)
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
  guard()
  return { preview, digest: hash.digest('hex'), guard, checkUsers, base, entries, registry, id }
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
  await plan.checkUsers()
  await checkRoot()
  checkConsent()
  for (const { file, directory, key } of entries) {
    await assertPlainPath(file)
    if (await fs.realpath(file) !== file) refuse('WORKSPACE_CHANGED')
    const now = await inspectNode(file, base.dev)
    if (now.isDirectory() !== directory || identity(now, directory) !== key) refuse('WORKSPACE_CHANGED')
    checkConsent()
    if (directory) await fs.rmdir(file)
    else await fs.unlink(file)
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
