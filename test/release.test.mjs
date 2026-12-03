import { releaseResident } from '../index.js'

const fail = []
const eq = (name, got, want) => { if (got !== want) fail.push(`${name}: got ${JSON.stringify(got)} want ${JSON.stringify(want)}`) }

/** A fake host context exposing only the services the release path probes. */
function fakeCtx({ live, entry, detachEntered, agent }) {
  const store = new Map()
  if (live !== undefined) store.set('s-1', live)
  return {
    ctx: {
      get(name) {
        if (name === 'sessions') {
          return {
            get: (id) => store.get(id),
            ...(entry !== undefined ? { liveEntryFor: () => entry(store) } : {}),
            ...(detachEntered !== undefined ? { detachEntered: (e) => detachEntered(store, e) } : {}),
          }
        }
        if (name === 'agents') return { get: () => agent }
        return undefined
      },
      logger: { warn() {}, info() {}, error() {} },
    },
    store,
  }
}

// 1. The documented path: the store entry's own `detach` capability removes it.
{
  const live = { id: 's-1' }
  const { ctx, store } = fakeCtx({
    live,
    entry: (map) => ({ id: 's-1', detach: () => map.delete('s-1') }),
    agent: { cancel() {} },
  })
  const result = await releaseResident(ctx, 's-1')
  eq('detach path released', result.released, true)
  eq('detach path store emptied', store.has('s-1'), false)
}

// 2. Fallback: `detachEntered` when the entry has no `detach`.
{
  const live = { id: 's-1' }
  const { ctx, store } = fakeCtx({
    live,
    entry: () => ({ id: 's-1' }),
    detachEntered: (map) => map.delete('s-1'),
    agent: { cancel() {} },
  })
  const result = await releaseResident(ctx, 's-1')
  eq('detachEntered fallback released', result.released, true)
  eq('detachEntered fallback emptied', store.has('s-1'), false)
}

// 3. Already gone: nothing to release, and that counts as released.
{
  const { ctx } = fakeCtx({ live: undefined, agent: undefined })
  const result = await releaseResident(ctx, 's-1')
  eq('already-not-loaded released', result.released, true)
}

// 4. No detach capability at all: must report failure rather than claim success.
{
  const live = { id: 's-1' }
  const { ctx } = fakeCtx({ live, entry: () => ({ id: 's-1' }), agent: undefined })
  const result = await releaseResident(ctx, 's-1')
  eq('no-capability released', result.released, false)
  eq('no-capability note', result.notes.includes('store exposes no detach capability'), true)
}

if (fail.length) { console.error('FAIL'); for (const f of fail) console.error(' - ' + f); process.exit(1) }
console.log('all release assertions passed')
