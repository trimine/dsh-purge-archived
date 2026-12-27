import { createHash, randomUUID } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import { missingRootParent } from './workspace.js'

// Derived records for missing chats, plus verified orphan derived sessions
// (such as subagent logs whose parent chat no longer exists). Never deletes
// workspace files or surviving primary conversations.
const LIMIT = 100
const LIFETIME = 5 * 60 * 1000
const RECONCILE_TIMEOUT_MS = 30000

function sessionSearchService(ctx) {
  return typeof ctx.get === 'function' ? ctx.get('sessionSearch') : ctx.sessionSearch
}

// DSH 0.4.0-alpha.2+ moved full-text search to ctx.sessionSearch.
function searchProviderState(search) {
  if (!search || typeof search !== 'object') return undefined
  try {
    const caps = typeof search.capabilities === 'function' ? search.capabilities() : undefined
    if (caps?.enabled === false) return 'disabled'
    if (caps?.enabled === true &&
        (typeof search.searchSession === 'function' || typeof search.stream === 'function' || typeof search.search === 'function')) {
      return 'ready'
    }
    return 'unavailable'
  } catch {
    return 'unavailable'
  }
}

// Legacy 0.3 / 0.4.0-alpha.1 SQLite index on ctx.sessionQuery. Never open a
// disabled or not-yet-created index, nor run a speculative search on another backend.
async function queryIndexState(query) {
  try {
    const { openAt, path: file } = query?.config ?? {}
    if (openAt === 'never') return 'disabled'
    if (!['startup', 'first-search'].includes(openAt) || typeof query.searchSessions !== 'function') return 'unavailable'
    if (file === ':memory:') return openAt === 'startup' ? 'ready' : 'unused'
    if (typeof file !== 'string' || !path.isAbsolute(file)) return 'unavailable'
    const stat = await fs.lstat(file)
    if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1) return 'unavailable'
    return stat.size > 0 ? 'ready' : 'unused'
  } catch (error) { return error.code === 'ENOENT' ? 'unused' : 'unavailable' }
}

async function indexState(ctx) {
  const search = searchProviderState(sessionSearchService(ctx))
  const query = await queryIndexState(ctx.sessionQuery)
  if (search === 'ready' || query === 'ready') return 'ready'
  if (search === 'disabled') return query === 'unused' ? 'unused' : 'disabled'
  if (query !== 'unavailable') return query
  return search ?? 'unavailable'
}

async function reconcileSessionSearch(ctx, search, signal, forgottenIds) {
  const state = searchProviderState(search)
  if (state !== 'ready') return state ?? 'unavailable'
  try { ctx.sessionPersistence?.drainFlushed?.() } catch {}
  const term = randomUUID().replaceAll('-', '')
  const ids = [...new Set((forgottenIds ?? []).filter(id => typeof id === 'string' && id.length > 0))]
  if (ids.length > 0 && typeof search.searchSession === 'function') {
    for (const sessionId of ids) {
      signal.throwIfAborted()
      try {
        await search.searchSession({ sessionId, query: term, limit: 1 }, { signal })
        // A deleted or absent session must not still resolve in the search index.
        return 'failed'
      } catch (error) {
        if (error?.code === 'SESSION_SEARCH_SESSION_NOT_FOUND') continue
        return error?.code === 'SESSION_SEARCH_DISABLED' ? 'disabled' : 'failed'
      }
    }
    return 'synced'
  }
  try {
    if (typeof search.stream === 'function') {
      let doneFrame
      for await (const frame of search.stream({ query: term, limit: 1 }, { signal })) {
        if (frame?.type === 'done') {
          doneFrame = frame
          break
        }
      }
      if (!doneFrame || doneFrame.progress?.state === 'failed') return 'failed'
      return 'synced'
    }
    if (typeof search.search === 'function') {
      const result = await search.search({ query: term, limit: 1 }, { signal })
      return Array.isArray(result?.items) ? 'synced' : 'failed'
    }
    return 'unavailable'
  } catch (error) { return error?.code === 'SESSION_SEARCH_DISABLED' ? 'disabled' : 'failed' }
}

