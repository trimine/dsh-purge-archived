import fs from 'node:fs/promises'
import path from 'node:path'

// Reject symlinks/junctions in every existing ancestor. A missing suffix is OK;
// access errors are not absence. Recheck immediately before destructive I/O.
export async function assertPlainPath(target) {
  if (!path.isAbsolute(target)) throw new Error('Storage path must be absolute')
  const absolute = path.resolve(target)
  const root = path.parse(absolute).root
  let current = root
  for (const component of absolute.slice(root.length).split(path.sep).filter(Boolean)) {
    current = path.join(current, component)
    try {
      const info = await fs.lstat(current)
      if (info.isSymbolicLink()) throw new Error(`Refusing linked storage path: ${current}`)
    } catch (error) {
      if (error.code === 'ENOENT') return
      throw error
    }
  }
}

// Reject symlinks/junctions along the components strictly inside an already
// verified root, avoiding redundant ancestor lstats on every file in a tree.
export async function assertPlainPathWithin(root, target) {
  const base = path.resolve(root)
  const absolute = path.resolve(target)
  const relative = path.relative(base, absolute)
  if (path.isAbsolute(relative) || relative === '..' || relative.startsWith(`..${path.sep}`)) {
    throw new Error(`Storage path escapes verified root: ${target}`)
  }
  let current = base
  for (const component of relative.split(path.sep).filter(Boolean)) {
    current = path.join(current, component)
    const info = await fs.lstat(current)
    if (info.isSymbolicLink()) throw new Error(`Refusing linked storage path: ${current}`)
  }
}
