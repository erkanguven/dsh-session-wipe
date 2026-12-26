import {
  apply,
  ROUTE_PATH,
  readSessionMeta,
  writeSessionMeta,
  searchSessionsContent,
  exportSessionMarkdown,
  sessionMetaPath,
  searchIndexPath,
  scanZstdFrames,
  foldForSearch,
} from '../index.js'
import { mkdtemp, mkdir, writeFile, readFile, rm, access } from 'node:fs/promises'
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
// - Frame 2: system + injected runtime context + compact-checkpoint
// - Frame 3: real human prompt (`user/message`, `source.kind: "user"`, Turkish `İçerik` / `İSTANBUL`)
// - Frame 4: assistant step 1 (`reasoning` + `text` + `tool-call`)
// - Frame 5: `tool/call` (duplicate callId) + `tool/result` + assistant step 2 text
// - Trailing torn frame bytes simulating an active session mid-write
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
    JSON.stringify({
      type: 'user/message',
      seq: 3,
      time: 1700000002500,
      data: { source: { kind: 'compact-checkpoint' }, content: [{ type: 'text', text: 'checkpoint_summary_only_export_xyz' }] },
    }),
  ].join('\n') + '\n',
  'utf8',
))
const frame3 = zstdCompressSync(Buffer.from(
  JSON.stringify({
    type: 'user/message',
    seq: 4,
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
    seq: 5,
    time: 1700000004000,
    data: {
      message: {
        role: 'assistant',
        content: [
          { type: 'reasoning', text: 'internal_secret_reasoning_token_xyz' },
          { type: 'text', text: 'Mount dsh_sessions at /home/node/.dsh/sessions so container resets keep history.' },
          { type: 'tool-call', id: 'call_1', name: 'run_command', arguments: '{"command":"ls -la /home/node/.dsh"}' },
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
      seq: 6,
      time: 1700000005000,
      data: { callId: 'call_1', name: 'run_command', arguments: '{"command":"ls -la /home/node/.dsh"}' },
    }),
    JSON.stringify({
      type: 'tool/result',
      seq: 7,
      time: 1700000006000,
      data: { message: { toolCallId: 'call_1', content: [{ type: 'text', text: 'tool_result_noise_xyz total 12' }] } },
    }),
    JSON.stringify({
      type: 'assistant/message',
      seq: 8,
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
const nativePinned = new Set(['session-plain'])
const pinSyncLog = []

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

const workspaceRegistry = {
  get pinnedSessionIds() { return [...nativePinned] },
}
const workspaceController = {
  pinSession: async ({ sessionId }) => { nativePinned.add(sessionId); pinSyncLog.push(`pin:${sessionId}`) },
  unpinSession: async ({ sessionId }) => { nativePinned.delete(sessionId); pinSyncLog.push(`unpin:${sessionId}`) },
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
    if (name === 'workspaceRegistry') return workspaceRegistry
    if (name === 'workspaceController') return workspaceController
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
  // 0. Multi-frame zstd scanner & Turkish folding
  const scanned = scanZstdFrames(multiFrameLog)
  eq('scanZstdFrames finds 5 complete frames', scanned.frames.length, 5)
  is('scanZstdFrames reports torn trailing frame', scanned.tornStart !== null)
  eq('foldForSearch handles Turkish İ', foldForSearch('İçerik İSTANBUL'), 'içerik istanbul')

  // 1. Metadata + Native DSH Pin Sync + Reserved ID guard
  is('meta path inside sessions root', sessionMetaPath(ctx).startsWith(root))
  is('search index path inside sessions root', searchIndexPath(ctx).startsWith(root))

  // Native sidebar pin on `session-plain` is visible in `get-meta` immediately
  const initMeta = await readSessionMeta(ctx)
  eq('native pin merged into readSessionMeta', initMeta.sessions['session-plain']?.pinned, true)

  // Reserved prototype keys are rejected
  const protoBad = await post({ action: 'set-meta', sessionId: 'constructor', pinned: true })
  eq('reserved id rejected', protoBad.status, 400)
  eq('reserved id code', protoBad.payload.error.code, 'INVALID_SESSION_ID')

  const longNote = 'Long note line 1.\n' + 'x'.repeat(400)
  const set1 = await post({
    action: 'set-meta',
    sessionId: 'session-v4-real',
    pinned: true,
    tags: [' Docker ', 'docker', 'İnfra', 'infra', ''],
    note: longNote,
  })
  eq('set-meta status', set1.status, 200)
  eq('set-meta pinned', set1.payload.data.meta.pinned, true)
  eq('set-meta deduped tags (incl Turkish İ)', set1.payload.data.meta.tags, ['Docker', 'İnfra'])
  eq('set-meta preserves multiline long note (>200 chars)', set1.payload.data.meta.note.length, longNote.length)
  is('pin synced natively to workspaceController', pinSyncLog.includes('pin:session-v4-real'))
  is('nativePinned set updated', nativePinned.has('session-v4-real'))

  const unpinRes = await writeSessionMeta(ctx, 'session-v4-real', { pinned: false, tags: [], note: '' })
  eq('cleared entry is null', unpinRes.meta, null)
  is('unpin synced natively to workspaceController', pinSyncLog.includes('unpin:session-v4-real'))
  is('nativePinned removed after unpin', !nativePinned.has('session-v4-real'))

  // 2. Full-text search + persistent disk cache + incremental progress fields
  const search1 = await post({ action: 'search', query: 'dsh_sessions' })
  eq('search status', search1.status, 200)
  is('locate received header object', locateSawHeaderObject)
  eq('search ready true', search1.payload.data.ready, true)
  eq('search total top-level sessions', search1.payload.data.total, 4)
  eq('search indexed equals total', search1.payload.data.indexed, 4)
  eq('search matches only top-level v4 (subagent excluded)', search1.payload.data.matches.map((m) => m.sessionId), ['session-v4-real'])
  is('search found matches across frames 3 and 4 (>=2)', search1.payload.data.matches[0].matchCount >= 2)
  is('search snippet contains needle', search1.payload.data.matches[0].snippet.toLowerCase().includes('dsh_sessions'))

  // Verify persistent disk search index file was written under sessionsRoot
  await access(searchIndexPath(ctx))
  const diskIndex = JSON.parse(await readFile(searchIndexPath(ctx), 'utf8'))
  eq('disk index version', diskIndex.version, 2)
  is('disk index contains session-v4-real', typeof diskIndex.sessions['session-v4-real']?.text === 'string')

  // Matches text in frame 5 (last complete frame before torn tail)
  const searchFrame5 = await searchSessionsContent(ctx, 'backup policy')
  eq('search reads later zstd frames', searchFrame5.matches.map((m) => m.sessionId), ['session-v4-real'])

  // Turkish case-folding (`istanbul` matches `İSTANBUL`)
  const searchTurkish = await searchSessionsContent(ctx, 'istanbul')
  eq('Turkish İ/i search matches', searchTurkish.matches.map((m) => m.sessionId), ['session-v4-real'])
  is('Turkish snippet aligned', searchTurkish.matches[0].snippet.includes('İSTANBUL'))

  // Excluded noise from search: title-only text, reasoning, system prompt, injected runtime context, checkpoint, tool results
  eq('title-only hit excluded from content search', (await searchSessionsContent(ctx, 'Mobile CSS Tweaks')).matches.length, 0)
  eq('reasoning excluded from search', (await searchSessionsContent(ctx, 'internal_secret_reasoning_token_xyz')).matches.length, 0)
  eq('system prompt excluded from search', (await searchSessionsContent(ctx, 'secret_system_prompt_xyz')).matches.length, 0)
  eq('injected context excluded from search', (await searchSessionsContent(ctx, 'injected_context_noise_xyz')).matches.length, 0)
  eq('checkpoint excluded from search', (await searchSessionsContent(ctx, 'checkpoint_summary_only_export_xyz')).matches.length, 0)
  eq('tool result excluded from search', (await searchSessionsContent(ctx, 'tool_result_noise_xyz')).matches.length, 0)

  // Legacy plain jsonl, live memory, and persistence.open fallback
  eq('plain jsonl search matched', (await searchSessionsContent(ctx, 'safe-area-inset-bottom')).matches.map((m) => m.sessionId), ['session-plain'])
  eq('live session search matched', (await searchSessionsContent(ctx, 'zeppelin_live')).matches.map((m) => m.sessionId), ['session-live'])
  eq('persistence.open fallback matched', (await searchSessionsContent(ctx, 'quasar_handle')).matches.map((m) => m.sessionId), ['session-virtual'])
  is('persistence.open handle was closed', openClosed)

  // 3. Rich Markdown export on real multi-frame DSH v4 log
  const exp = await post({ action: 'export', sessionId: 'session-v4-real', title: 'Docker Volume Plan' })
  eq('export status', exp.status, 200)
  eq('export filename', exp.payload.data.filename, 'docker-volume-plan.md')
  // 1 checkpoint + 1 user + 1 merged assistant = 3 turns
  eq('export turnCount (checkpoint + user + assistant)', exp.payload.data.turnCount, 3)
  eq('export stats counts', exp.payload.data.stats, {
    userCount: 1,
    assistantCount: 1,
    toolCount: 1,
    checkpointCount: 1,
    truncatedToolOutputs: 0,
    unmatchedToolResults: 0,
    unreadableRecords: 1,
  })
  const md = exp.payload.data.markdown
  is('export has client title heading', md.includes('# Docker Volume Plan'))
  is('export has date from event.time', md.includes('- **Date:** 2023-11-14'))
  is('export has summary counters', md.includes('- **Summary:** 1 user · 1 assistant · 1 tool calls · 1 context summaries · 1 unreadable records'))
  is('export includes compaction checkpoint labelled', md.includes('## Context summary') && md.includes('checkpoint_summary_only_export_xyz'))
  is('export has per-turn timestamp', md.includes('## User · 2023-11-14'))
  is('export has user text', md.includes('İSTANBUL'))
  is('export has merged assistant step 1 & step 2', md.includes('Mount dsh_sessions') && md.includes('Verified volume mount'))
  is('export renders collapsible tool details with command hint', md.includes('<details><summary>Tool · <code>run_command</code> — ls -la /home/node/.dsh</summary>'))
  is('export includes tool arguments json', md.includes('"command": "ls -la /home/node/.dsh"'))
  is('export attaches tool output inside details', md.includes('**Output**') && md.includes('tool_result_noise_xyz total 12'))
  eq('export dedupes tool call by callId', md.match(/<code>run_command<\/code>/g)?.length, 1)
  is('export omits reasoning', !md.includes('internal_secret_reasoning'))
  is('export omits injected context', !md.includes('injected_context_noise'))

  const expMissing = await post({ action: 'export', sessionId: 'session-does-not-exist' })
  eq('export missing status', expMissing.status, 404)
  eq('export missing code', expMissing.payload.error.code, 'SESSION_NOT_FOUND')

  // 4. Orphan tool/result recovery + truncated output stats + unreadable line counter
  const orphanDir = join(bucket, 'session-orphan')
  await mkdir(orphanDir, { recursive: true })
  const hugeResult = 'A'.repeat(4500)
  const orphanLog = [
    JSON.stringify({ type: 'session', version: 4, id: 'session-orphan', cwd: '/workspace', createdAt: 1700000020000 }),
    '{broken-jsonl-line',
    JSON.stringify({ type: 'user/message', seq: 1, time: 1700000021000, data: { source: { kind: 'user' }, content: [{ type: 'text', text: 'Run diagnostics' }] } }),
    JSON.stringify({ type: 'tool/result', seq: 2, time: 1700000022000, data: { message: { toolCallId: 'orphan_call_99', toolName: 'shell_exec', content: [{ type: 'text', text: hugeResult }] } } }),
  ].join('\n') + '\n'
  await writeFile(join(orphanDir, 'session.v4.jsonl'), orphanLog, 'utf8')
  const prevLocate = persistence.locate
  persistence.locate = (header) => {
    if (header.id === 'session-orphan') return { path: join(orphanDir, 'session.v4.jsonl') }
    return prevLocate(header)
  }
  const expOrphan = await exportSessionMarkdown(ctx, 'session-orphan', 'Orphan Tool Test')
  eq('orphan stats unmatched', expOrphan.stats.unmatchedToolResults, 1)
  eq('orphan stats truncated', expOrphan.stats.truncatedToolOutputs, 1)
  eq('orphan stats unreadable', expOrphan.stats.unreadableRecords, 1)
  is('orphan tool block preserved in markdown', expOrphan.markdown.includes('Tool output (unmatched call) · <code>shell_exec</code>'))
  is('orphan summary mentions truncated and unmatched', expOrphan.markdown.includes('1 truncated outputs') && expOrphan.markdown.includes('1 unmatched tool outputs') && expOrphan.markdown.includes('1 unreadable records'))
  persistence.locate = prevLocate

  // 5. Two-way native pin sync (unpinning natively removes pinned in Daily while keeping tags/note)
  await writeSessionMeta(ctx, 'session-plain', { pinned: true, tags: ['mobile'], note: 'keep me' })
  nativePinned.delete('session-plain')
  const afterNativeUnpin = await readSessionMeta(ctx)
  eq('native unpin reflected in readSessionMeta', afterNativeUnpin.sessions['session-plain']?.pinned, false)
  eq('tags preserved after native unpin', afterNativeUnpin.sessions['session-plain']?.tags, ['mobile'])

  // 6. Serialized concurrent metadata writes + 409 META_CONFLICT optimistic lock
  const [c1, c2] = await Promise.all([
    writeSessionMeta(ctx, 'session-v4-real', { tags: ['alpha'], note: 'n1' }),
    writeSessionMeta(ctx, 'session-live', { tags: ['beta'], note: 'n2' }),
  ])
  const afterConcurrent = await readSessionMeta(ctx)
  eq('concurrent write 1 preserved', afterConcurrent.sessions['session-v4-real']?.tags, ['alpha'])
  eq('concurrent write 2 preserved', afterConcurrent.sessions['session-live']?.tags, ['beta'])
  const stamp = c1.meta.updatedAt
  is('meta entry carries updatedAt', typeof stamp === 'string' && stamp.length > 0)

  const okUpdate = await post({
    action: 'set-meta',
    sessionId: 'session-v4-real',
    tags: ['alpha', 'gamma'],
    note: 'updated',
    expectedUpdatedAt: stamp,
  })
  eq('matching expectedUpdatedAt succeeds', okUpdate.status, 200)

  const conflictUpdate = await post({
    action: 'set-meta',
    sessionId: 'session-v4-real',
    tags: ['stale'],
    note: 'stale write',
    expectedUpdatedAt: stamp,
  })
  eq('stale expectedUpdatedAt returns 409', conflictUpdate.status, 409)
  eq('stale expectedUpdatedAt code', conflictUpdate.payload.error.code, 'META_CONFLICT')
  eq('conflict details carry current entry', conflictUpdate.payload.error.details?.current?.tags, ['alpha', 'gamma'])

  // 7. Search index management routes (`index-status`, `index-clear`, `index-rebuild`) + concurrent search
  const st1 = await post({ action: 'index-status' })
  eq('index-status ok', st1.status, 200)
  eq('index-status ready true', st1.payload.data.ready, true)
  eq('index-status total', st1.payload.data.total, 4)
  is('index-status sizeBytes > 0', st1.payload.data.sizeBytes > 0)

  const cleared = await post({ action: 'index-clear' })
  eq('index-clear ok', cleared.status, 200)
  eq('index-clear resets indexed to 0', cleared.payload.data.indexed, 0)
  eq('index-clear resets sizeBytes to 0', cleared.payload.data.sizeBytes, 0)
  let indexFileGone = false
  try { await access(searchIndexPath(ctx)) } catch { indexFileGone = true }
  is('index-clear removes disk cache file', indexFileGone)

  // Concurrent cold-start searches share one indexing pass cleanly
  const [concA, concB] = await Promise.all([
    post({ action: 'search', query: 'dsh_sessions' }),
    post({ action: 'search', query: 'safe-area-inset-bottom' }),
  ])
  eq('concurrent search A matched', concA.payload.data.matches.map((m) => m.sessionId), ['session-v4-real'])
  eq('concurrent search B matched', concB.payload.data.matches.map((m) => m.sessionId), ['session-plain'])

  const rebuilt = await post({ action: 'index-rebuild', reset: true, budgetMs: 2000 })
  eq('index-rebuild ok', rebuilt.status, 200)
  eq('index-rebuild ready true', rebuilt.payload.data.ready, true)
  eq('index-rebuild indexed equals total', rebuilt.payload.data.indexed, 4)
  is('index-rebuild wrote cache file', rebuilt.payload.data.sizeBytes > 0)

  // Verify meta file exists on disk after write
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
