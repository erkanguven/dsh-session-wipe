import {
  apply,
  ROUTE_PATH,
  readSessionMeta,
  writeSessionMeta,
  searchSessionsContent,
  exportSessionMarkdown,
  sessionMetaPath,
  scanZstdFrames,
  foldForSearch,
} from '../index.js'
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
const dirV4 = join(bucket, 'session-v4-real')
const dirPlain = join(bucket, 'session-plain')
const dirSub = join(bucket, 'session-sub')
await mkdir(dirV4, { recursive: true })
await mkdir(dirPlain, { recursive: true })
await mkdir(dirSub, { recursive: true })

// Real DSH v4 multi-frame concatenated zstd log:
// - Frame 1: session header (`type: "session"`, `version: 4`, no `title`)
// - Frame 2: injected runtime context (`user/message`, `source.kind: "context"`) -> MUST NOT match search/export
// - Frame 3: real human prompt (`user/message`, `source.kind: "user"`, `data.content` blocks, Turkish `İçerik` / `İSTANBUL`)
// - Frame 4: real assistant turn step 1 (`assistant/message`, `data.message.content` with `reasoning`, `text`, `tool-call`)
// - Frame 5: `tool/call` (duplicate callId) + `tool/result` (MUST NOT match search/export) + step 2 assistant text
// - Trailing torn frame bytes simulating an active session mid-write -> MUST be tolerated
const frame1 = zstdCompressSync(Buffer.from(
  JSON.stringify({ type: 'session', version: 4, id: 'session-v4-real', cwd: '/workspace', createdAt: 1700000000000 }) + '\n',
  'utf8',
))
const frame2 = zstdCompressSync(Buffer.from(
  [
    JSON.stringify({
      type: 'system/message',
      seq: 1,
      time: 1700000001000,
      data: { message: { role: 'system', content: [{ type: 'text', text: 'secret_system_prompt_xyz' }] } },
    }),
    JSON.stringify({
      type: 'user/message',
      seq: 2,
      time: 1700000002000,
      data: { source: { kind: 'runtime-context' }, content: [{ type: 'text', text: 'injected_context_noise_xyz' }] },
    }),
  ].join('\n') + '\n',
  'utf8',
))
const frame3 = zstdCompressSync(Buffer.from(
  JSON.stringify({
    type: 'user/message',
    seq: 3,
    time: 1700000003000,
    data: {
      source: { kind: 'user' },
      content: [{ type: 'text', text: 'İçerik araması için dsh_sessions hacmini İSTANBUL sunucusunda nasıl ayıralım?' }],
    },
  }) + '\n',
  'utf8',
))
const frame4 = zstdCompressSync(Buffer.from(
  JSON.stringify({
    type: 'assistant/message',
    seq: 4,
    time: 1700000004000,
    data: {
      message: {
        role: 'assistant',
        content: [
          { type: 'reasoning', text: 'internal_secret_reasoning_token_xyz' },
          { type: 'text', text: 'Mount dsh_sessions at /home/node/.dsh/sessions so container resets keep history.' },
          { type: 'tool-call', id: 'call_1', name: 'run_command', arguments: '{"command":"ls"}' },
        ],
      },
    },
  }) + '\n',
  'utf8',
))
const frame5 = zstdCompressSync(Buffer.from(
  [
    JSON.stringify({
      type: 'tool/call',
      seq: 5,
      time: 1700000005000,
      data: { callId: 'call_1', name: 'run_command', arguments: '{"command":"ls"}' },
    }),
    JSON.stringify({
      type: 'tool/result',
      seq: 6,
      time: 1700000006000,
      data: { message: { toolCallId: 'call_1', content: [{ type: 'text', text: 'tool_result_noise_xyz' }] } },
    }),
    JSON.stringify({
      type: 'assistant/message',
      seq: 7,
      time: 1700000007000,
      data: {
        message: {
          role: 'assistant',
          content: [{ type: 'text', text: 'Verified volume mount and backup policy.' }],
        },
      },
    }),
  ].join('\n') + '\n',
  'utf8',
))
const tornTail = frame5.subarray(0, Math.max(6, frame5.length - 5))
const multiFrameLog = Buffer.concat([frame1, frame2, frame3, frame4, frame5, tornTail])

// Legacy plain JSONL log
const logPlain = [
  JSON.stringify({ type: 'session/header', id: 'session-plain', title: 'Mobile CSS Tweaks', cwd: '/workspace', createdAt: 1700000005000 }),
  JSON.stringify({ type: 'message', role: 'user', content: 'Add safe-area-inset-bottom padding for iOS Safari.' }),
  JSON.stringify({ type: 'message', role: 'assistant', content: 'Done, added env(safe-area-inset-bottom) to the sticky action bar.' }),
].join('\n') + '\n'