async function reconcileQuery(query, signal) {
  const state = await queryIndexState(query)
  if (state !== 'ready') return state
  try {
    signal.throwIfAborted()
    // Use an inert random term; do not send titles or expose search hits.
    const page = await query.searchSessions({ query: randomUUID().replaceAll('-', ''), limit: 1 }, { signal })
    return Array.isArray(page?.items) ? 'synced' : 'failed'
  } catch (error) { return error?.code === 'SESSION_QUERY_SEARCH_DISABLED' ? 'disabled' : 'failed' }
}

async function reconcile(ctx, signal, forgottenIds = []) {
  const search = sessionSearchService(ctx)
  const searchState = searchProviderState(search)
  const queryState = await queryIndexState(ctx.sessionQuery)
  if (searchState !== 'ready' && queryState !== 'ready') {
    if (searchState === 'disabled') return queryState === 'unused' ? 'unused' : 'disabled'
    if (queryState !== 'unavailable') return queryState
    return searchState ?? 'unavailable'
  }
  const timeout = new AbortController()
  const timer = setTimeout(() => timeout.abort(), RECONCILE_TIMEOUT_MS)
  timer.unref?.()
  const onAbort = () => timeout.abort()
  signal.addEventListener('abort', onAbort, { once: true })
  try {
    signal.throwIfAborted()
    const outcomes = []
    if (searchState === 'ready') outcomes.push(await reconcileSessionSearch(ctx, search, timeout.signal, forgottenIds))
    if (queryState === 'ready') outcomes.push(await reconcileQuery(ctx.sessionQuery, timeout.signal))
    if (outcomes.includes('failed')) return 'failed'
    if (outcomes.includes('synced')) return 'synced'
    return outcomes[0] ?? 'unavailable'
  } catch {
    return 'failed'
  } finally {
    clearTimeout(timer)
    signal.removeEventListener('abort', onAbort)
  }
}

function fingerprint(id, pin, workspaces, record) {
  return createHash('sha256').update(JSON.stringify([id, pin, workspaces, record])).digest('hex')
}

