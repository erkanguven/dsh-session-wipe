import { cleanWorkspaceForTest } from '../index.js'

const fail = []
const eq = (name, got, want) => {
  if (JSON.stringify(got) !== JSON.stringify(want)) fail.push(`${name}: got ${JSON.stringify(got)} want ${JSON.stringify(want)}`)
}

/**
 * A registry whose unpin/unarchive resolve without writing for an unknown id —
 * exactly the shipped behaviour, which is what makes "did not throw" useless as
 * evidence of a cleanup.
 */
function registry({ pinned = [], archived = [], members = [] }) {
  const detached = []
  return {
    detached,
    registry: {
      pinnedSessionIds: pinned,
      archivedSessionIds: archived,
      unpinSession: async () => {},
      unarchiveSession: async () => {},
      list: () => members.map((ids) => ({
        record: { sessionIds: ids },
        detachSession: async (id) => { detached.push(id) },
      })),
    },
  }
}

// 1. An id that is in no set and no workspace must report NOTHING cleared, so
//    the caller can still answer SESSION_NOT_FOUND instead of "ghost cleaned".
{
  const { registry: r } = registry({})
  const warnings = []
  const cleared = await cleanWorkspaceForTest({ get: () => r }, 's-1', warnings)
  eq('no-op cleared', cleared, { unpinned: false, unarchived: false, detached: 0 })
  eq('no-op warnings', warnings, [])
}

// 2. A pinned + archived + member id reports all three.
{
  const { registry: r, detached } = registry({ pinned: ['s-1'], archived: ['s-1'], members: [['s-1', 's-2']] })
  const cleared = await cleanWorkspaceForTest({ get: () => r }, 's-1', [])
  eq('full cleared', cleared, { unpinned: true, unarchived: true, detached: 1 })
  eq('detach called', detached, ['s-1'])
}

// 3. Only the archive set: unpin must stay false.
{
  const { registry: r } = registry({ archived: ['s-1'] })
  const cleared = await cleanWorkspaceForTest({ get: () => r }, 's-1', [])
  eq('archive only', cleared, { unpinned: false, unarchived: true, detached: 0 })
}

// 4. A throwing method is a warning, and the other two still run.
{
  const { registry: r } = registry({ pinned: ['s-1'], members: [['s-1']] })
  r.unpinSession = async () => { throw new Error('registry busy') }
  const warnings = []
  const cleared = await cleanWorkspaceForTest({ get: () => r }, 's-1', warnings)
  eq('throw unpinned', cleared.unpinned, false)
  eq('throw still detached', cleared.detached, 1)
  eq('throw warned', warnings.length, 1)
}

// 5. A registry whose id-set getters throw (state not loaded yet) must read as
//    "not in the set", not as a failed cleanup: the sets are lazy getters over
//    persisted state, and an unloaded registry throws instead of answering.
{
  const { registry: r } = registry({ members: [['s-1']] })
  Object.defineProperty(r, 'pinnedSessionIds', { get() { throw new Error('registry not loaded') } })
  Object.defineProperty(r, 'archivedSessionIds', { get() { throw new Error('registry not loaded') } })
  const warnings = []
  const cleared = await cleanWorkspaceForTest({ get: () => r }, 's-1', warnings)
  eq('throwing getters cleared', cleared, { unpinned: false, unarchived: false, detached: 1 })
  eq('throwing getters warned nothing', warnings, [])
}

if (fail.length) { console.error('FAIL'); for (const f of fail) console.error(' - ' + f); process.exit(1) }
console.log('all workspace-cleanup assertions passed')
