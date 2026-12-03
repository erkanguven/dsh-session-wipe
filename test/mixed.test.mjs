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
 * A mixed tree: the root session has a real directory, one subagent does not.
 * The root must be deleted, and the unresolved subagent must be reported as a
 * failure with its accounting left alone — never silently "cleaned".
 */
const base = await mkdtemp(join(tmpdir(), 'dsh-purge-mixed-'))
const root = join(base, 'sessions')
const project = join(root, '--project--')
const rootDir = join(project, 'session-root')
await mkdir(rootDir, { recursive: true })
await writeFile(join(rootDir, 'session.v4.jsonl.zstd'), 'root-log')
// session-orphan is listed but has no directory on disk.

const rootHeader = { id: 'session-root', cwd: '/project' }
const orphanHeader = { id: 'session-orphan', origin: 'subagent', parentSession: 'session-root', cwd: '/project' }

const touched = []
const registry = {
  archivedSessionIds: [],
  pinnedSessionIds: [],
  unpinSession: async () => {},
  unarchiveSession: async () => {},
  list: () => [{
    record: { sessionIds: ['session-root', 'session-orphan'] },
    detachSession: async (id) => { touched.push(id) },
  }],
}

const ctx = {
  get(name) {
    if (name === 'sessions') return { get: () => undefined, list: () => [] }
    if (name === 'sessionPersistence') {
      return {
        root,
        list: async () => [{ header: rootHeader }, { header: orphanHeader }],
        stat: async () => undefined,
        locate: (header) => ({ path: join(project, header.id, 'session.v4.jsonl.zstd') }),
      }
    }
    if (name === 'workspaceRegistry') return registry
    return undefined
  },
  emit: () => {},
  logger: { warn() {}, info() {}, error() {}, debug() {} },
  waterfall: async () => [],
  parallel: async () => {},
  effect: (fn) => fn(),
}

const report = await purgeSession(ctx, 'session-root', { force: false, stopActivity: false, includeDescendants: true })

eq('mixed deleted root', report.deleted, ['session-root'])
eq('mixed partial', report.partial, true)
eq('mixed failed orphan', report.failed.map((item) => item.id), ['session-orphan'])
is('mixed warned', report.warnings.some((w) => w.code === 'ARTIFACT_UNRESOLVED'))
is('mixed orphan accounting untouched', !touched.includes('session-orphan'))
is('mixed root detached', touched.includes('session-root'))

await rm(base, { recursive: true, force: true })

if (fail.length) { console.error('FAIL'); for (const f of fail) console.error(' - ' + f); process.exit(1) }
console.log('mixed-tree assertion passed')