export function historyCleanup(ctx, {
  validId, validOrphanId = validId, activity, localState, archiveIds, pending, cacheTable, canDelete,
  inspect, deleteOrphanLog,
}) {
  const registry = ctx.workspaceRegistry
  let review, expiry
  const lifetime = new AbortController()

  function discardReview() {
    clearTimeout(expiry)
    review = undefined
  }

  // One bounded reconciliation per completed batch, not per session. An
  // auxiliary failure must never turn a committed deletion into a retry.
  async function syncIndex(forgottenIds = []) {
    try {
      if (lifetime.signal.aborted || !canDelete(cacheTable())) return 'unavailable'
      return await reconcile(ctx, lifetime.signal, forgottenIds)
    } catch { return 'failed' }
  }

  function snapshot() {
    const cache = cacheTable()
    if (!pending || !canDelete(cache) || typeof cache.keys !== 'function' ||
        (registry.pinnedSessionIds !== undefined && !Array.isArray(registry.pinnedSessionIds))) {
      throw new Error('Unsupported history store')
    }
    // The projected sessionIds getter can hide missing headers. Read durable
    // membership as well, but only mutate through Workspace.detachSession().
    const table = ctx.storageDomain.get('workspace')?.table('workspaces')
    const memberships = new Map()
    const workspacesById = new Map()
    for (const ws of registry.list()) {
      const visible = new Set(ws.sessionIds)
      const durable = table ? table.get(ws.id)?.sessionIds : ws.sessionIds
      if (!Array.isArray(durable)) throw new Error('Unknown workspace membership')
      const hidden = new Set(durable.filter(id => !visible.has(id)))
      workspacesById.set(ws.id, { ws, hidden })
      for (const id of new Set([...durable, ...visible])) {
        if (!memberships.has(id)) memberships.set(id, [])
        // DSH prunes filtered siblings during a mutation. Never authorize
        // implicit removal of another, potentially unreadable, member.
        memberships.get(id).push({ ws, hidden })
      }
    }
    return { cache, memberships, workspacesById, pins: new Set(registry.pinnedSessionIds ?? []), archives: new Set(archiveIds()) }
  }

  function describe(id, state, { allowGroupedHidden = false, extraWorkspaces } = {}) {
    const { cache, pins, memberships, archives } = state
    const links = memberships.get(id) ?? []
    const pin = pins.has(id)
    const record = cache.get(id)
    const unsafeLink = !allowGroupedHidden && links.some(link => link.hidden.size > (link.hidden.has(id) ? 1 : 0))
    const workspaces = [...new Set([...links.map(link => link.ws.id), ...(extraWorkspaces ?? [])])].sort()
    if (archives.has(id) || pending?.has(id) || unsafeLink ||
        (pin && typeof registry.unpinSession !== 'function') ||
        (!pin && !workspaces.length && record === undefined)) return
    const digest = fingerprint(id, pin, workspaces, record)
    return { id, digest, pin, cache: record !== undefined, workspaces }
  }

  async function absent(id, signal) {
    const backend = ctx.sessionPersistence
    signal.throwIfAborted()
    if (localState(id).resident) return false
    const state = await activity(id)
    if (state.live || state.unknown || state.resident || await backend.stat(id, { signal }) !== undefined ||
        await backend.hasStoredJsonl(id) !== false) return false
    return !signal.aborted && !localState(id).resident && !pending?.has(id) && !archiveIds().includes(id)
  }

  function isEligibleCandidate(id, state, stored) {
    return typeof id === 'string' && validOrphanId.test(id) && !stored.has(id) && !state.archives.has(id) &&
      !localState(id).resident && !pending?.has(id)
  }

  async function preview(signal) {
    discardReview()
    const state = snapshot()
    const backend = ctx.sessionPersistence
    const listed = await backend.list({ signal })
    const allSnapshots = new Map(listed.filter(item => item?.header?.id).map(item => [item.header.id, item]))
    const stored = new Set(allSnapshots.keys())
    const liveSessions = typeof ctx.sessions?.list === 'function' ? ctx.sessions.list() : []
    const liveIds = new Set(liveSessions.filter(session => session?.id).map(session => session.id))
    const candidates = new Set([...state.cache.keys(), ...state.pins, ...state.memberships.keys()])
    const rows = []
    const orphans = []
    const chosen = new Set()
    const absentCache = new Map()
    async function isAbsent(id) {
      if (absentCache.has(id)) return absentCache.get(id)
      let result = false
      try { result = await absent(id, signal) } catch { result = false }
      absentCache.set(id, result)
      return result
    }
    // Collect an atomic group for id: if detaching id from a workspace would
    // prune other hidden members, include every hidden sibling ONLY when all of
    // them are independently verified absent and fit in the same review batch.
    async function resolveGroup(seedId) {
      const group = []
      const seen = new Set([seedId])
      const pendingQueue = [seedId]
      while (pendingQueue.length) {
        const currentId = pendingQueue.shift()
        if (!isEligibleCandidate(currentId, state, stored)) return null
        if (!await isAbsent(currentId)) return null
        const row = describe(currentId, state, { allowGroupedHidden: true })
        if (!row) return null
        group.push(row)
        if (group.length > LIMIT) return null
        for (const link of state.memberships.get(currentId) ?? []) {
          for (const sibling of link.hidden) {
            if (!seen.has(sibling)) {
              seen.add(sibling)
              pendingQueue.push(sibling)
            }
          }
        }
      }
      return group
    }

    let skipped = 0, more = false
    for (const id of candidates) {
      signal.throwIfAborted()
      if (chosen.has(id) || !isEligibleCandidate(id, state, stored)) continue
      try {
        const group = await resolveGroup(id)
        if (!group) { skipped++; continue }
        const additions = group.filter(row => !chosen.has(row.id))
        if (additions.length === 0) continue
        if (rows.length + additions.length > LIMIT) {
          more = true
          if (rows.length >= LIMIT) break
          continue
        }
        for (const row of additions) {
          chosen.add(row.id)
          rows.push(row)
        }
      } catch {
        skipped++
      }
    }
    if (typeof inspect === 'function' && typeof deleteOrphanLog === 'function') {
      for (const snap of listed) {
        signal.throwIfAborted()
        const id = snap?.header?.id
        if (typeof id !== 'string' || !validOrphanId.test(id)) continue
        if (state.archives.has(id) || state.pins.has(id) || state.memberships.has(id) ||
            pending?.has(id) || liveIds.has(id) || localState(id).resident) continue
        const rootParent = missingRootParent(snap.header, allSnapshots, liveIds)
        if (!rootParent) continue
        try {
          if (!await isAbsent(rootParent)) { skipped++; continue }
          const act = await activity(id)
          if (act.live || act.unknown || act.resident) { skipped++; continue }
          const facts = await inspect(id, snap)
          if (!facts.logFound || typeof facts.identity !== 'string') { skipped++; continue }
          if (rows.length + orphans.length >= LIMIT) {
            more = true
            break
          }
          orphans.push({
            id,
            origin: snap.header.origin,
            parentSession: snap.header.parentSession,
            rootParent,
            identity: facts.identity,
            sizeBytes: facts.sizeBytes,
          })
        } catch {
          skipped++
        }
      }
    }
    const search = await indexState(ctx)
    signal.throwIfAborted()
    const token = randomUUID()
    if (rows.length || orphans.length || search === 'ready') {
      review = { token, rows, orphans, search, binding: backend.identity ?? backend, expires: Date.now() + LIFETIME }
      expiry = setTimeout(discardReview, LIFETIME)
      expiry.unref?.()
    }
    return { ok: true, token: review?.token, search, skipped, more,
      rows: rows.map(({ id, pin, cache, workspaces }) => ({ id, pin, cache, workspaces: workspaces.length })),
      orphans: orphans.map(({ id, origin, parentSession, sizeBytes }) => ({ id, origin, parentSession, sizeBytes })) }
  }

  async function cleanOne(row, backend, signal, reviewedIds, stored, detachedByBatch) {
    const { id } = row
    let reservation
    try {
      if (!await absent(id, signal)) return 'skipped'
      // On 0.4 this blocks same-process creation of the missing id during
      // cleanup. Never call reservation.delete() for a residue candidate.
      if (typeof backend.reserveDeletion === 'function') {
        reservation = await backend.reserveDeletion(id, { signal })
        if (typeof reservation?.release !== 'function') return 'skipped'
        if (!await absent(id, signal)) return 'skipped'
      }
      const state = snapshot()
      const alreadyDetached = detachedByBatch.get(id)
      const liveLinks = state.memberships.get(id) ?? []
      if (alreadyDetached && liveLinks.some(link => alreadyDetached.has(link.ws.id))) return 'skipped'
      if (describe(id, state, { allowGroupedHidden: true, extraWorkspaces: alreadyDetached })?.digest !== row.digest) {
        return 'skipped'
      }
      const allowed = () => !signal.aborted && (ctx.sessionPersistence.identity ?? ctx.sessionPersistence) === (backend.identity ?? backend) &&
        !localState(id).resident && !pending?.has(id) && !archiveIds().includes(id)
      if (!allowed()) return 'skipped'
      let changed = false
      for (const { ws } of liveLinks) {
        if (changed && (!await absent(id, signal) || !allowed())) return 'failed'
        const current = snapshot().memberships.get(id)?.find(item => item.ws.id === ws.id)
        if (!current || !allowed()) return changed ? 'failed' : 'skipped'
        const otherHidden = [...current.hidden].filter(sibling => sibling !== id)
        const siblingReservations = []
        try {
          for (const sibling of otherHidden) {
            if (!reviewedIds.has(sibling) || stored.has(sibling) || !await absent(sibling, signal)) {
              return changed ? 'failed' : 'skipped'
            }
            if (typeof backend.reserveDeletion === 'function') {
              const siblingRes = await backend.reserveDeletion(sibling, { signal })
              if (typeof siblingRes?.release !== 'function') return changed ? 'failed' : 'skipped'
              siblingReservations.push(siblingRes)
              if (!await absent(sibling, signal)) return changed ? 'failed' : 'skipped'
            }
          }
          const verified = snapshot().memberships.get(id)?.find(item => item.ws.id === ws.id)
          if (!verified || !allowed()) return changed ? 'failed' : 'skipped'
          const verifiedHidden = [...verified.hidden].filter(sibling => sibling !== id)
          if (verifiedHidden.length !== otherHidden.length || verifiedHidden.some(s => !otherHidden.includes(s))) {
            return changed ? 'failed' : 'skipped'
          }
          await verified.ws.detachSession(id)
        } finally {
          for (const siblingRes of siblingReservations) await siblingRes.release()
        }
        for (const sibling of otherHidden) {
          if (!detachedByBatch.has(sibling)) detachedByBatch.set(sibling, new Set())
          detachedByBatch.get(sibling).add(ws.id)
        }
        changed = true
      }
      if (row.pin) {
        if (changed && (!await absent(id, signal) || !allowed())) return 'failed'
        await registry.unpinSession(id)
        changed = true
      }
      if (row.cache) {
        if (changed && (!await absent(id, signal) || !allowed())) return 'failed'
        const current = snapshot()
        const digest = fingerprint(id, row.pin, row.workspaces, current.cache.get(id))
        if (digest !== row.digest || !allowed()) return changed ? 'failed' : 'skipped'
        await current.cache.delete(id)
      }
      const after = snapshot()
      if (after.cache.get(id) !== undefined || after.pins.has(id) || after.memberships.has(id)) return 'failed'
      return 'cleaned'
    } finally { await reservation?.release() }
  }

  async function clean(token, signal) {
    const plan = review
    if (!plan || token !== plan.token || plan.expires <= Date.now() ||
        (ctx.sessionPersistence.identity ?? ctx.sessionPersistence) !== plan.binding) return { ok: false, code: 'HISTORY_EXPIRED' }
    discardReview()
    snapshot()
    const counts = { cleaned: 0, skipped: 0, failed: 0 }
    const cleanedIds = []
    if (plan.rows.length) {
      const reviewedIds = new Set(plan.rows.map(row => row.id))
      const detachedByBatch = new Map()
      const stored = new Set((await ctx.sessionPersistence.list({ signal })).map(item => item.header.id))
      for (const row of plan.rows) {
        signal.throwIfAborted()
        try {
          const status = stored.has(row.id) || (ctx.sessionPersistence.identity ?? ctx.sessionPersistence) !== plan.binding ? 'skipped'
            : await cleanOne(row, ctx.sessionPersistence, signal, reviewedIds, stored, detachedByBatch)
          counts[status]++
          if (status === 'cleaned') cleanedIds.push(row.id)
        } catch { counts.failed++ }
      }
    }
    if (plan.orphans?.length && typeof deleteOrphanLog === 'function') {
      const listed = await ctx.sessionPersistence.list({ signal })
      const allSnapshots = new Map(listed.filter(item => item?.header?.id).map(item => [item.header.id, item]))
      const liveSessions = typeof ctx.sessions?.list === 'function' ? ctx.sessions.list() : []
      const liveIds = new Set(liveSessions.filter(session => session?.id).map(session => session.id))
      for (const orphan of plan.orphans) {
        signal.throwIfAborted()
        try {
          if ((ctx.sessionPersistence.identity ?? ctx.sessionPersistence) !== plan.binding) {
            counts.skipped++
            continue
          }
          const snap = allSnapshots.get(orphan.id)
          const currentState = snapshot()
          if (!snap || snap.header.origin !== orphan.origin || snap.header.parentSession !== orphan.parentSession ||
              currentState.archives.has(orphan.id) || currentState.pins.has(orphan.id) || currentState.memberships.has(orphan.id) ||
              missingRootParent(snap.header, allSnapshots, liveIds) !== orphan.rootParent ||
              !await absent(orphan.rootParent, signal)) {
            counts.skipped++
            continue
          }
          const status = await deleteOrphanLog(orphan.id, orphan.identity, async () => {
            if (signal.aborted || (ctx.sessionPersistence.identity ?? ctx.sessionPersistence) !== plan.binding) return false
            const latest = snapshot()
            if (latest.archives.has(orphan.id) || latest.pins.has(orphan.id) || latest.memberships.has(orphan.id)) return false
            return await absent(orphan.rootParent, signal)
          })
          counts[status]++
          if (status === 'cleaned') cleanedIds.push(orphan.id)
        } catch { counts.failed++ }
      }
    }
    signal.throwIfAborted()
    const search = plan.search === 'ready' ? await reconcile(ctx, signal, cleanedIds) : plan.search
    return { ok: true, ...counts, search }
  }

  return {
    stop() { lifetime.abort(); discardReview() },
    syncIndex,
    async run(body, peerSignal) {
      const signal = peerSignal ? AbortSignal.any([peerSignal, lifetime.signal]) : lifetime.signal
      signal.throwIfAborted()
      if (body?.action === 'preview' && Object.keys(body).length === 1) return preview(signal)
      if (body?.action === 'clean' && typeof body.token === 'string' && Object.keys(body).length === 2) {
        return clean(body.token, signal)
      }
      return { ok: false, code: 'INVALID_BODY' }
    },
  }
}
