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

function verifyMembership(ctx, sessionId, workspaceId, root) {
  const list = ctx.workspaceRegistry.list()
  const matches = list.filter(ws => ws.sessionIds.includes(sessionId))
  const ws = matches[0]
  if (matches.length !== 1 || !workspaceId || ws.id !== workspaceId || ws.path !== root) {
    refuse('WORKSPACE_UNVERIFIED')
  }
  if (ws.sessionIds.length !== 1 || list.some(other => other !== ws &&
      (contains(root, other.path) || contains(other.path, root)))) refuse('WORKSPACE_SHARED')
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

export async function planWorkspace(ctx, sessionId, facts) {
  const workspace = ctx.workspaceRegistry.list().find(ws => ws.sessionIds.includes(sessionId))
  const root = workspace?.path
  const cwd = facts.header?.cwd
  if (!root || !cwd || !path.isAbsolute(cwd) || !facts.directory || path.resolve(cwd) !== root) {
    refuse('WORKSPACE_UNVERIFIED')
  }
  protect(root, facts.directory)
  const guard = () => verifyMembership(ctx, sessionId, workspace.id, root)
  guard()
  await assertPlainPath(root)
  const base = await inspectNode(root)
  if (!base.isDirectory() || await fs.realpath(root) !== root) refuse('WORKSPACE_UNVERIFIED')
  // Detached sessions and subagents can still share this tree without a visible row.
  for (const { header, location } of await ctx.sessionPersistence.list()) {
    if (location?.path && contains(root, location.path)) refuse('WORKSPACE_PROTECTED')
    if (header.id !== sessionId && header.cwd && path.isAbsolute(header.cwd) && contains(root, header.cwd)) {
      refuse('WORKSPACE_SHARED')
    }
  }
  const hash = createHash('sha256')
  hash.update(JSON.stringify([sessionId, workspace.id, root]))
  const entries = []
  const preview = { path: root, name: path.basename(root), files: 0, directories: 0, bytes: 0, git: false }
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
  return { preview, digest: hash.digest('hex'), guard, base, entries }
}

// Post-order and non-recursive by design. A newly arrived file is never part
// of the approved list and a non-empty directory cannot be removed by rmdir.
export async function emptyWorkspace(plan, canContinue) {
  const { preview: { path: root }, guard, base, entries } = plan
  async function checkRoot() {
    await assertPlainPath(root)
    const now = await inspectNode(root, base.dev)
    if (!now.isDirectory() || now.ino !== base.ino) refuse('WORKSPACE_CHANGED')
  }
  await checkRoot()
  for (const { file, directory, key } of entries) {
    await assertPlainPath(file)
    if (await fs.realpath(file) !== file) refuse('WORKSPACE_CHANGED')
    const now = await inspectNode(file, base.dev)
    if (now.isDirectory() !== directory || identity(now, directory) !== key) refuse('WORKSPACE_CHANGED')
    if (!canContinue()) refuse('WORKSPACE_CHANGED')
    guard()
    if (directory) await fs.rmdir(file)
    else await fs.unlink(file)
  }
  await checkRoot()
  if ((await fs.readdir(root)).length) refuse('WORKSPACE_CHANGED')
}
