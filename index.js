/**
 * Host half of the archived-Session purge bundle.
 *
 * Prefer a DSH deletion reservation for verified backend-only directories.
 * For rc.5 and directories with metadata, the JSONL backend owns a real
 * cross-process single-writer lock (`open(id, 'write')`). Holding that handle
 * means no Agent, no resume and no other DSH process can write the session.
 * While it is held we remove the stored generation files, then close the
 * handle and remove the now-empty directory. A later resume therefore finds no
 * log and fails with NotFound instead of resurrecting the session.
 *
 * Registry side effects (archive mark, workspace membership, projection-cache
 * checkpoint) are applied only after the log is gone, so an interrupted run
 * degrades into a "dangling" entry that a later run can finish.
 */
import fs from 'node:fs/promises'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { assertPlainPath } from './path-safety.js'
import { fingerprint, openPending } from './pending.js'
import { detachTargets, emptyWorkspace, listEmptyWorkspaces, planEmptyWorkspace, planWorkspace } from './workspace.js'
import { historyCleanup } from './history.js'

export const inject = [
  'webServer',
  'workspaceRegistry',
  'sessionQuery',
  'sessionProjections',
  'sessionProjectionCache',
  'sessionPersistence',
  'sessions',
  'agents',
  'schedule',
  'storage',
  'storageDomain',
]

