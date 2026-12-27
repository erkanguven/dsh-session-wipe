import { collectDescendants, isInside, purgeSession, sessionsRoot, writeSessionMeta, readSessionMeta } from '../index.js'
import { mkdtemp, mkdir, writeFile, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const fail = []
const eq = (name, got, want) => {
  if (JSON.stringify(got) !== JSON.stringify(want)) fail.push(`${name}: got ${JSON.stringify(got)} want ${JSON.stringify(want)}`)
}
const is = (name, cond) => { if (!cond) fail.push(name) }

const exists = async (p) => { try { await stat(p); return true } catch { return false } }

// 1. collectDescendants walks both subagent AND side descendants while preserving fork & rewind.
{
  const rows = [
    { header: { id: 'root' } },
    { header: { id: 'sub-1', origin: 'subagent', parentSession: 'root' } },
    { header: { id: 'side-1', origin: 'side', parentSession: 'root' } },
    { header: { id: 'sub-2', origin: 'subagent', parentSession: 'sub-1' } },
    { header: { id: 'fork-1', origin: 'fork', parentSession: 'root' } },
    { header: { id: 'rewind-1', origin: 'rewind', parentSession: 'root' } },
  ]
  eq('cascade includes subagent and side only', collectDescendants(rows, 'root'), ['sub-1', 'side-1', 'sub-2'])
  const rootDir = resolve('/a/b')
  is('isInside accepts child', isInside(rootDir, join(rootDir, 'c')))
  is('isInside rejects escape', !isInside(rootDir, join(rootDir, '..', 'c')))
  const customRoot = resolve('/custom/sessions')
  eq('sessionsRoot prefers persistence.root', sessionsRoot({ root: customRoot }), customRoot)
}

async function fixture(extraRows = []) {
  const base = await mkdtemp(join(tmpdir(), 'dsh-purge-v2-'))
  const home = join(base, 'home')
  const root = join(home, 'sessions')
  const projCacheDir = join(home, 'storages', 'session_projcache', 'sessions')
  await mkdir(root, { recursive: true })
  await mkdir(projCacheDir, { recursive: true })
  await writeFile(join(projCacheDir, 'session-abc.json'), '{"title":"abc"}')
  await writeFile(join(projCacheDir, 'session-side.json'), '{"title":"side"}')

  const rows = [
    { header: { id: 'session-abc', cwd: '/project' }, sizeBytes: 120, location: { path: join(root, 'session-abc', 'log.jsonl') } },
    ...extraRows,
  ]
  const deletedCalls = []
  const stoppedPayloads = []
  const emitted = []
  let activeIds = new Set()
  let residentIds = new Set()
  let deleteImpl = async (id) => {
    deletedCalls.push(id)
    const desc = collectDescendants(rows, id)
    return [id, ...desc]
  }

  const persistence = {
    root,
    list: async () => rows,
    stat: async (id) => rows.find((r) => r.header.id === id),
  }
  const registry = {
    pinnedSessionIds: [],
    archivedSessionIds: [],
    list: () => [],
    deleteSession: (id) => deleteImpl(id),
  }
  const ctx = {
    get(name) {
      if (name === 'sessions') {
        return {
          get: (id) => (residentIds.has(id) ? { id } : undefined),
          list: () => [],
          liveEntryFor: (live) => ({ detach: () => { residentIds.delete(live.id) } }),
        }
      }
      if (name === 'sessionPersistence') return persistence
      if (name === 'workspaceRegistry') return registry
      return undefined
    },
    emit: (event, id) => emitted.push([event, id]),
    logger: { warn() {}, info() {}, error() {}, debug() {} },
    waterfall: async (_evt, { sessionId }) => (activeIds.has(sessionId) ? [{ kind: 'agent', items: [{ id: sessionId }] }] : []),
    parallel: async (evt, payload) => {
      if (evt === 'workspace/session-stop') {
        stoppedPayloads.push(payload)
        for (const sid of payload?.sessionIds ?? []) activeIds.delete(sid)
      }
    },
  }
  return {
    base, home, root, projCacheDir, ctx, rows, deletedCalls, stoppedPayloads, emitted,
    setActive: (ids) => { activeIds = new Set(ids) },
    setResident: (ids) => { residentIds = new Set(ids) },
    setDeleteImpl: (fn) => { deleteImpl = fn },
    setRegistryMissing: () => { registry.deleteSession = undefined },
  }
}

const prevHome = process.env.DSH_HOME

// 2. Happy path with side-chat descendant + #16727 cleanup (projcache, meta, api-session/removed)
{
  const f = await fixture([
    { header: { id: 'session-side', origin: 'side', parentSession: 'session-abc' }, sizeBytes: 40 },
    { header: { id: 'session-fork', origin: 'fork', parentSession: 'session-abc' }, sizeBytes: 50 },
  ])
  process.env.DSH_HOME = f.home
  await writeSessionMeta(f.ctx, 'session-abc', { tags: ['work'], note: 'hello' })

  const report = await purgeSession(f.ctx, 'session-abc', { force: false, stopActivity: false })
  eq('happy native delete called', f.deletedCalls, ['session-abc'])
  eq('happy deleted includes side', report.deleted, ['session-abc', 'session-side'])
  eq('happy partial false', report.partial, false)
  eq('happy broadcasts both', f.emitted, [['api-session/removed', 'session-abc'], ['api-session/removed', 'session-side']])
  is('projcache root cleaned', !(await exists(join(f.projCacheDir, 'session-abc.json'))))
  is('projcache side cleaned', !(await exists(join(f.projCacheDir, 'session-side.json'))))
  eq('meta pruned', (await readSessionMeta(f.ctx)).sessions, {})
  await rm(f.base, { recursive: true, force: true })
}

// 3. Active & resident refusals + DSH 0.4 `{ sessionIds }` stop payload + release before deleteSession
{
  const f = await fixture()
  process.env.DSH_HOME = f.home
  f.setActive(['session-abc'])
  f.setResident(['session-abc'])

  let refusedCode = ''
  try {
    await purgeSession(f.ctx, 'session-abc', { force: false, stopActivity: false })
  } catch (err) {
    refusedCode = err.code
  }
  eq('active refused before mutation', refusedCode, 'SESSION_ACTIVE')
  eq('refused does not call deleteSession', f.deletedCalls, [])

  const report = await purgeSession(f.ctx, 'session-abc', { force: true, stopActivity: true })
  eq('stop uses DSH 0.4 sessionIds array', f.stoppedPayloads, [{ sessionIds: ['session-abc'] }])
  eq('stopped flag true', report.stopped, true)
  eq('released flag true', report.released, true)
  eq('deleted after release', report.deleted, ['session-abc'])
  await rm(f.base, { recursive: true, force: true })
}

// 4. Subagent with living parent is refused before mutating
{
  const f = await fixture([
    { header: { id: 'sub-child', origin: 'subagent', parentSession: 'session-abc' }, sizeBytes: 10 },
  ])
  process.env.DSH_HOME = f.home
  let code = ''
  try {
    await purgeSession(f.ctx, 'sub-child', { force: true, stopActivity: true })
  } catch (err) {
    code = err.code
  }
  eq('subagent refused', code, 'SUBAGENT_DELETE_FORBIDDEN')
  eq('subagent refused does not invoke deleteSession', f.deletedCalls, [])
  await rm(f.base, { recursive: true, force: true })
}

// 5. Partial native failure cleans ONLY deleted members and reports remaining
{
  const f = await fixture([
    { header: { id: 'session-side', origin: 'side', parentSession: 'session-abc' }, sizeBytes: 40 },
  ])
  process.env.DSH_HOME = f.home
  f.setDeleteImpl(async () => {
    const err = new Error('disk full')
    err.name = 'WorkspaceSessionDeleteFailedError'
    err.remainingSessionIds = ['session-abc']
    throw err
  })

  const report = await purgeSession(f.ctx, 'session-abc', {})
  eq('partial flag true', report.partial, true)
  eq('partial deleted only side', report.deleted, ['session-side'])
  eq('partial failed has root', report.failed.map((x) => x.id), ['session-abc'])
  is('partial cleaned deleted side projcache', !(await exists(join(f.projCacheDir, 'session-side.json'))))
  is('partial kept failed root projcache', await exists(join(f.projCacheDir, 'session-abc.json')))
  eq('partial broadcasts only deleted', f.emitted, [['api-session/removed', 'session-side']])
  await rm(f.base, { recursive: true, force: true })
}

// 6. Native error mapping (SessionAlreadyOwnedError & missing deleteSession)
{
  const f = await fixture()
  process.env.DSH_HOME = f.home
  f.setDeleteImpl(async () => {
    const err = new Error('owned by another process')
    err.name = 'SessionAlreadyOwnedError'
    throw err
  })
  let busyCode = ''
  try { await purgeSession(f.ctx, 'session-abc', {}) } catch (err) { busyCode = err.code }
  eq('SessionAlreadyOwnedError maps to SESSION_BUSY', busyCode, 'SESSION_BUSY')

  f.setRegistryMissing()
  let unsupportedCode = ''
  try { await purgeSession(f.ctx, 'session-abc', {}) } catch (err) { unsupportedCode = err.code }
  eq('missing deleteSession maps to DELETE_UNSUPPORTED', unsupportedCode, 'DELETE_UNSUPPORTED')
  await rm(f.base, { recursive: true, force: true })
}

// 7. Deep descendant chain (>8 levels) and cycle safety match DSH native collectDeletionSet
{
  const deepRows = [{ header: { id: 'n0' } }]
  for (let i = 1; i <= 12; i += 1) {
    deepRows.push({ header: { id: `n${i}`, origin: i % 2 === 0 ? 'side' : 'subagent', parentSession: `n${i - 1}` } })
  }
  // Introduce a cycle back to root to ensure seen-set terminates cleanly.
  deepRows.push({ header: { id: 'n0', origin: 'subagent', parentSession: 'n12' } })
  const found = collectDescendants(deepRows, 'n0')
  eq('deep cascade reaches level 12 without depth cap', found.length, 12)
  eq('deep cascade last descendant is n12', found.at(-1), 'n12')
}

// 8. Activity waterfall error fails closed with ACTIVITY_CHECK_FAILED before any mutation
{
  const f = await fixture()
  process.env.DSH_HOME = f.home
  f.ctx.waterfall = async () => { throw new Error('activity probe crashed') }
  let code = ''
  try {
    await purgeSession(f.ctx, 'session-abc', { force: true, stopActivity: false })
  } catch (err) {
    code = err.code
  }
  eq('activity error fails closed with ACTIVITY_CHECK_FAILED', code, 'ACTIVITY_CHECK_FAILED')
  eq('activity error never invokes deleteSession', f.deletedCalls, [])
  await rm(f.base, { recursive: true, force: true })
}

if (prevHome === undefined) delete process.env.DSH_HOME
else process.env.DSH_HOME = prevHome

if (fail.length) { console.error('FAIL'); for (const f of fail) console.error(' - ' + f); process.exit(1) }
console.log('integration assertions passed')
