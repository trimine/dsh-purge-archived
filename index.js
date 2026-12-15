/**
 * Host half of the archived-Session purge bundle.
 *
 * Deletion strategy: the JSONL persistence backend already owns a real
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
import { assertPlainPath } from './path-safety.js'
import { fingerprint, openPending } from './pending.js'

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
const SAFE_SESSION_ID = /^session-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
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

async function generationPlan(directory, snapshot) {
  await assertPlainPath(directory)
  const current = snapshot.location.path
  const entries = await fs.readdir(directory, { withFileTypes: true })
  const names = new Set(entries.map(entry => entry.name))
  const files = []
  const identities = []
  let sizeBytes = 0
  let updatedAt = 0
  for (const entry of entries) {
    const lock = LOCK_FILES.has(entry.name)
    const metadata = isDesktopMetadata(entry.name, names)
    const log = LOG_FILE.test(entry.name) && entry.name.endsWith('.zstd') === current.endsWith('.zstd')
    if (!entry.isFile() || (!lock && !metadata && !log)) {
      throw new Error(`Unrecognized session directory entry: ${entry.name}`)
    }
    const file = path.join(directory, entry.name)
    const info = await fs.lstat(file, { bigint: true })
    if (!info.isFile() || info.nlink !== 1n) throw new Error(`Refusing linked file: ${entry.name}`)
    // Preserve file-manager metadata outside the log totals, fingerprint and deletion plan.
    if (metadata) continue
    files.push({ path: file, bytes: Number(info.size), lock })
    if (lock) continue
    sizeBytes += Number(info.size)
    updatedAt = Math.max(updatedAt, Number(info.mtimeMs))
    identities.push([entry.name, info.dev, info.ino, info.size, info.mtimeNs, info.ctimeNs].join(':'))
  }
  if (!files.some(file => file.path === current)) throw new Error('The selected log is missing')
  // Keep the backend's selected generation until last so an interrupted purge remains discoverable.
  const paths = files.filter(file => !file.lock && file.path !== current).map(file => file.path)
  return { files, sizeBytes, updatedAt, paths: [...paths, current], identity: fingerprint(snapshot, identities) }
}

export async function apply(ctx) {
  let pending
  let queue = Promise.resolve()
  let stopping = false
  const deferredFailures = new Map()
  let current
  try {
    pending = await openPending(ctx)
  } catch (error) {
    ctx.logger.warn(`purge-archived: restart deletion unavailable: ${String(error)}`)
  }
  ctx.effect(() => async () => {
    stopping = true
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
    await pending?.cancel(sessionId)
  })

  function archiveIds() {
    const ids = ctx.workspaceRegistry.archivedSessionIds
    if (!Array.isArray(ids)) throw new Error('ARCHIVE_STATE_UNAVAILABLE')
    return ids
  }

  function archived(id) {
    return !stopping && !current?.cancelled && archiveIds().includes(id)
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

  /** On-disk facts for one Session, taken from the backend's own location. */
  async function inspect(sessionId) {
    const snapshot = await ctx.sessionPersistence.stat(sessionId)
    if (snapshot === undefined) {
      // JSONL can omit an unreadable header from stat(). This is not a missing log.
      if (await ctx.sessionPersistence.hasStoredJsonl?.(sessionId)) throw new Error('UNREADABLE_LOG')
      return { logFound: false, sizeBytes: 0, updatedAt: 0, directory: undefined, files: [] }
    }
    const directory = ownedDirectory(sessionId, snapshot)
    const plan = await generationPlan(directory, snapshot)
    return { logFound: true, ...plan, directory, header: snapshot.header, formatStatus: snapshot.formatStatus }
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
    const memberships = new Map()
    for (const workspace of ctx.workspaceRegistry.list()) {
      for (const id of workspace.sessionIds) {
        if (!archiveSet.has(id)) continue
        if (!memberships.has(id)) memberships.set(id, [])
        memberships.get(id).push(workspace.title)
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
        sizeBytes: 0, updatedAt: 0, pending: pending?.has(sessionId) ?? false,
        deferredFailure: deferredFailures.get(sessionId),
      }
      try {
        const state = await activity(sessionId)
        Object.assign(entry, state)
        if (state.unknown) throw new Error('ACTIVITY_UNAVAILABLE')
        const facts = await inspect(sessionId)
        entry.logFound = facts.logFound
        entry.cacheFound = table && table.get(sessionId) !== undefined
        entry.directories = facts.directory ? [facts.directory] : []
        entry.files = facts.files
        entry.sizeBytes = facts.sizeBytes
        entry.updatedAt = facts.updatedAt
        if (facts.logFound) {
          const { version, createdAt, cwd } = facts.header
          entry.header = { formatVersion: version, createdAt, cwd, formatStatus: facts.formatStatus }
          entry.formatStatus = facts.formatStatus
          entry.title = projectedTitle(sessionId, facts.header)
          if (entry.title === undefined) missingTitles.push(entry)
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
    entries.sort((left, right) => right.updatedAt - left.updatedAt)
    return {
      deletionAvailable: table !== undefined,
      deferAvailable: pending !== undefined,
      archiveVerified: true,
      archivedCount: archiveSet.size,
      entries,
      danglingCount: entries.filter(entry => entry.logFound === false && !entry.live && !entry.problem).length,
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

  async function purgeOne(sessionId, { defer, expected, onlyMissing }) {
    const removed = []
    const fail = (code, message) => ({ ok: false, sessionId, code, message, removed })
    if (!archived(sessionId)) return fail('NOT_ARCHIVED')
    if (pending?.has(sessionId)) return fail('ALREADY_PENDING')
    const table = cacheTable()
    if (!table) return fail('UNSUPPORTED_SAFE_DELETE')
    let state
    try {
      state = await activity(sessionId)
    } catch (error) {
      return fail('ACTIVITY_UNAVAILABLE', String(error))
    }
    if (state.live) return fail('SESSION_ACTIVE')
    if (state.unknown) return fail('ACTIVITY_UNAVAILABLE')
    if (!defer && state.resident) return fail('SESSION_RESIDENT')

    const facts = await inspect(sessionId)
    if (onlyMissing && facts.logFound) return fail('SESSION_CHANGED')
    if (expected && facts.identity !== expected) return fail('SESSION_CHANGED')
    if (!archived(sessionId)) return fail('NOT_ARCHIVED')
    if (state.resident && !facts.logFound) return fail('SESSION_RESIDENT')
    if (defer) {
      if (!state.resident || !facts.logFound) return fail('SESSION_CHANGED')
      if (!pending) return fail('DEFER_UNAVAILABLE')
      // Flush only the selected idle Session, so the physical identity we save
      // includes any final buffered events. A later change invalidates consent.
      const session = ctx.sessions.get(sessionId)
      if (session) await ctx.sessions.flush(session)
      const confirmed = await inspect(sessionId)
      if (!confirmed.logFound || confirmed.directory !== facts.directory ||
          confirmed.header.createdAt !== facts.header.createdAt) return fail('SESSION_CHANGED')
      const check = await activity(sessionId)
      if (check.live || check.unknown) return fail('SESSION_ACTIVE')
      if (!archived(sessionId)) return fail('NOT_ARCHIVED')
      await pending.add(sessionId, confirmed.identity)
      if (!archived(sessionId)) {
        await pending.cancel(sessionId)
        return fail('NOT_ARCHIVED')
      }
      deferredFailures.delete(sessionId)
      return { ok: true, sessionId, reason: 'deferred', removed }
    }

    const warnings = []
    let handle
    if (facts.logFound) {
      try {
        handle = await ctx.sessionPersistence.open(sessionId, 'write')
      } catch (error) {
        if (error?.name === 'SessionAlreadyOwnedError') {
          return fail(localState(sessionId).resident ? 'SESSION_RESIDENT' : 'SESSION_IN_USE')
        }
        if (error?.name === 'SessionPersistenceNotFoundError') return fail('SESSION_CHANGED')
        return fail('LOCK_UNAVAILABLE', String(error))
      }

      try {
        if (handle?.id !== sessionId || handle.access !== 'write' || typeof handle.close !== 'function' ||
            handle.header?.id !== sessionId ||
            handle.header.createdAt !== facts.header.createdAt) return fail('LOCK_UNAVAILABLE')
        const locked = await inspect(sessionId)
        // A historical write-open can publish the successor. Deferred requests
        // always require an exact match, including all generations on disk.
        if (locked.directory !== facts.directory || locked.header.createdAt !== facts.header.createdAt ||
            (locked.identity !== facts.identity && (expected || facts.formatStatus !== 'migration-required'))) {
          return fail('SESSION_CHANGED')
        }
        const check = await activity(sessionId)
        if (check.live) return fail('SESSION_ACTIVE')
        if (check.unknown) return fail('ACTIVITY_UNAVAILABLE')
        if (check.resident) return fail('SESSION_RESIDENT')
        for (const file of locked.paths) {
          await assertPlainPath(file)
          if (!archived(sessionId)) return fail('NOT_ARCHIVED')
          if (localState(sessionId).resident) return fail('SESSION_CHANGED')
          current.deleting = true
          await fs.unlink(file)
          removed.push(file)
        }
      } catch (error) {
        return fail('LOG_DELETE_FAILED', String(error))
      } finally {
        try {
          await handle?.close()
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

    if (warnings.length) return { ok: false, sessionId, code: 'CLEANUP_INCOMPLETE', warnings, removed }
    const finalState = await activity(sessionId)
    if (finalState.live || finalState.resident) return fail('SESSION_CHANGED')
    if (!archived(sessionId)) return fail('NOT_ARCHIVED')
    current.deleting = true
    if (facts.directory !== undefined) {
      try {
        await assertPlainPath(facts.directory)
        await fs.rmdir(facts.directory) // Empty only. Never unlink a backend lock file.
        removed.push(facts.directory)
      } catch (error) {
        if (!['ENOENT', 'ENOTEMPTY', 'EEXIST'].includes(error.code)) {
          return { ok: false, sessionId, code: 'CLEANUP_INCOMPLETE', warnings: [error.message], removed }
        }
      }
    }

    try {
      await table.delete(sessionId)
      if (table.get(sessionId) !== undefined) warnings.push('projection cache: record still present')
    } catch (error) {
      warnings.push(`projection cache: ${String(error)}`)
    }

    for (const workspace of ctx.workspaceRegistry.list()) {
      try {
        await workspace.detachSession(sessionId)
      } catch (error) {
        warnings.push(`workspace ${workspace.id}: ${error instanceof Error ? error.message : String(error)}`)
      }
    }

    if (warnings.length) return { ok: false, sessionId, code: 'CLEANUP_INCOMPLETE', warnings, removed }
    try {
      current.finalizing = true
      await ctx.workspaceRegistry.unarchiveSession(sessionId)
      if (archiveIds().includes(sessionId)) throw new Error('Archive mark still present')
    } catch (error) {
      return { ok: false, sessionId, code: 'CLEANUP_INCOMPLETE', warnings: [`archive set: ${error.message}`], removed }
    }

    try {
      ctx.emit('api-session/removed', sessionId)
    } catch (error) {
      // The deletion committed. Do not offer a destructive retry for a UI notification.
      warnings.push(`removal notice: ${String(error)}`)
      ctx.logger.warn(`purge-archived: ${warnings[0]}`)
    }

    deferredFailures.delete(sessionId)
    return {
      ok: true,
      sessionId,
      reason: facts.logFound ? 'archived' : 'dangling',
      removed,
      warnings,
    }
  }

  function isSameOrigin(request) {
    const origin = request.headers.origin
    if (origin === undefined) return true
    try {
      return new URL(origin).host === request.headers.host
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

  const scanHandler = async (request, response, peer) => {
    const send = admit(request, response, peer)
    if (send === undefined) return
    try {
      await readJsonBody(request)
    } catch (error) {
      send(400, { ok: false, code: 'INVALID_BODY', message: error instanceof Error ? error.message : String(error) })
      return
    }
    try {
      await queue
      send(200, { ok: true, ...(await scanEntries()) })
    } catch (error) {
      send(500, { ok: false, code: 'SCAN_FAILED', message: error instanceof Error ? error.message : String(error) })
    }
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
    if ([restartIds, missingIds].some(list => !Array.isArray(list) || list.some(id => !ids.has(id)))) {
      send(400, { ok: false, code: 'INVALID_BODY' })
      return
    }

    const run = async () => {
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
          results.push(await attempt(sessionId, {
            defer: restartIds.includes(sessionId), onlyMissing: missingIds.includes(sessionId),
          }))
        }
      }
      send(200, { ok: results.length === ids.size && results.every(result => result.ok), results })
    }
    const operation = queue.then(run)
    queue = operation.catch(() => {})
    await operation
  }

  if (pending) {
    queue = pending.consume(async (id, expected) => {
      const result = await attempt(id, { expected })
      if (!result.ok && result.code !== 'NOT_ARCHIVED') {
        deferredFailures.set(id, result.code)
        ctx.logger.warn(`purge-archived: restart deletion skipped for ${id} (${result.code})`)
      }
    }).catch(error => {
      ctx.logger.warn(`purge-archived: could not consume restart requests: ${String(error)}`)
    })
    await queue
  }

  for (const [path, handler] of [
    [ROUTE_SCAN, scanHandler], [ROUTE_DELETE, mutationHandler(false)], [ROUTE_CANCEL, mutationHandler(true)],
  ]) {
    ctx.effect(() => ctx.webServer.register({ kind: 'exact', auth: 'required', path, handler }), path)
  }
}
