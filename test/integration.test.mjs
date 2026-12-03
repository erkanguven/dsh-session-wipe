import { purgeSession } from '../index.js'
import { mkdtemp, mkdir, writeFile, readdir, symlink, rm, open, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { platform } from 'node:process'

const fail = []
const eq = (name, got, want) => {
  if (JSON.stringify(got) !== JSON.stringify(want)) fail.push(`${name}: got ${JSON.stringify(got)} want ${JSON.stringify(want)}`)
}
const is = (name, cond) => { if (!cond) fail.push(name) }

/** Build an isolated session root with one real session directory. */
async function fixture() {
  const base = await mkdtemp(join(tmpdir(), 'dsh-purge-test-'))
  const root = join(base, 'sessions')
  const project = join(root, '--project--')
  const sessionDir = join(project, 'session-abc')
  await mkdir(sessionDir, { recursive: true })
  await writeFile(join(sessionDir, 'session.v4.jsonl.zstd'), 'fake-log')

  const header = { id: 'session-abc', cwd: '/project' }
  const persistence = {
    root,
    list: async () => [{ header, sizeBytes: 9 }],
    stat: async () => undefined,
    locate: () => ({ path: join(sessionDir, 'session.v4.jsonl.zstd') }),
  }

  const emitted = []
  const ctx = {
    get(name) {
      if (name === 'sessions') return { get: () => undefined, list: () => [] }
      if (name === 'sessionPersistence') return persistence
      if (name === 'workspaceRegistry') return undefined
      return undefined
    },
    emit: (event, id) => emitted.push([event, id]),
    logger: { warn() {}, info() {}, error() {}, debug() {} },
    waterfall: async () => [],
    parallel: async () => {},
    effect: (fn) => fn(),
  }
  return { base, root, project, sessionDir, ctx, emitted, persistence, header }
}

const OPTS = { force: false, stopActivity: false, includeDescendants: true }
const exists = async (path) => { try { await stat(path); return true } catch { return false } }

// 1. Happy path: quarantined, purged, and broadcast exactly once.
{
  const f = await fixture()
  const report = await purgeSession(f.ctx, 'session-abc', OPTS)
  eq('happy deleted', report.deleted, ['session-abc'])
  eq('happy partial', report.partial, false)
  eq('happy emitted once', f.emitted, [['api-session/removed', 'session-abc']])
  eq('happy no quarantine left', (await readdir(f.project)).filter((n) => n.startsWith('.')), [])
  await rm(f.base, { recursive: true, force: true })
}

// 2. Quarantine rollback: a root + a live subagent directory. Holding the
//    subagent's log open makes its rename fail on Windows; the already-moved
//    root must be restored to its original name with its log intact.
if (platform === 'win32') {
  const f = await fixture()
  const childDir = join(f.project, 'session-child')
  await mkdir(childDir, { recursive: true })
  await writeFile(join(childDir, 'session.v4.jsonl.zstd'), 'child-log')
  f.persistence.list = async () => [
    { header: f.header },
    { header: { id: 'session-child', origin: 'subagent', parentSession: 'session-abc', cwd: '/project' } },
  ]

  const held = await open(join(childDir, 'session.v4.jsonl.zstd'), 'r+')
  let code
  try {
    await purgeSession(f.ctx, 'session-abc', OPTS)
  } catch (error) {
    code = error.code
  } finally {
    await held.close()
  }
  eq('rollback code', code, 'ARTIFACT_BUSY')
  is('root restored', await exists(join(f.sessionDir, 'session.v4.jsonl.zstd')))
  eq('root log intact', (await readdir(f.project)).filter((n) => n.startsWith('.')).length, 0)
  await rm(f.base, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
} else {
  console.log('rollback: skipped (open-handle rename semantics differ on POSIX)')
}

// 3. A linked (junction/symlink) session directory is never followed, and the
//    linked target's contents survive. Windows needs 'junction' (no elevation).
{
  const f = await fixture()
  const outside = join(f.base, 'outside')
  await mkdir(outside, { recursive: true })
  await writeFile(join(outside, 'keep.txt'), 'keep')
  await rm(f.sessionDir, { recursive: true, force: true })
  await symlink(outside, f.sessionDir, platform === 'win32' ? 'junction' : 'dir')

  let code
  try {
    await purgeSession(f.ctx, 'session-abc', OPTS)
  } catch (error) {
    code = error.code
  }
  is('link refused', code === 'SESSION_NOT_FOUND' || code === 'ARTIFACT_OUTSIDE_ROOT' || code === 'ARTIFACT_SYMLINK')
  is('linked target preserved', (await readdir(outside)).includes('keep.txt'))
  await rm(f.base, { recursive: true, force: true })
}

if (fail.length) { console.error('FAIL'); for (const f of fail) console.error(' - ' + f); process.exit(1) }
console.log('integration assertions passed')
