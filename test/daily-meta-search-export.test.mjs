import { apply, ROUTE_PATH, readSessionMeta, writeSessionMeta, searchSessionsContent, exportSessionMarkdown, sessionMetaPath } from '../index.js'
import { mkdtemp, mkdir, writeFile, rm, access } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { zstdCompressSync } from 'node:zlib'

const fail = []
const eq = (name, got, want) => {
  if (JSON.stringify(got) !== JSON.stringify(want)) {
    fail.push(`${name}: got ${JSON.stringify(got)} want ${JSON.stringify(want)}`)
  }
}
const is = (name, cond) => { if (!cond) fail.push(name) }

const base = await mkdtemp(join(tmpdir(), 'dsh-wipe-daily-'))
const root = join(base, 'sessions')
const bucket = join(root, '--workspace--')
const dirA = join(bucket, 'session-alpha')
const dirB = join(bucket, 'session-beta')
const dirSub = join(bucket, 'session-sub')
await mkdir(dirA, { recursive: true })
await mkdir(dirB, { recursive: true })
await mkdir(dirSub, { recursive: true })

const logA = [
  JSON.stringify({ type: 'session/header', id: 'session-alpha', title: 'Docker Volume Plan', cwd: '/workspace', createdAt: 1700000000000 }),
  JSON.stringify({ type: 'message', role: 'user', content: 'How should we split dsh_sessions volume?' }),
  JSON.stringify({
    type: 'message',
    role: 'assistant',
    content: [
      { type: 'thinking', text: 'internal secret reasoning token xyz' },
      { type: 'text', text: 'Mount dsh_sessions at /home/node/.dsh/sessions so resets keep history.' },
      { type: 'tool_use', name: 'run_command' },
    ],
  }),
].join('\n') + '\n'

const logB = [
  JSON.stringify({ type: 'session/header', id: 'session-beta', title: 'Mobile CSS Tweaks', cwd: '/workspace', createdAt: 1700000005000 }),
  JSON.stringify({ type: 'message', role: 'user', content: 'Add safe-area-inset-bottom padding for iOS Safari.' }),
  JSON.stringify({ type: 'message', role: 'assistant', content: 'Done, added env(safe-area-inset-bottom) to the sticky action bar.' }),
].join('\n') + '\n'

const logSub = [
  JSON.stringify({ type: 'session/header', id: 'session-sub', parentId: 'session-alpha', cwd: '/workspace' }),
  JSON.stringify({ type: 'message', role: 'user', content: 'dsh_sessions subagent text' }),
].join('\n') + '\n'

await writeFile(join(dirA, 'session.v4.jsonl.zstd'), zstdCompressSync(Buffer.from(logA, 'utf8')))
await writeFile(join(dirB, 'session.v4.jsonl'), logB, 'utf8')
await writeFile(join(dirSub, 'session.v4.jsonl.zstd'), zstdCompressSync(Buffer.from(logSub, 'utf8')))

const persistence = {
  root,
  list: async () => [
    { header: { id: 'session-alpha', cwd: '/workspace', updatedAt: 2000 }, sizeBytes: 100 },
    { header: { id: 'session-beta', cwd: '/workspace', updatedAt: 3000 }, sizeBytes: 100 },
    { header: { id: 'session-sub', parentId: 'session-alpha', cwd: '/workspace', updatedAt: 4000 }, sizeBytes: 50 },
  ],
  locate: (id) => {
    if (id === 'session-alpha') return { path: join(dirA, 'session.v4.jsonl.zstd') }
    if (id === 'session-beta') return { path: join(dirB, 'session.v4.jsonl') }
    if (id === 'session-sub') return { path: join(dirSub, 'session.v4.jsonl.zstd') }
    return undefined
  },
}

let route
const ctx = {
  get(name) {
    if (name === 'sessions') return { get: () => undefined }
    if (name === 'sessionPersistence') return persistence
    return undefined
  },
  emit: () => {},
  logger: { warn() {}, info() {}, error() {}, debug() {} },
  effect: (fn) => fn(),
  connection: { fetch: { register: (value) => { route = value; return () => {} } } },
}
apply(ctx)

