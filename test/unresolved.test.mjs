import { purgeSession } from '../index.js'
import { mkdtemp, mkdir, writeFile, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const fail = []
const eq = (name, got, want) => {
  if (JSON.stringify(got) !== JSON.stringify(want)) fail.push(`${name}: got ${JSON.stringify(got)} want ${JSON.stringify(want)}`)
}
const is = (name, cond) => { if (!cond) fail.push(name) }

/**
 * A stored session whose directory is absent from disk. Before the fix this
 * fell through to the metadata cleanup and answered 200 with `cleaned: [id]`
 * while nothing had been removed — a hidden row with its log possibly still
 * reachable. It must now refuse.
 */
const base = await mkdtemp(join(tmpdir(), 'dsh-purge-unresolved-'))
const root = join(base, 'sessions')
await mkdir(join(root, '--project--'), { recursive: true })
// Deliberately do NOT create the session directory.
await writeFile(join(base, 'marker'), 'x')

const header = { id: 'session-ghost', cwd: '/project' }
const ctx = {
  get(name) {
    if (name === 'sessions') return { get: () => undefined, list: () => [] }
    if (name === 'sessionPersistence') {
      return {
        root,
        list: async () => [{ header }],
        stat: async () => undefined,
        locate: () => ({ path: join(root, '--project--', 'session-ghost', 'session.v4.jsonl.zstd') }),
      }
    }
    if (name === 'workspaceRegistry') {
      return {
        // Pretend the id is archived + pinned + a member: the old code would
        // have reported all of that as "cleaned" and returned success.
        archivedSessionIds: ['session-ghost'],
        pinnedSessionIds: ['session-ghost'],
        unpinSession: async () => {},
        unarchiveSession: async () => {},
        list: () => [{ record: { sessionIds: ['session-ghost'] }, detachSession: async () => {} }],
      }
    }
    return undefined
  },
  emit: () => {},
  logger: { warn() {}, info() {}, error() {}, debug() {} },
  waterfall: async () => [],
  parallel: async () => {},
  effect: (fn) => fn(),
}

let code
let report
try {
  report = await purgeSession(ctx, 'session-ghost', { force: false, stopActivity: false, includeDescendants: true })
} catch (error) {
  code = error.code
}
eq('unresolved refused', code, 'ARTIFACT_NOT_RESOLVED')
is('unresolved did not report success', report === undefined)

await rm(base, { recursive: true, force: true })

if (fail.length) { console.error('FAIL'); for (const f of fail) console.error(' - ' + f); process.exit(1) }
console.log('unresolved-artifact assertion passed')