const ROUTE_DELETE = '/dsh-purge-archived/delete'
const ROUTE_SCAN = '/dsh-purge-archived/scan'
const ROUTE_CANCEL = '/dsh-purge-archived/cancel'
const ROUTE_PREVIEW = '/dsh-purge-archived/workspace-preview'
const ROUTE_HISTORY = '/dsh-purge-archived/history'
const ROUTE_EMPTY_WORKSPACES = '/dsh-purge-archived/empty-workspaces'
const PREVIEW_LIFETIME = 5 * 60 * 1000
const SAFE_SESSION_ID = /^session-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const SAFE_ORPHAN_ID = /^(?:session-)?[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const MAX_BODY_BYTES = 64 * 1024
const MAX_BATCH = 500
const LOG_FILE = /^session(?:\.v[1-9]\d*)?\.jsonl(?:\.zstd)?$/
const LOCK_FILES = new Set(['session.lock'])
const DESKTOP_METADATA = new Set(['.DS_Store', '.localized', 'Icon\r', 'Thumbs.db', 'desktop.ini'])
const CACHE_DOMAIN = 'session_projcache'
const CACHE_TABLE = 'sessions'

function ownedDirectory(id, snapshot) {
  const file = snapshot?.location?.path
  if (snapshot?.header?.id !== id || snapshot?.location?.kind !== 'jsonl' ||
      typeof file !== 'string' || !path.isAbsolute(file) || path.resolve(file) !== file ||
      !LOG_FILE.test(path.basename(file)) || path.basename(path.dirname(file)) !== id) {
    throw new Error('Storage location is not a dedicated JSONL directory for this session')
  }
  return path.dirname(file)
}

function isDesktopMetadata(name, names) {
  if (DESKTOP_METADATA.has(name)) return true
  if (!name.startsWith('._')) return false
  // AppleDouble sidecars must have a recognized sibling in this same listing.
  const sibling = name.slice(2)
  return names.has(sibling) && (LOG_FILE.test(sibling) || LOCK_FILES.has(sibling) || DESKTOP_METADATA.has(sibling))
}

async function generationPlan(directory, snapshot, interrupted) {
  await assertPlainPath(directory)
  const current = snapshot.location.path
  const entries = await fs.readdir(directory, { withFileTypes: true })
  const names = new Set(entries.map(entry => entry.name))
  const files = []
  const identities = []
  const sidecars = new Map()
  let sizeBytes = 0
  let updatedAt = 0
  for (const entry of entries) {
    const lock = LOCK_FILES.has(entry.name)
    const file = path.join(directory, entry.name)
    const metadata = isDesktopMetadata(entry.name, names)
    const prior = interrupted?.get(file)
    const log = LOG_FILE.test(entry.name) && entry.name.endsWith('.zstd') === current.endsWith('.zstd')
    if (!entry.isFile() || (!lock && !metadata && !log && !prior)) {
      throw new Error(`Unrecognized session directory entry: ${entry.name}`)
    }
    const info = await fs.lstat(file, { bigint: true })
    if (!info.isFile() || info.nlink !== 1n) throw new Error(`Refusing linked file: ${entry.name}`)
    const physical = [info.dev, info.ino, info.size, info.mtimeNs, info.ctimeNs].join(':')
    // An interrupted purge may have removed the paired generation but not the
    // selected log. Only recognize the exact sidecar we previously observed.
    if (prior && !metadata) {
      if (prior !== physical) throw new Error(`Unrecognized session directory entry: ${entry.name}`)
      continue
    }
    // Preserve file-manager metadata outside the log totals, fingerprint and deletion plan.
    if (metadata) {
      if (entry.name.startsWith('._') && LOG_FILE.test(entry.name.slice(2))) {
        sidecars.set(path.join(directory, entry.name.slice(2)), { file, physical })
      }
      continue
    }
    files.push({ path: file, bytes: Number(info.size), lock })
    if (lock) continue
    sizeBytes += Number(info.size)
    updatedAt = Math.max(updatedAt, Number(info.mtimeMs))
    identities.push(`${entry.name}:${physical}`)
  }
  if (!files.some(file => file.path === current)) throw new Error('The selected log is missing')
  // Keep the backend's selected generation until last so an interrupted purge remains discoverable.
  const paths = files.filter(file => !file.lock && file.path !== current).map(file => file.path)
  return { files, sidecars, sizeBytes, updatedAt, onlyBackendFiles: files.length === entries.length,
    paths: [...paths, current], identity: fingerprint(snapshot, identities) }
}

export async function apply(ctx) {
  let pending
  let queue = Promise.resolve()
  let stopping = false
  const deferredFailures = new Map()
  const previews = new Map()
  const emptyPreviews = new Map()
  const interrupted = new Map()
  const selfDeleted = new Map()
  let current
  try {
    pending = await openPending(ctx)
  } catch (error) {
    ctx.logger.warn(`purge-archived: restart deletion unavailable: ${String(error)}`)
  }
  const history = historyCleanup(ctx, {
    validId: SAFE_SESSION_ID, validOrphanId: SAFE_ORPHAN_ID,
    activity, localState, archiveIds, pending, cacheTable, canDelete, inspect, deleteOrphanLog,
  })
  ctx.effect(() => async () => {
    stopping = true
    history.stop()
    previews.clear()
    emptyPreviews.clear()
    await queue
    await pending?.close()
  }, 'purge-archived: drain operations and close storage')

  // This event runs inside the registry mutation. Never wait for the purge
  // queue here, since a purge itself ends with unarchiveSession().
  ctx.on('workspace/session-unarchiving', async ({ sessionId }) => {
    if (current?.id === sessionId && !current.finalizing) {
      if (current.deleting) throw new Error('Archive deletion in progress')
      current.cancelled = true
    }
    deferredFailures.delete(sessionId)
    previews.delete(sessionId)
    interrupted.delete(sessionId)
    await pending?.cancel(sessionId)
  })

  // In 0.4.0-rc.1+, workspaceRegistry.deleteSession() removes archived ids
  // without firing workspace/session-unarchiving; clear stale plugin state.
  ctx.on('workspace/session-deleted', async (request) => {
    const ids = Array.isArray(request?.sessionIds) ? request.sessionIds : []
    for (const sessionId of ids) {
      if (typeof sessionId !== 'string' || selfDeleted.has(sessionId)) continue
      if (current?.id === sessionId && !current.finalizing) {
        if (!current.deleting) current.cancelled = true
        continue
      }
      deferredFailures.delete(sessionId)
      previews.delete(sessionId)
      interrupted.delete(sessionId)
      await pending?.cancel(sessionId)
    }
  })

  // DSH 0.4.1-alpha.2's Session Controller forwards the Workspace event.
  // Observe the actual delivery: older or partial hosts may not forward it.
  ctx.on('api-session/removed', sessionId => {
    const notice = selfDeleted.get(sessionId)
    if (notice) notice.forwarded = true
  })

  async function notifyDeleted(sessionId, warnings) {
    if (typeof ctx.parallel === 'function') {
      const notice = { forwarded: false }
      selfDeleted.set(sessionId, notice)
      try {
        await ctx.parallel('workspace/session-deleted', { sessionIds: [sessionId] })
      } catch (error) {
        const note = `deletion notice: ${String(error)}`
        warnings?.push(note)
        ctx.logger.warn(`purge-archived: ${note}`)
      } finally {
        selfDeleted.delete(sessionId)
      }
      if (notice.forwarded) return
    }
    try {
      ctx.emit('api-session/removed', sessionId)
    } catch (error) {
      // The deletion committed. Do not offer a destructive retry for a UI notification.
      const note = `removal notice: ${String(error)}`
      warnings?.push(note)
      ctx.logger.warn(`purge-archived: ${note}`)
    }
  }

  function archiveIds() {
    const ids = ctx.workspaceRegistry.archivedSessionIds
    if (!Array.isArray(ids)) throw new Error('ARCHIVE_STATE_UNAVAILABLE')
    return ids
  }

  function archived(id) {
    return !stopping && !(current?.id === id && current.cancelled) && archiveIds().includes(id)
  }

  // The Web controller can keep an idle Agent and its writer for the lifetime
  // of the Host. Only its creator owns the AgentHandle that can release it.
  function localState(id) {
    const agent = ctx.agents.get(id)
    const resident = agent !== undefined || ctx.sessions.get(id) !== undefined
    return { resident, running: agent?.status === 'running', unknown: agent !== undefined &&
      agent.status !== 'idle' && agent.status !== 'running' }
  }

  async function activity(id) {
    const work = await ctx.waterfall('workspace/session-activity', { sessionId: id }, () => Promise.resolve([]))
    if (!Array.isArray(work)) throw new Error('ACTIVITY_UNAVAILABLE')
    const { resident, running, unknown } = localState(id)
    const kinds = work.map(item => item.kind)
    if (running && !kinds.includes('turn')) kinds.push('turn')
    return { resident, live: kinds.length > 0, activity: kinds, unknown }
  }

  function cacheTable() {
    try {
      return ctx.storageDomain?.get(CACHE_DOMAIN)?.table(CACHE_TABLE)
    } catch {
      return undefined
    }
  }

  function canDelete(table) {
    const backend = ctx.sessionPersistence
    return Boolean(table) && typeof backend.hasStoredJsonl === 'function' &&
      (backend.capabilities === undefined || backend.capabilities().delete === true)
  }

  /** Only scans and explicit restart requests may accept a not-yet-written Session. */
  async function inspect(sessionId, prefetched, allowUnmaterialized = false) {
    const snapshot = prefetched !== undefined ? prefetched : await ctx.sessionPersistence.stat(sessionId)
    if (snapshot === undefined) {
      // JSONL can omit an unreadable header from stat(). This is not a missing log.
      if (typeof ctx.sessionPersistence.hasStoredJsonl !== 'function') throw new Error('UNSUPPORTED_SAFE_DELETE')
      if (await ctx.sessionPersistence.hasStoredJsonl(sessionId) !== false) throw new Error('UNREADABLE_LOG')
      return { logFound: false, sizeBytes: 0, updatedAt: 0, directory: undefined, files: [] }
    }
    // JSONL exposes a header before the first append/flush. Do not flush on
    // scan, invent a path, or mistake an unreadable physical log for this case.
    if (allowUnmaterialized && snapshot.location === undefined && snapshot.formatStatus === undefined &&
        snapshot.sizeBytes === undefined && snapshot.header?.id === sessionId && Number.isSafeInteger(snapshot.header.createdAt)) {
      const session = ctx.sessions.get(sessionId)
      if (session?.id === sessionId && session.header?.id === sessionId && session.header.createdAt === snapshot.header.createdAt) {
        if (await ctx.sessionPersistence.hasStoredJsonl(sessionId) === false) {
          return { unmaterialized: true, session, header: snapshot.header, sizeBytes: 0, updatedAt: 0, files: [] }
        }
        // The writer can publish the file between list()/stat() and the probe.
        const fresh = await ctx.sessionPersistence.stat(sessionId)
        if (fresh?.location && fresh.header?.createdAt === snapshot.header.createdAt) return inspect(sessionId, fresh)
      }
    }
    const directory = ownedDirectory(sessionId, snapshot)
    const plan = await generationPlan(directory, snapshot, interrupted.get(sessionId))
    return { logFound: true, ...plan, directory, header: snapshot.header, formatStatus: snapshot.formatStatus }
  }

  async function deleteOrphanLog(sessionId, expectedIdentity, canDeleteOrphan) {
    if (stopping || !SAFE_ORPHAN_ID.test(sessionId)) return 'skipped'
    const table = cacheTable()
    if (!canDelete(table) || pending?.has(sessionId) || archiveIds().includes(sessionId)) return 'skipped'
    if (ctx.workspaceRegistry.list().some(ws => ws.sessionIds.includes(sessionId))) return 'skipped'
    if (Array.isArray(ctx.workspaceRegistry.pinnedSessionIds) && ctx.workspaceRegistry.pinnedSessionIds.includes(sessionId)) return 'skipped'
    let state
    try { state = await activity(sessionId) } catch { return 'skipped' }
    if (state.live || state.unknown || state.resident) return 'skipped'
    let facts
    try { facts = await inspect(sessionId) } catch { return 'skipped' }
    if (!facts.logFound || facts.identity !== expectedIdentity) return 'skipped'
    const native = facts.onlyBackendFiles && typeof ctx.sessionPersistence.reserveDeletion === 'function' &&
      ctx.sessionPersistence.capabilities?.().delete === true
    let handle
    try {
      handle = native ? await ctx.sessionPersistence.reserveDeletion(sessionId)
        : await ctx.sessionPersistence.open(sessionId, 'write')
    } catch {
      return 'skipped'
    }
    let deleting = false
    try {
      if (native) {
        if (typeof handle?.release !== 'function' || typeof handle.delete !== 'function') return 'skipped'
      } else if (handle?.id !== sessionId || handle.access !== 'write' || typeof handle.close !== 'function' ||
          handle.header?.id !== sessionId || handle.header.createdAt !== facts.header.createdAt) return 'skipped'
      const locked = await inspect(sessionId)
      if (!locked.logFound || locked.directory !== facts.directory ||
          locked.header.createdAt !== facts.header.createdAt || locked.identity !== expectedIdentity) {
        return 'skipped'
      }
      const check = await activity(sessionId)
      if (check.live || check.unknown || check.resident || stopping ||
          pending?.has(sessionId) || archiveIds().includes(sessionId)) return 'skipped'
      if (typeof canDeleteOrphan === 'function' && !await canDeleteOrphan()) return 'skipped'
      if (native) {
        const final = await inspect(sessionId)
        if (!locked.onlyBackendFiles || !final.onlyBackendFiles || final.identity !== expectedIdentity ||
            final.directory !== locked.directory || stopping || localState(sessionId).resident) return 'skipped'
        deleting = true
        await handle.delete()
      } else {
        for (const file of locked.paths) {
          await assertPlainPath(file)
          if (stopping || localState(sessionId).resident || archiveIds().includes(sessionId)) {
            return deleting ? 'failed' : 'skipped'
          }
          deleting = true
          await fs.unlink(file)
          const paired = locked.sidecars.get(file)
          if (paired) {
            if (!interrupted.has(sessionId)) interrupted.set(sessionId, new Map())
            interrupted.get(sessionId).set(paired.file, paired.physical)
          }
        }
      }
    } catch {
      return deleting ? 'failed' : 'skipped'
    } finally {
      try {
        if (native) await handle?.release()
        else await handle?.close()
      } catch {}
    }
    try {
      if ((await inspect(sessionId)).logFound) return 'failed'
    } catch {
      return 'failed'
    }
    interrupted.delete(sessionId)
    if (!native && facts.directory !== undefined) {
      try {
        await assertPlainPath(facts.directory)
        await fs.rmdir(facts.directory)
      } catch {}
    }
    try {
      await table.delete(sessionId)
      if (table.get(sessionId) !== undefined) return 'failed'
    } catch {
      return 'failed'
    }
    await notifyDeleted(sessionId)
    return 'cleaned'
  }

  function projectedTitle(id, header) {
    try {
      const session = ctx.sessions.get(id)
      const block = session ? ctx.sessionProjections.getProjections(session, ['title'])
        : ctx.sessionProjections.getProjectionsFromCache(header, ['title'], { acceptLowerFormatVersion: true })
      if (!block?.error) return block?.values.title
    } catch {
      // Fallback for missing or unregistered projections is batched below.
    }
  }

  /** Only the durable archive set grants authority, even for missing logs. */
  async function scanEntries() {
    const archiveSet = new Set(archiveIds())
    for (const id of [...deferredFailures.keys()]) {
      if (!archiveSet.has(id)) deferredFailures.delete(id)
    }
    const memberships = new Map()
    const memberCounts = new Map()
    for (const workspace of ctx.workspaceRegistry.list()) {
      const members = workspace.sessionIds
      for (const id of members) {
        if (!archiveSet.has(id)) continue
        memberCounts.set(id, members.length)
        if (!memberships.has(id)) memberships.set(id, [])
        memberships.get(id).push(workspace.title)
      }
    }

    let listed
    if (typeof ctx.sessionPersistence.list === 'function') {
      try {
        listed = new Map((await ctx.sessionPersistence.list()).map(item => [item.header.id, item]))
      } catch {
        // Fall back to per-entry stat().
      }
    }
    const table = cacheTable()
    const entries = []
    const missingTitles = []
    for (const sessionId of archiveSet) {
      if (typeof sessionId !== 'string' || !SAFE_SESSION_ID.test(sessionId)) continue
      const workspaceTitles = memberships.get(sessionId) ?? []
      const entry = {
        sessionId, archived: true, inWorkspaces: workspaceTitles.length, workspaceTitles,
        workspaceMemberCount: workspaceTitles.length === 1 ? memberCounts.get(sessionId) : undefined,
        pendingRemoval: pending?.removesWorkspace(sessionId) ?? false,
        sizeBytes: 0, updatedAt: 0, pending: pending?.has(sessionId) ?? false,
        deferredFailure: deferredFailures.get(sessionId), pendingWorkspace: pending?.includesWorkspace(sessionId) ?? false,
      }
      try {
        const state = await activity(sessionId)
        Object.assign(entry, state)
        if (state.unknown) throw new Error('ACTIVITY_UNAVAILABLE')
        const facts = await inspect(sessionId, listed?.get(sessionId), state.resident && !state.live && canDelete(table))
        entry.logFound = facts.logFound
        entry.cacheFound = table && table.get(sessionId) !== undefined
        entry.directories = facts.directory ? [facts.directory] : []
        entry.files = facts.files
        entry.sizeBytes = facts.sizeBytes
        entry.updatedAt = facts.updatedAt
        if (facts.logFound || facts.unmaterialized) {
          if (facts.unmaterialized) entry.unmaterialized = true
          const { version, createdAt, cwd } = facts.header
          entry.header = { formatVersion: version, createdAt, cwd, formatStatus: facts.formatStatus }
          entry.formatStatus = facts.formatStatus
          entry.title = projectedTitle(sessionId, facts.header)
          if (entry.title === undefined && facts.logFound) missingTitles.push(entry)
        } else if (state.resident) {
          throw new Error('SESSION_LOCATION_UNAVAILABLE')
        }
      } catch (error) {
        entry.problem = error.message || String(error)
      }
      entries.push(entry)
    }
    if (missingTitles.length) {
      try {
        const results = await ctx.sessionQuery.readTitleSnapshots(missingTitles.map(row => row.sessionId))
        for (const [i, row] of missingTitles.entries()) {
          const result = results[i]
          if (result?.status === 'fulfilled' && result.value.session.id === row.sessionId) {
            row.title = result.value.title?.title
          }
        }
      } catch { /* Titles are optional. */ }
    }
    entries.sort((left, right) => right.updatedAt - left.updatedAt || left.sessionId.localeCompare(right.sessionId))
    return {
      deletionAvailable: canDelete(table),
      deferAvailable: pending !== undefined,
      archiveVerified: true,
      archivedCount: entries.length,
      entries,
      danglingCount: entries.filter(entry => entry.logFound === false && !entry.live && !entry.problem && !entry.pending).length,
      totalBytes: entries.reduce((sum, entry) => sum + entry.sizeBytes, 0),
    }
  }

  // Called serially, including startup replay. No Host Agent is stopped here.
  async function attempt(sessionId, options = {}) {
    if (typeof sessionId !== 'string' || !SAFE_SESSION_ID.test(sessionId)) {
      return { ok: false, sessionId, code: 'INVALID_SESSION_ID' }
    }
    current = { id: sessionId }
    try {
      return await purgeOne(sessionId, options)
    } catch (error) {
      return { ok: false, sessionId, code: 'CLEANUP_FAILED', message: String(error) }
    } finally {
      current = undefined
    }
  }

  async function purgeOne(sessionId, { defer, expected, onlyMissing, workspaceDigest, removeWorkspace = false }) {
    const removed = []
    const fail = (code, message, detail) => ({ ok: false, sessionId, code, message, ...(detail ? { detail } : {}), removed })
    if (!archived(sessionId)) return fail('NOT_ARCHIVED')
    if (pending?.has(sessionId)) return fail('ALREADY_PENDING')
    const table = cacheTable()
    if (!canDelete(table)) return fail('UNSUPPORTED_SAFE_DELETE')
    if (removeWorkspace && !workspaceDigest) return fail('WORKSPACE_CONFIRMATION_REQUIRED')
    let state
    try {
      state = await activity(sessionId)
    } catch (error) {
      return fail('ACTIVITY_UNAVAILABLE', String(error))
    }
    if (state.live) return fail('SESSION_ACTIVE')
    if (state.unknown) return fail('ACTIVITY_UNAVAILABLE')
    if (!defer && state.resident) return fail('SESSION_RESIDENT')

    const facts = await inspect(sessionId, undefined, defer && state.resident && !expected)
    if (onlyMissing && facts.logFound) return fail('SESSION_CHANGED')
    if (expected && facts.identity !== expected) return fail('SESSION_CHANGED')
    if (workspaceDigest && (!expected || !facts.logFound)) return fail('WORKSPACE_CHANGED')
    if (!archived(sessionId)) return fail('NOT_ARCHIVED')
    if (state.resident && facts.logFound === false) return fail('SESSION_RESIDENT')
    try { detachTargets(ctx, sessionId) } catch (error) { return fail(error.workspaceCode ?? 'WORKSPACE_UNVERIFIED') }
    if (defer) {
      if (!state.resident) return fail('SESSION_CHANGED')
      if (!pending) return fail('DEFER_UNAVAILABLE')
      // Flush only the selected idle Session, so the physical identity we save
      // includes any final buffered events. A later change invalidates consent.
      const session = ctx.sessions.get(sessionId)
      if (facts.unmaterialized && session !== facts.session) return fail('SESSION_CHANGED')
      if (session && await ctx.sessions.flush(session) === false) return fail('SESSION_CHANGED')
      const confirmed = await inspect(sessionId)
      if (!confirmed.logFound || (!facts.unmaterialized && confirmed.directory !== facts.directory) ||
          confirmed.header.createdAt !== facts.header.createdAt ||
          (expected && confirmed.identity !== expected)) return fail('SESSION_CHANGED')
      if (workspaceDigest) {
        try {
          const plan = await planWorkspace(ctx, sessionId, confirmed, removeWorkspace)
          if (plan.digest !== workspaceDigest) return fail('WORKSPACE_CHANGED')
        } catch (error) { return fail(error.workspaceCode ?? 'WORKSPACE_CHANGED', undefined, error.workspaceDetail) }
      }
      const check = await activity(sessionId)
      if (check.live || check.unknown) return fail('SESSION_ACTIVE')
      if (!check.resident || (facts.unmaterialized && ctx.sessions.get(sessionId) !== session)) return fail('SESSION_CHANGED')
      if (!archived(sessionId)) return fail('NOT_ARCHIVED')
      await pending.add(sessionId, confirmed.identity, workspaceDigest, removeWorkspace)
      if (!archived(sessionId)) {
        await pending.cancel(sessionId)
        return fail('NOT_ARCHIVED')
      }
      deferredFailures.delete(sessionId)
      return { ok: true, sessionId, reason: 'deferred', pendingWorkspace: Boolean(workspaceDigest), pendingRemoval: removeWorkspace, removed }
    }

    const warnings = []
    let handle, native = false
    if (facts.logFound) {
      // The 0.4 backend can retire its own directory, including its lock and
      // in-memory memo. Never pass it a directory with third-party metadata.
      native = facts.onlyBackendFiles && typeof ctx.sessionPersistence.reserveDeletion === 'function' &&
        ctx.sessionPersistence.capabilities?.().delete === true
      try {
        handle = native ? await ctx.sessionPersistence.reserveDeletion(sessionId)
          : await ctx.sessionPersistence.open(sessionId, 'write')
      } catch (error) {
        if (error?.name === 'SessionAlreadyOwnedError') {
          return fail(localState(sessionId).resident ? 'SESSION_RESIDENT' : 'SESSION_IN_USE')
        }
        if (error?.name === 'SessionPersistenceNotFoundError') return fail('SESSION_CHANGED')
        return fail('LOCK_UNAVAILABLE', String(error))
      }

      try {
        if (native) {
          if (typeof handle?.release !== 'function' || typeof handle.delete !== 'function') return fail('LOCK_UNAVAILABLE')
        } else if (handle?.id !== sessionId || handle.access !== 'write' || typeof handle.close !== 'function' ||
            handle.header?.id !== sessionId || handle.header.createdAt !== facts.header.createdAt) return fail('LOCK_UNAVAILABLE')
        const locked = await inspect(sessionId)
        // A historical write-open can publish the successor. Deferred requests
        // always require an exact match, including all generations on disk.
        if (locked.directory !== facts.directory || locked.header.createdAt !== facts.header.createdAt ||
            (locked.identity !== facts.identity && (expected || facts.formatStatus !== 'migration-required'))) {
          return fail('SESSION_CHANGED')
        }
        let workspacePlan
        if (workspaceDigest) {
          try {
            workspacePlan = await planWorkspace(ctx, sessionId, locked, removeWorkspace)
            if (workspacePlan.digest !== workspaceDigest) return fail('WORKSPACE_CHANGED')
          } catch (error) { return fail(error.workspaceCode ?? 'WORKSPACE_CHANGED', undefined, error.workspaceDetail) }
        }
        const check = await activity(sessionId)
        if (check.live) return fail('SESSION_ACTIVE')
        if (check.unknown) return fail('ACTIVITY_UNAVAILABLE')
        if (check.resident) return fail('SESSION_RESIDENT')
        if (native) {
          const final = await inspect(sessionId)
          if (!locked.onlyBackendFiles || !final.onlyBackendFiles || final.identity !== locked.identity ||
              final.directory !== locked.directory || !archived(sessionId) || localState(sessionId).resident) return fail('SESSION_CHANGED')
          if (workspacePlan) {
            try { workspacePlan.guard() } catch (error) { return fail(error.workspaceCode ?? 'WORKSPACE_CHANGED', undefined, error.workspaceDetail) }
          }
          current.deleting = true
          await handle.delete()
          removed.push(...locked.paths)
        }
        const individualLogs = native ? [] : locked.paths
        for (const file of individualLogs) {
          await assertPlainPath(file)
          if (!archived(sessionId)) return fail('NOT_ARCHIVED')
          if (localState(sessionId).resident) return fail('SESSION_CHANGED')
          if (workspacePlan) {
            try { workspacePlan.guard() } catch (error) { return fail(error.workspaceCode ?? 'WORKSPACE_CHANGED', undefined, error.workspaceDetail) }
          }
          current.deleting = true
          await fs.unlink(file)
          removed.push(file)
          const paired = locked.sidecars.get(file)
          if (paired) {
            if (!interrupted.has(sessionId)) interrupted.set(sessionId, new Map())
            interrupted.get(sessionId).set(paired.file, paired.physical)
          }
        }
      } catch (error) {
        return fail('LOG_DELETE_FAILED', String(error))
      } finally {
        try {
          if (native) await handle?.release()
          else await handle?.close()
        } catch (error) {
          warnings.push(`lock release: ${String(error)}`)
        }
      }
    }

    // Re-verify: the log must really be gone before registry state is touched.
    try {
      if ((await inspect(sessionId)).logFound) return fail('LOG_STILL_PRESENT')
    } catch (error) {
      return fail('VERIFY_FAILED', String(error))
    }
    interrupted.delete(sessionId)

    if (warnings.length) return { ok: false, sessionId, code: 'CLEANUP_INCOMPLETE', warnings, removed }
    const finalState = await activity(sessionId)
    if (finalState.live || finalState.resident) return fail('SESSION_CHANGED')
    if (!archived(sessionId)) return fail('NOT_ARCHIVED')
    current.deleting = true
    let workspaceCleared
    if (workspaceDigest) {
      // Nothing in the working tree is touched until log removal is verified.
      // Keep the archive mark on partial failure so the user can inspect it.
      try {
        const plan = await planWorkspace(ctx, sessionId, facts, removeWorkspace)
        if (plan.digest !== workspaceDigest) return fail('WORKSPACE_INCOMPLETE')
        const recheck = await activity(sessionId)
        if (recheck.live || recheck.resident || recheck.unknown || !archived(sessionId)) return fail('WORKSPACE_INCOMPLETE')
        plan.skipInitialCheckUsers = true
        await emptyWorkspace(plan, () => archived(sessionId) && !localState(sessionId).resident)
        workspaceCleared = plan.preview
      } catch (error) {
        return fail(error.workspaceCode === 'WORKSPACE_REGISTRY_INCOMPLETE' ? error.workspaceCode : 'WORKSPACE_INCOMPLETE', String(error))
      }
    }
    if (!native && facts.directory !== undefined) {
      try {
        await assertPlainPath(facts.directory)
        await fs.rmdir(facts.directory) // Empty only. Never unlink a backend lock file.
        removed.push(facts.directory)
      } catch (error) {
        if (!['ENOENT', 'ENOTEMPTY', 'EEXIST'].includes(error.code)) {
          return {
            ok: false, sessionId, code: 'CLEANUP_INCOMPLETE', warnings: [error.message], removed,
            ...(workspaceCleared ? { workspaceCleared, workspaceRemoved: workspaceCleared.removeWorkspace === true } : {}),
          }
        }
      }
    }

    try {
      await table.delete(sessionId)
      if (table.get(sessionId) !== undefined) warnings.push('projection cache: record still present')
    } catch (error) {
      warnings.push(`projection cache: ${String(error)}`)
    }

    try {
      for (const workspace of detachTargets(ctx, sessionId)) await workspace.detachSession(sessionId)
    } catch (error) {
      warnings.push(`workspace: ${error instanceof Error ? error.message : String(error)}`)
    }

    if (warnings.length) {
      return {
        ok: false, sessionId, code: 'CLEANUP_INCOMPLETE', warnings, removed,
        ...(workspaceCleared ? { workspaceCleared, workspaceRemoved: workspaceCleared.removeWorkspace === true } : {}),
      }
    }
    try {
      current.finalizing = true
      await ctx.workspaceRegistry.unarchiveSession(sessionId)
      if (archiveIds().includes(sessionId)) throw new Error('Archive mark still present')
    } catch (error) {
      return {
        ok: false, sessionId, code: 'CLEANUP_INCOMPLETE', warnings: [`archive set: ${error.message}`], removed,
        ...(workspaceCleared ? { workspaceCleared, workspaceRemoved: workspaceCleared.removeWorkspace === true } : {}),
      }
    }

    await notifyDeleted(sessionId, warnings)

    deferredFailures.delete(sessionId)
    return {
      ok: true,
      sessionId,
      reason: facts.logFound ? 'archived' : 'dangling',
      workspaceCleared,
      workspaceRemoved: workspaceCleared?.removeWorkspace === true,
      removed,
      warnings,
    }
  }

  function isSameOrigin(request) {
    const fetchSite = request.headers['sec-fetch-site']
    if (typeof fetchSite === 'string' && !['same-origin', 'none'].includes(fetchSite.toLowerCase())) {
      return false
    }
    const origin = request.headers.origin
    if (origin === undefined) return true
    if (typeof request.headers.host !== 'string' || !request.headers.host) return false
    try {
      const parsed = new URL(origin)
      return parsed.host === new URL(`${parsed.protocol}//${request.headers.host}`).host
    } catch {
      return false
    }
  }

  async function readJsonBody(request) {
    const chunks = []
    let bytes = 0
    for await (const chunk of request) {
      bytes += chunk.length
      if (bytes > MAX_BODY_BYTES) throw new Error('request body too large')
      chunks.push(chunk)
    }
    const text = Buffer.concat(chunks).toString('utf8')
    return text.length === 0 ? {} : JSON.parse(text)
  }

  function admit(request, response, peer) {
    const send = (status, body) => {
      if (response.destroyed || response.writableEnded) return
      response.writeHead(status, {
        'content-type': 'application/json; charset=utf-8',
        'cache-control': 'no-store',
      })
      response.end(JSON.stringify(body))
    }
    if (request.method !== 'POST') {
      send(405, { ok: false, code: 'METHOD_NOT_ALLOWED' })
      return undefined
    }
    if (peer?.principal?.kind !== 'owner' || peer.signal?.aborted) {
      send(peer ? 403 : 401, { ok: false, code: 'AUTH_REQUIRED' })
      return undefined
    }
    if (!isSameOrigin(request)) {
      send(403, { ok: false, code: 'CROSS_ORIGIN_REFUSED' })
      return undefined
    }
    const contentType = String(request.headers['content-type'] ?? '')
    if (contentType.split(';', 1)[0].trim().toLowerCase() !== 'application/json') {
      send(415, { ok: false, code: 'JSON_BODY_REQUIRED' })
      return undefined
    }
    return send
  }

  function enqueue(task) {
    const operation = queue.then(task)
    queue = operation.catch(() => {})
    return operation
  }

  const scanHandler = async (request, response, peer) => {
    const send = admit(request, response, peer)
    if (send === undefined) return
    try {
      await readJsonBody(request)
    } catch (error) {
      send(400, { ok: false, code: 'INVALID_BODY', message: error instanceof Error ? error.message : String(error) })
      return
    }
    await enqueue(async () => {
      if (stopping) return send(503, { ok: false, code: 'SERVICE_UNAVAILABLE' })
      if (peer.signal?.aborted || response.destroyed) return
      try {
        send(200, { ok: true, ...(await scanEntries()) })
      } catch (error) {
        send(500, { ok: false, code: 'SCAN_FAILED', message: error instanceof Error ? error.message : String(error) })
      }
    })
  }

  const historyHandler = async (request, response, peer) => {
    const send = admit(request, response, peer)
    if (!send) return
    let body
    try { body = await readJsonBody(request) } catch { return send(400, { ok: false, code: 'INVALID_BODY' }) }
    await enqueue(async () => {
      if (stopping) return send(503, { ok: false, code: 'SERVICE_UNAVAILABLE' })
      if (peer.signal?.aborted || response.destroyed) return
      try {
        const result = await history.run(body, peer.signal)
        send(result.ok ? 200 : result.code === 'INVALID_BODY' ? 400 : 409, result)
      } catch { send(409, { ok: false, code: 'HISTORY_UNAVAILABLE' }) }
    })
  }

  const previewHandler = async (request, response, peer) => {
    const send = admit(request, response, peer)
    if (!send) return
    let body
    try { body = await readJsonBody(request) } catch { return send(400, { ok: false, code: 'INVALID_BODY' }) }
    const id = body?.sessionId
    if (typeof id !== 'string' || !SAFE_SESSION_ID.test(id) || typeof body.restart !== 'boolean' ||
        Object.keys(body).some(key => !['sessionId', 'restart', 'removeWorkspace'].includes(key)) ||
        (body.removeWorkspace !== undefined && typeof body.removeWorkspace !== 'boolean')) {
      return send(400, { ok: false, code: 'INVALID_BODY' })
    }
    const run = async () => {
      if (stopping) return send(503, { ok: false, code: 'SERVICE_UNAVAILABLE' })
      if (peer.signal?.aborted || response.destroyed) return
      const refuse = (code, detail) => send(409, { ok: false, code, ...(detail ? { detail } : {}) })
      previews.delete(id)
      try {
        if (!archived(id) || pending?.has(id)) return refuse('SESSION_CHANGED')
        if (!canDelete(cacheTable())) return refuse('UNSUPPORTED_SAFE_DELETE')
        const state = await activity(id)
        if (state.live || state.unknown || state.resident !== body.restart) return refuse('SESSION_CHANGED')
        if (body.restart && !pending) return refuse('DEFER_UNAVAILABLE')
        const session = ctx.sessions.get(id)
        if (session) await ctx.sessions.flush(session)
        const facts = await inspect(id)
        const removeWorkspace = body.removeWorkspace === true
        const { preview, digest } = await planWorkspace(ctx, id, facts, removeWorkspace)
        if (!archived(id) || peer.signal?.aborted || response.destroyed) return refuse('SESSION_CHANGED')
        const now = Date.now()
        for (const [key, record] of previews) if (record.expires <= now) previews.delete(key)
        const token = randomUUID()
        previews.set(id, { token, expires: now + PREVIEW_LIFETIME, name: preview.name,
          restart: body.restart, expected: facts.identity, workspaceDigest: digest, removeWorkspace })
        send(200, { ok: true, preview, token })
      } catch (error) { refuse(error.workspaceCode ?? 'WORKSPACE_UNVERIFIED', error.workspaceDetail) }
    }
    await enqueue(run)
  }

  const emptyWorkspacesHandler = async (request, response, peer) => {
    const send = admit(request, response, peer)
    if (!send) return
    let body
    try { body = await readJsonBody(request) } catch { return send(400, { ok: false, code: 'INVALID_BODY' }) }
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return send(400, { ok: false, code: 'INVALID_BODY' })
    }
    const action = body.action
    if (action === 'list') {
      if (Object.keys(body).length !== 1) return send(400, { ok: false, code: 'INVALID_BODY' })
    } else if (action === 'preview') {
      if (typeof body.workspaceId !== 'string' || !body.workspaceId || body.workspaceId.length > 200 ||
          Object.keys(body).some(key => !['action', 'workspaceId', 'removeWorkspace'].includes(key)) ||
          (body.removeWorkspace !== undefined && typeof body.removeWorkspace !== 'boolean')) {
        return send(400, { ok: false, code: 'INVALID_BODY' })
      }
    } else if (action === 'clean') {
      if (typeof body.workspaceId !== 'string' || !body.workspaceId || body.workspaceId.length > 200 ||
          typeof body.token !== 'string' || typeof body.name !== 'string' ||
          Object.keys(body).some(key => !['action', 'workspaceId', 'token', 'name', 'removeWorkspace'].includes(key)) ||
          (body.removeWorkspace !== undefined && typeof body.removeWorkspace !== 'boolean')) {
        return send(400, { ok: false, code: 'INVALID_BODY' })
      }
    } else {
      return send(400, { ok: false, code: 'INVALID_BODY' })
    }
    await enqueue(async () => {
      if (stopping) return send(503, { ok: false, code: 'SERVICE_UNAVAILABLE' })
      if (peer.signal?.aborted || response.destroyed) return
      const refuse = (code, message, detail) => send(409, {
        ok: false, code, ...(message ? { message } : {}), ...(detail ? { detail } : {}),
      })
      if (!canDelete(cacheTable())) return refuse('UNSUPPORTED_SAFE_DELETE')
      if (action === 'list') {
        try {
          const workspaces = await listEmptyWorkspaces(ctx)
          if (peer.signal?.aborted || response.destroyed) return
          send(200, { ok: true, workspaces })
        } catch (error) {
          refuse(error?.workspaceCode ?? 'WORKSPACE_UNVERIFIED', error instanceof Error ? error.message : String(error), error?.workspaceDetail)
        }
        return
      }
      const workspaceId = body.workspaceId
      const removeWorkspace = body.removeWorkspace === true
      if (action === 'preview') {
        emptyPreviews.delete(workspaceId)
        try {
          const { preview, digest } = await planEmptyWorkspace(ctx, workspaceId, removeWorkspace)
          if (stopping || peer.signal?.aborted || response.destroyed) return refuse('WORKSPACE_CHANGED')
          const now = Date.now()
          for (const [key, record] of emptyPreviews) if (record.expires <= now) emptyPreviews.delete(key)
          const token = randomUUID()
          emptyPreviews.set(workspaceId, {
            token, expires: now + PREVIEW_LIFETIME, name: preview.name, digest, removeWorkspace,
          })
          send(200, { ok: true, preview, token })
        } catch (error) {
          refuse(error?.workspaceCode ?? 'WORKSPACE_UNVERIFIED', undefined, error?.workspaceDetail)
        }
        return
      }
      const consent = emptyPreviews.get(workspaceId)
      emptyPreviews.delete(workspaceId)
      if (!consent || consent.expires <= Date.now() || consent.token !== body.token ||
          consent.name !== body.name || consent.removeWorkspace !== removeWorkspace) {
        return refuse('WORKSPACE_CONFIRMATION_REQUIRED')
      }
      let plan
      try {
        plan = await planEmptyWorkspace(ctx, workspaceId, removeWorkspace)
      } catch (error) {
        return refuse(error?.workspaceCode ?? 'WORKSPACE_CHANGED', undefined, error?.workspaceDetail)
      }
      if (plan.digest !== consent.digest) return refuse('WORKSPACE_CHANGED')
      try {
        plan.skipInitialCheckUsers = true
        await emptyWorkspace(plan, () => !stopping)
        send(200, { ok: true, workspaceCleared: plan.preview, workspaceRemoved: removeWorkspace })
      } catch (error) {
        refuse(
          error?.workspaceCode === 'WORKSPACE_REGISTRY_INCOMPLETE' ? error.workspaceCode : 'WORKSPACE_INCOMPLETE',
          error instanceof Error ? error.message : String(error),
        )
      }
    })
  }

  const mutationHandler = (cancel) => async (request, response, peer) => {
    const send = admit(request, response, peer)
    if (send === undefined) return

    let body
    try {
      body = await readJsonBody(request)
    } catch (error) {
      send(400, { ok: false, code: 'INVALID_BODY', message: error instanceof Error ? error.message : String(error) })
      return
    }

    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      send(400, { ok: false, code: 'INVALID_BODY' })
      return
    }
    const allowedKeys = cancel ? ['sessionId', 'sessionIds'] : ['sessionId', 'sessionIds', 'restartIds', 'missingIds', 'workspace']
    const requested = Array.isArray(body?.sessionIds)
      ? body.sessionIds
      : typeof body?.sessionId === 'string'
        ? [body.sessionId]
        : []
    if (requested.length === 0) {
      send(400, { ok: false, code: 'NO_SESSION_IDS' })
      return
    }
    if (requested.length > MAX_BATCH) {
      send(400, { ok: false, code: 'TOO_MANY_SESSION_IDS' })
      return
    }
    if (requested.some((id) => typeof id !== 'string' || !SAFE_SESSION_ID.test(id))) {
      send(400, { ok: false, code: 'INVALID_SESSION_ID' })
      return
    }
    const ids = new Set(requested)
    const { restartIds = [], missingIds = [] } = body
    if (Object.keys(body).some(key => !allowedKeys.includes(key)) ||
        [restartIds, missingIds].some(list => !Array.isArray(list) || list.some(id => !ids.has(id))) ||
        restartIds.some(id => missingIds.includes(id)) ||
        (body.workspace !== undefined && (cancel || requested.length !== 1 || missingIds.length ||
          (body.workspace?.removeWorkspace !== undefined && typeof body.workspace.removeWorkspace !== 'boolean') ||
          typeof body.workspace?.token !== 'string' || typeof body.workspace?.name !== 'string' ||
          Object.keys(body.workspace).some(key => !['token', 'name', 'removeWorkspace'].includes(key))))) {
      send(400, { ok: false, code: 'INVALID_BODY' })
      return
    }

    const run = async () => {
      if (stopping) return send(503, { ok: false, code: 'SERVICE_UNAVAILABLE' })
      if (peer.signal?.aborted || response.destroyed) return
      const results = []
      for (const sessionId of ids) {
        if (stopping || peer.signal?.aborted || response.destroyed) break
        if (cancel) {
          try {
            if (!pending) throw new Error('DEFER_UNAVAILABLE')
            await pending.cancel(sessionId)
            results.push({ ok: true, sessionId, reason: 'cancelled' })
          } catch {
            results.push({ ok: false, sessionId, code: 'CANCEL_FAILED' })
          }
        } else {
          let consent
          if (body.workspace !== undefined) {
            consent = previews.get(sessionId)
            previews.delete(sessionId)
            if (!consent || consent.expires <= Date.now() || consent.token !== body.workspace.token ||
                consent.removeWorkspace !== (body.workspace.removeWorkspace === true) ||
                consent.name !== body.workspace.name || consent.restart !== restartIds.includes(sessionId)) {
              results.push({ ok: false, sessionId, code: 'WORKSPACE_CONFIRMATION_REQUIRED' })
              continue
            }
          }
          results.push(await attempt(sessionId, {
            defer: restartIds.includes(sessionId), onlyMissing: missingIds.includes(sessionId),
            expected: consent?.expected, workspaceDigest: consent?.workspaceDigest,
            removeWorkspace: consent?.removeWorkspace,
          }))
        }
      }
      const committedIds = results
        .filter(result => result.ok && ['archived', 'dangling'].includes(result.reason))
        .map(result => result.sessionId)
      const search = committedIds.length ? await history.syncIndex(committedIds) : undefined
      send(200, { ok: results.length === ids.size && results.every(result => result.ok), results, search })
    }
    await enqueue(run)
  }

  if (pending) {
    const committedIds = []
    queue = pending.consume(async (id, expected, workspaceDigest, removeWorkspace) => {
      const result = await attempt(id, { expected, workspaceDigest, removeWorkspace })
      if (result.ok) committedIds.push(id)
      if (!result.ok && result.code !== 'NOT_ARCHIVED') {
        deferredFailures.set(id, result.code)
        ctx.logger.warn(`purge-archived: restart deletion skipped (${result.code})`)
      }
    }, id => {
      deferredFailures.set(id, 'CANCEL_FAILED')
      ctx.logger.warn('purge-archived: could not consume restart request')
    }, (_id, reason) => {
      ctx.logger.warn(`purge-archived: dropped pending restart request (${reason})`)
    }).catch(error => {
      ctx.logger.warn(`purge-archived: could not consume restart requests: ${String(error)}`)
    })
    await queue
    // Don't block Host startup on a full-text reconciliation. The first scan
    // and disposal still wait for this work on the same serialized queue.
    if (committedIds.length) queue = queue.then(async () => {
      if (await history.syncIndex(committedIds) === 'failed') ctx.logger.warn('purge-archived: search sync incomplete')
    }).catch(() => {})
  }

  for (const [path, handler] of [
    [ROUTE_SCAN, scanHandler], [ROUTE_DELETE, mutationHandler(false)], [ROUTE_CANCEL, mutationHandler(true)],
    [ROUTE_PREVIEW, previewHandler], [ROUTE_HISTORY, historyHandler], [ROUTE_EMPTY_WORKSPACES, emptyWorkspacesHandler],
  ]) {
    ctx.effect(() => ctx.webServer.register({ kind: 'exact', auth: 'required', path, handler }), path)
  }
}