// Real DSH subagent header uses `parentSession` + `origin: 'subagent'`
const subFrame1 = zstdCompressSync(Buffer.from(
  JSON.stringify({ type: 'session', version: 4, id: 'session-sub', origin: 'subagent', parentSession: 'session-v4-real', cwd: '/workspace' }) + '\n',
  'utf8',
))
const subFrame2 = zstdCompressSync(Buffer.from(
  JSON.stringify({
    type: 'user/message',
    seq: 1,
    time: 1700000008000,
    data: { source: { kind: 'user' }, content: [{ type: 'text', text: 'dsh_sessions subagent only phrase' }] },
  }) + '\n',
  'utf8',
))

await writeFile(join(dirV4, 'session.v4.jsonl.zstd'), multiFrameLog)
await writeFile(join(dirPlain, 'session.v4.jsonl'), logPlain, 'utf8')
await writeFile(join(dirSub, 'session.v4.jsonl.zstd'), Buffer.concat([subFrame1, subFrame2]))

// Live in-memory session (not written to disk yet)
const liveEvents = [
  { type: 'user/message', seq: 1, time: 1700000010000, data: { source: { kind: 'user' }, content: [{ type: 'text', text: 'Live memory search token zeppelin_live' }] } },
  { type: 'assistant/message', seq: 2, time: 1700000011000, data: { message: { content: [{ type: 'text', text: 'Answered live in memory.' }] } } },
]

// Virtual persistence-only session (no disk file, readable via `persistence.open(id, 'read')`)
const openFallbackEvents = [
  { type: 'user/message', seq: 1, time: 1700000012000, data: { source: { kind: 'user' }, content: [{ type: 'text', text: 'Open handle fallback token quasar_handle' }] } },
]

let locateSawHeaderObject = false
let openClosed = false
const persistence = {
  root,
  list: async () => [
    { header: { id: 'session-v4-real', cwd: '/workspace', createdAt: 1700000000000 }, sizeBytes: multiFrameLog.length },
    { header: { id: 'session-plain', cwd: '/workspace', createdAt: 1700000005000 }, sizeBytes: 100 },
    { header: { id: 'session-sub', origin: 'subagent', parentSession: 'session-v4-real', cwd: '/workspace', createdAt: 1700000008000 }, sizeBytes: 50 },
    { header: { id: 'session-live', cwd: '/workspace', createdAt: 1700000010000 }, sizeBytes: 0 },
    { header: { id: 'session-virtual', cwd: '/workspace', createdAt: 1700000012000 }, sizeBytes: 0 },
  ],
  stat: async (id) => {
    if (id === 'session-v4-real') return { header: { id, cwd: '/workspace', createdAt: 1700000000000 } }
    if (id === 'session-live') return { header: { id, cwd: '/workspace', createdAt: 1700000010000 } }
    if (id === 'session-virtual') return { header: { id, cwd: '/workspace', createdAt: 1700000012000 } }
    return undefined
  },
  // Real DSH `locate(header)` expects a header object, NOT a string id!
  locate: (header) => {
    if (typeof header !== 'object' || header === null) throw new TypeError('expected header object')
    locateSawHeaderObject = true
    if (header.id === 'session-v4-real') return { path: join(dirV4, 'session.v4.jsonl.zstd') }
    if (header.id === 'session-plain') return { path: join(dirPlain, 'session.v4.jsonl') }
    if (header.id === 'session-sub') return { path: join(dirSub, 'session.v4.jsonl.zstd') }
    return undefined
  },
  open: async (id, accessMode) => {
    if (id !== 'session-virtual' || accessMode !== 'read') throw new Error('ENOENT')
    return {
      header: { id: 'session-virtual', cwd: '/workspace', createdAt: 1700000012000 },
      read: async () => ({ events: openFallbackEvents }),
      close: async () => { openClosed = true },
    }
  },
}

