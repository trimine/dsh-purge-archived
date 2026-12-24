import { createHash, randomUUID } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import { assertPlainPath } from './path-safety.js'

// These are *derived records*, not proof that a chat should be deleted. This
// module deliberately has no log deletion or workspace file deletion primitive.
const LIMIT = 100
const LIFETIME = 5 * 60 * 1000

// A real search reconciles the built-in SQLite index. Never open a disabled
// or not-yet-created index, nor run a speculative search on another backend.
async function indexState(query) {
  try {
    const { openAt, path: file } = query.config ?? {}
    if (openAt === 'never') return 'disabled'
    if (!['startup', 'first-search'].includes(openAt) || typeof query.searchSessions !== 'function') return 'unavailable'
    if (file === ':memory:') return openAt === 'startup' ? 'ready' : 'unused'
    if (typeof file !== 'string' || !path.isAbsolute(file)) return 'unavailable'
    await assertPlainPath(file)
    const stat = await fs.lstat(file)
    if (!stat.isFile() || stat.nlink !== 1) return 'unavailable'
    return stat.size > 0 ? 'ready' : 'unused'
  } catch (error) { return error.code === 'ENOENT' ? 'unused' : 'unavailable' }
}

async function reconcile(query, signal) {
  const state = await indexState(query)
  if (state !== 'ready') return state
  try {
    signal.throwIfAborted()
    // Use an inert random term; do not send titles or expose search hits.
    const page = await query.searchSessions({ query: randomUUID().replaceAll('-', ''), limit: 1 },
      { signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]) })
    return Array.isArray(page?.items) ? 'synced' : 'failed'
  } catch (error) { return error?.code === 'SESSION_QUERY_SEARCH_DISABLED' ? 'disabled' : 'failed' }
}

function fingerprint(id, pin, workspaces, record) {
  return createHash('sha256').update(JSON.stringify([id, pin, workspaces, record])).digest('hex')
}

export function historyCleanup(ctx, { validId, activity, localState, archiveIds, pending, cacheTable, canDelete }) {
  const registry = ctx.workspaceRegistry
  let review, expiry
  const lifetime = new AbortController()

  function discardReview() {
    clearTimeout(expiry)
    review = undefined
  }

  // One bounded reconciliation per completed batch, not per session. An
  // auxiliary failure must never turn a committed deletion into a retry.
  async function syncIndex() {
    try {
      if (lifetime.signal.aborted || !canDelete(cacheTable())) return 'unavailable'
      return await reconcile(ctx.sessionQuery, lifetime.signal)
    } catch { return 'failed' }
  }

  function snapshot() {
    const cache = cacheTable()
    if (!pending || !canDelete(cache) || typeof cache.keys !== 'function' || !Array.isArray(registry.pinnedSessionIds)) {
      throw new Error('Unsupported history store')
    }
    // The projected sessionIds getter can hide missing headers. Read durable
    // membership as well, but only mutate through Workspace.detachSession().
    const table = ctx.storageDomain.get('workspace')?.table('workspaces')
    const memberships = new Map()
    for (const ws of registry.list()) {
      const visible = new Set(ws.sessionIds)
      const durable = table ? table.get(ws.id)?.sessionIds : ws.sessionIds
      if (!Array.isArray(durable)) throw new Error('Unknown workspace membership')
      const hidden = new Set(durable.filter(id => !visible.has(id)))
      for (const id of new Set([...durable, ...visible])) {
        if (!memberships.has(id)) memberships.set(id, [])
        // DSH prunes filtered siblings during a mutation. Never authorize
        // implicit removal of another, potentially unreadable, member.
        memberships.get(id).push({ ws, unsafe: hidden.size > (hidden.has(id) ? 1 : 0) })
      }
    }
    return { cache, memberships, pins: new Set(registry.pinnedSessionIds), archives: new Set(archiveIds()) }
  }

  function describe(id, state) {
    const { cache, pins, memberships, archives } = state
    const links = memberships.get(id) ?? []
    const pin = pins.has(id)
    const record = cache.get(id)
    if (archives.has(id) || pending?.has(id) || links.some(link => link.unsafe) ||
        (pin && typeof registry.unpinSession !== 'function') ||
        (!pin && !links.length && record === undefined)) return
    const workspaces = links.map(link => link.ws.id).sort()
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

  async function preview(signal) {
    discardReview()
    const state = snapshot()
    const backend = ctx.sessionPersistence
    const stored = new Set((await backend.list({ signal })).map(item => item.header.id))
    const candidates = new Set([...state.cache.keys(), ...state.pins, ...state.memberships.keys()])
    const rows = []
    let skipped = 0, more = false
    for (const id of candidates) {
      signal.throwIfAborted()
      if (typeof id !== 'string' || !validId.test(id) || stored.has(id) || state.archives.has(id) ||
          localState(id).resident || pending?.has(id)) continue
      if (rows.length >= LIMIT) { more = true; break }
      try {
        const row = describe(id, state)
        if (row && await absent(id, signal)) rows.push(row)
        else skipped++
      } catch { skipped++ }
    }
    const search = await indexState(ctx.sessionQuery)
    signal.throwIfAborted()
    const token = randomUUID()
    if (rows.length || search === 'ready') {
      review = { token, rows, search, binding: backend.identity, expires: Date.now() + LIFETIME }
      expiry = setTimeout(discardReview, LIFETIME)
      expiry.unref?.()
    }
    return { ok: true, token: review?.token, search, skipped, more,
      rows: rows.map(({ id, pin, cache, workspaces }) => ({ id, pin, cache, workspaces: workspaces.length })) }
  }

  async function cleanOne(row, backend, signal) {
    const { id } = row
    let reservation
    try {
      if (!await absent(id, signal)) return 'skipped'
      // On 0.4 this blocks same-process creation of the missing id during
      // cleanup. Never call reservation.delete() for a residue candidate.
      if (typeof backend.reserveDeletion === 'function') {
        reservation = await backend.reserveDeletion(id, { signal })
        if (typeof reservation?.release !== 'function') return 'skipped'
      }
      if (!await absent(id, signal)) return 'skipped'
      const state = snapshot()
      if (describe(id, state)?.digest !== row.digest) return 'skipped'
      const allowed = () => !signal.aborted && ctx.sessionPersistence.identity === backend.identity &&
        !localState(id).resident && !pending?.has(id) && !archiveIds().includes(id)
      if (!allowed()) return 'skipped'
      let changed = false
      for (const { ws } of state.memberships.get(id) ?? []) {
        if (changed && (!await absent(id, signal) || !allowed())) return 'failed'
        const current = snapshot().memberships.get(id)?.find(item => item.ws.id === ws.id)
        if (!current || current.unsafe || !allowed()) return 'failed'
        await current.ws.detachSession(id)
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
        ctx.sessionPersistence.identity !== plan.binding) return { ok: false, code: 'HISTORY_EXPIRED' }
    discardReview()
    snapshot()
    const counts = { cleaned: 0, skipped: 0, failed: 0 }
    if (plan.rows.length) {
      const stored = new Set((await ctx.sessionPersistence.list({ signal })).map(item => item.header.id))
      for (const row of plan.rows) {
        signal.throwIfAborted()
        try {
          const status = stored.has(row.id) || ctx.sessionPersistence.identity !== plan.binding ? 'skipped'
            : await cleanOne(row, ctx.sessionPersistence, signal)
          counts[status]++
        } catch { counts.failed++ }
      }
    }
    signal.throwIfAborted()
    const search = plan.search === 'ready' ? await reconcile(ctx.sessionQuery, signal) : plan.search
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