async function post(body) {
  const req = new Request(`http://127.0.0.1${ROUTE_PATH}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  const res = await route.fetch(req)
  return { status: res.status, payload: await res.json() }
}

try {
  // 1. Metadata lives inside sessions root
  is('meta path inside sessions root', sessionMetaPath(ctx).startsWith(root))
  eq('initial meta empty', (await readSessionMeta(ctx)).sessions, {})

  const set1 = await post({
    action: 'set-meta',
    sessionId: 'session-alpha',
    pinned: true,
    tags: [' Docker ', 'docker', 'infra', ''],
    note: '  Main volume architecture  ',
  })
  eq('set-meta status', set1.status, 200)
  eq('set-meta pinned', set1.payload.data.meta.pinned, true)
  eq('set-meta deduped tags', set1.payload.data.meta.tags, ['Docker', 'infra'])
  eq('set-meta trimmed note', set1.payload.data.meta.note, 'Main volume architecture')

  const gotMeta = await post({ action: 'get-meta' })
  eq('get-meta status', gotMeta.status, 200)
  eq('get-meta has alpha', gotMeta.payload.data.sessions['session-alpha'].pinned, true)

  // Clearing all fields prunes the entry
  const cleared = await writeSessionMeta(ctx, 'session-alpha', { pinned: false, tags: [], note: '' })
  eq('cleared entry is null', cleared.meta, null)
  eq('cleared map empty', (await readSessionMeta(ctx)).sessions, {})

  // 2. Full-text search across zstd and plain logs (excludes subagents and thinking blocks)
  const search1 = await post({ action: 'search', query: 'dsh_sessions' })
  eq('search status', search1.status, 200)
  eq('search match count (subagent excluded)', search1.payload.data.matches.length, 1)
  eq('search matched session-alpha', search1.payload.data.matches[0].sessionId, 'session-alpha')
  is('search count >= 2', search1.payload.data.matches[0].matchCount >= 2)
  is('search snippet contains needle', search1.payload.data.matches[0].snippet.toLowerCase().includes('dsh_sessions'))

  const searchThinking = await searchSessionsContent(ctx, 'internal secret reasoning token xyz')
  eq('thinking block excluded from search', searchThinking.matches.length, 0)

  const searchPlain = await searchSessionsContent(ctx, 'safe-area-inset-bottom')
  eq('plain jsonl search matched beta', searchPlain.matches.map((m) => m.sessionId), ['session-beta'])

  // 3. Markdown export
  const exp = await post({ action: 'export', sessionId: 'session-alpha' })
  eq('export status', exp.status, 200)
  eq('export filename', exp.payload.data.filename, 'docker-volume-plan.md')
  eq('export turnCount', exp.payload.data.turnCount, 2)
  is('export has heading', exp.payload.data.markdown.includes('# Docker Volume Plan'))
  is('export has user turn', exp.payload.data.markdown.includes('## User'))
  is('export has assistant turn', exp.payload.data.markdown.includes('## Assistant'))
  is('export has tool summary', exp.payload.data.markdown.includes('`run_command`'))
  is('export omits thinking', !exp.payload.data.markdown.includes('internal secret reasoning'))

  const expMissing = await post({ action: 'export', sessionId: 'session-does-not-exist' })
  eq('export missing status', expMissing.status, 404)
  eq('export missing code', expMissing.payload.error.code, 'SESSION_NOT_FOUND')

  // Verify meta file exists on disk after write
  await writeSessionMeta(ctx, 'session-beta', { pinned: true })
  await access(sessionMetaPath(ctx))
} finally {
  await rm(base, { recursive: true, force: true })
}

if (fail.length) {
  console.error('FAIL')
  for (const f of fail) console.error(' - ' + f)
  process.exit(1)
}
console.log('all daily meta, search, and export assertions passed')
