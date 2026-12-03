import { purgeSession } from '../index.js'
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const fail = []
const eq = (name, got, want) => {
  if (JSON.stringify(got) !== JSON.stringify(want)) fail.push(`${name}: got ${JSON.stringify(got)} want ${JSON.stringify(want)}`)
}
const is = (name, cond) => { if (!cond) fail.push(name) }

/**
 * A subagent that exists only in the backend's pending map (revision `memory:`).
 * It must be refused as SESSION_PENDING, naming that id — not reported as an
 * ARTIFACT_UNRESOLVED partial success.
 */
const base = await mkdtemp(join(tmpdir(), 'dsh-purge-pending-'))
const root = join(base, 'sessions')
const project = join(root, '--project--')
const rootDir = join(project, 'session-root')
await mkdir(rootDir, { recursive: true })
await writeFile(join(rootDir, 'session.v4.jsonl.zstd'), 'root-log')

const rootHeader = { id: 'session-root', cwd: '/project' }
const childHeader = { id: 'session-child', origin: 'subagent', parentSession: 'session-root', cwd: '/project' }

const touched = []
const ctx = {
  get(name) {
    if (name === 'sessions') return { get: () => undefined, list: () => [] }
    if (name === 'sessionPersistence') {
      return {
        root,
        list: async () => [{ header: rootHeader }, { header: childHeader }],
        stat: async (id) => (id === 'session-child' ? { revision: 'memory:1:7' } : undefined),
        locate: (header) => ({ path: join(project, header.id, 'session.v4.jsonl.zstd') }),
      }
    }
    if (name === 'workspaceRegistry') {
      return {
        archivedSessionIds: [], pinnedSessionIds: [],
        unpinSession: async () => {}, unarchiveSession: async () => {},
        list: () => [{ record: { sessionIds: ['session-root', 'session-child'] }, detachSession: async (id) => { touched.push(id) } }],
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
let details
try {
  await purgeSession(ctx, 'session-root', { force: false, stopActivity: false, includeDescendants: true })
} catch (error) {
  code = error.code
  details = error.details
}
eq('pending refused', code, 'SESSION_PENDING')
eq('pending names the child', details?.sessionIds, ['session-child'])
eq('pending touched nothing', touched, [])

await rm(base, { recursive: true, force: true })

if (fail.length) { console.error('FAIL'); for (const f of fail) console.error(' - ' + f); process.exit(1) }
console.log('subagent-pending assertion passed')