let route
const ctx = {
  get(name) {
    if (name === 'sessions') {
      return {
        get: (id) => (id === 'session-live'
          ? { header: { id, cwd: '/workspace', createdAt: 1700000010000 }, snapshotEvents: () => liveEvents }
          : undefined),
      }
    }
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
  // 0. Multi-frame zstd scanner detects all 5 complete frames + torn tail
  const scanned = scanZstdFrames(multiFrameLog)
  eq('scanZstdFrames finds 5 complete frames', scanned.frames.length, 5)
  is('scanZstdFrames reports torn trailing frame', scanned.tornStart !== null)
  eq('foldForSearch handles Turkish İ', foldForSearch('İçerik İSTANBUL'), 'içerik istanbul')

  // 1. Metadata lives inside sessions root
  is('meta path inside sessions root', sessionMetaPath(ctx).startsWith(root))
  eq('initial meta empty', (await readSessionMeta(ctx)).sessions, {})

  const set1 = await post({
    action: 'set-meta',
    sessionId: 'session-v4-real',
    pinned: true,
    tags: [' Docker ', 'docker', 'İnfra', 'infra', ''],
    note: '  Main volume architecture  ',
  })
  eq('set-meta status', set1.status, 200)
  eq('set-meta pinned', set1.payload.data.meta.pinned, true)
  eq('set-meta deduped tags (incl Turkish İ)', set1.payload.data.meta.tags, ['Docker', 'İnfra'])
  eq('set-meta trimmed note', set1.payload.data.meta.note, 'Main volume architecture')

  const gotMeta = await post({ action: 'get-meta' })
  eq('get-meta status', gotMeta.status, 200)
  eq('get-meta has v4', gotMeta.payload.data.sessions['session-v4-real'].pinned, true)

  const cleared = await writeSessionMeta(ctx, 'session-v4-real', { pinned: false, tags: [], note: '' })
  eq('cleared entry is null', cleared.meta, null)
  eq('cleared map empty', (await readSessionMeta(ctx)).sessions, {})

  // 2. Full-text search across real multi-frame DSH v4 zstd log (with torn tail)
  const search1 = await post({ action: 'search', query: 'dsh_sessions' })
  eq('search status', search1.status, 200)
  is('locate received header object', locateSawHeaderObject)
  eq('search matches only top-level v4 (subagent excluded)', search1.payload.data.matches.map((m) => m.sessionId), ['session-v4-real'])
  is('search found matches across frames 3 and 4 (>=2)', search1.payload.data.matches[0].matchCount >= 2)
  is('search snippet contains needle', search1.payload.data.matches[0].snippet.toLowerCase().includes('dsh_sessions'))

  // Matches text in frame 5 (last complete frame before torn tail)
  const searchFrame5 = await searchSessionsContent(ctx, 'backup policy')
  eq('search reads later zstd frames', searchFrame5.matches.map((m) => m.sessionId), ['session-v4-real'])

  // Turkish case-folding (`içerik` / `istanbul` matches `İçerik` / `İSTANBUL`)
  const searchTurkish = await searchSessionsContent(ctx, 'istanbul')
  eq('Turkish İ/i search matches', searchTurkish.matches.map((m) => m.sessionId), ['session-v4-real'])
  is('Turkish snippet aligned', searchTurkish.matches[0].snippet.includes('İSTANBUL'))

  // Excluded noise: reasoning, system prompt, injected runtime context, tool results
  eq('reasoning excluded', (await searchSessionsContent(ctx, 'internal_secret_reasoning_token_xyz')).matches.length, 0)
  eq('system prompt excluded', (await searchSessionsContent(ctx, 'secret_system_prompt_xyz')).matches.length, 0)
  eq('injected context excluded', (await searchSessionsContent(ctx, 'injected_context_noise_xyz')).matches.length, 0)
  eq('tool result excluded', (await searchSessionsContent(ctx, 'tool_result_noise_xyz')).matches.length, 0)

  // Legacy plain jsonl log
  const searchPlain = await searchSessionsContent(ctx, 'safe-area-inset-bottom')
  eq('plain jsonl search matched', searchPlain.matches.map((m) => m.sessionId), ['session-plain'])

  // Live in-memory session & persistence.open fallback
  const searchLive = await searchSessionsContent(ctx, 'zeppelin_live')
  eq('live session search matched', searchLive.matches.map((m) => m.sessionId), ['session-live'])

  const searchVirtual = await searchSessionsContent(ctx, 'quasar_handle')
  eq('persistence.open fallback matched', searchVirtual.matches.map((m) => m.sessionId), ['session-virtual'])
  is('persistence.open handle was closed', openClosed)

  // 3. Markdown export on real multi-frame DSH v4 log
  const exp = await post({ action: 'export', sessionId: 'session-v4-real', title: 'Docker Volume Plan' })
  eq('export status', exp.status, 200)
  eq('export filename', exp.payload.data.filename, 'docker-volume-plan.md')
  // Consecutive assistant steps (frame 4 + frame 5) merged into 1 assistant turn -> 1 user + 1 assistant = 2
  eq('export turnCount', exp.payload.data.turnCount, 2)
  is('export has client title heading', exp.payload.data.markdown.includes('# Docker Volume Plan'))
  is('export has date from event.time', exp.payload.data.markdown.includes('- **Date:** 2023-11-14'))
  is('export has user text', exp.payload.data.markdown.includes('İSTANBUL'))
  is('export has assistant step 1 and step 2 text',
    exp.payload.data.markdown.includes('Mount dsh_sessions') && exp.payload.data.markdown.includes('Verified volume mount'))
  // Tool call deduped by callId (`run_command` appears once, not twice)
  eq('export dedupes tool call', exp.payload.data.markdown.match(/`run_command`/g)?.length, 1)
  is('export omits reasoning', !exp.payload.data.markdown.includes('internal_secret_reasoning'))
  is('export omits injected context', !exp.payload.data.markdown.includes('injected_context_noise'))
  is('export omits tool results', !exp.payload.data.markdown.includes('tool_result_noise'))

  const expMissing = await post({ action: 'export', sessionId: 'session-does-not-exist' })
  eq('export missing status', expMissing.status, 404)
  eq('export missing code', expMissing.payload.error.code, 'SESSION_NOT_FOUND')

  // Verify meta file exists on disk after write
  await writeSessionMeta(ctx, 'session-plain', { pinned: true })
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
