import { createHash } from 'node:crypto'
import { performance } from 'node:perf_hooks'

// Stable across a profile recomposition or plugin reload in the same Host.
const HOST = `${process.pid}:${performance.timeOrigin}`
const MAX_AGE = 7 * 24 * 60 * 60 * 1000
const MAX_CLOCK_SKEW = 5 * 60 * 1000
const TABLE = 'requests'

// The persistence revision is only comparable within one service instance.
// Bind deferred consent to the physical generations, including the selected
// path and session lifecycle, without storing titles, paths or log contents.
export function fingerprint(snapshot, generations) {
  const hash = createHash('sha256')
  hash.update(JSON.stringify([snapshot.header.id, snapshot.header.createdAt, snapshot.location.path]))
  for (const identity of generations.sort()) hash.update(identity)
  return hash.digest('hex')
}

// The JSON KV unit is private to this plugin. Serialize its mutations separately
// from purges: unarchive callbacks run inside the Workspace registry write queue.
export async function openPending(ctx) {
  const unit = await ctx.storage.backend.get('json').kv.open({
    name: 'purge_archived', version: 1, tables: [TABLE], hasGlobal: false, layout: 'single',
  })
  let records
  try {
    records = new Map(Object.entries((await unit.loadAll()).tables[TABLE]))
  } catch (error) {
    await unit.close()
    throw error
  }

  let writes = Promise.resolve()
  function serialize(operation) {
    const result = writes.then(operation)
    writes = result.catch(() => {})
    return result
  }

  function cancel(id) {
    return serialize(async () => {
      if (!records.has(id)) return
      await unit.deleteRecord(TABLE, id)
      records.delete(id)
    })
  }

  return {
    has: id => records.has(id),
    includesWorkspace: id => Boolean(records.get(id)?.workspaceDigest),
    removesWorkspace: id => records.get(id)?.removeWorkspace === true,
    add(id, identity, workspaceDigest, removeWorkspace) {
      return serialize(async () => {
        const record = { host: HOST, identity, confirmedAt: Date.now(), ...(workspaceDigest && { workspaceDigest }),
          ...(removeWorkspace && { removeWorkspace: true }) }
        await unit.putRecord(TABLE, id, record)
        records.set(id, record)
      })
    },
    cancel,
    async consume(run, failed, dropped) {
      for (const [id, record] of [...records]) {
        const age = Date.now() - record?.confirmedAt
        const wellFormed = typeof record?.host === 'string' && /^\d+:\d+(?:\.\d+)?$/.test(record.host) &&
          typeof record.identity === 'string' && /^[a-f0-9]{64}$/.test(record.identity) &&
          (record.workspaceDigest === undefined || (typeof record.workspaceDigest === 'string' && /^[a-f0-9]{64}$/.test(record.workspaceDigest))) &&
          (record.removeWorkspace === undefined || (record.removeWorkspace === true && record.workspaceDigest !== undefined)) &&
          Number.isSafeInteger(record.confirmedAt)
        const timely = wellFormed && age >= -MAX_CLOCK_SKEW && age <= MAX_AGE
        const valid = wellFormed && timely
        if (valid && record.host === HOST) continue
        // Consume durably before starting. A failure or interruption must not
        // cause another deletion attempt on a later, unrelated startup.
        try {
          await cancel(id)
          if (valid) await run(id, record.identity, record.workspaceDigest, record.removeWorkspace === true)
          else dropped?.(id, !wellFormed ? 'INVALID_RECORD' : age < -MAX_CLOCK_SKEW ? 'CLOCK_SKEW' : 'EXPIRED')
        } catch (error) {
          failed(id, error)
        }
      }
    },
    async close() {
      await writes
      await unit.close()
    },
  }
}
