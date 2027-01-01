/**
 * Daily metadata (.dsh-session-meta.json, native pin sync, optimistic conflict
 * detection) and DSH 0.4 native `ctx.sessionSearch` delegation tests.
 */

import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  foldForSearch,
  readSessionMeta,
  searchSessionsContent,
  sessionMetaPath,
  writeSessionMeta,
} from '../index.js'

const fail = []
const eq = (name, got, want) => {
  if (JSON.stringify(got) !== JSON.stringify(want)) fail.push(`${name}: got ${JSON.stringify(got)} want ${JSON.stringify(want)}`)
}
const is = (name, cond) => { if (!cond) fail.push(name) }

// 1. Turkish dotted capital İ case folding preserves 1-to-1 UTF-16 length.
eq('foldForSearch handles Turkish İ', foldForSearch('İSTANBUL'), 'istanbul')
eq('foldForSearch length invariant', foldForSearch('İ').length, 1)

// 2. Session metadata persistence, native pin sync, and META_CONFLICT optimistic lock.
const base = await mkdtemp(join(tmpdir(), 'dsh-meta-search-'))
const root = join(base, 'sessions')
const nativePinned = new Set(['s-native'])
let rejectNativePin = false
const persistence = { root }
const registry = {
  get pinnedSessionIds() { return [...nativePinned] },
  pinSession: async (id) => {
    if (rejectNativePin) throw new Error('archived session cannot be pinned')
    nativePinned.add(id)
  },
  unpinSession: async (id) => { nativePinned.delete(id) },
}

const makeCtx = (searchSvc) => ({
  get(name) {
    if (name === 'sessionPersistence') return persistence
    if (name === 'workspaceRegistry') return registry
    if (name === 'sessionSearch') return searchSvc
    return undefined
  },
})

const ctx = makeCtx(undefined)
eq('meta path under sessionsRoot', sessionMetaPath(ctx), join(root, '.dsh-session-meta.json'))

{
  const initial = await readSessionMeta(ctx)
  eq('native pin appears even without meta file', initial.sessions['s-native']?.pinned, true)
}

{
  const w1 = await writeSessionMeta(ctx, 's-1', { pinned: true, tags: ['Docker', 'docker', ' Bug '], note: 'first note' })
  eq('tags deduplicated case-insensitively', w1.meta.tags, ['Docker', 'Bug'])
  eq('note trimmed', w1.meta.note, 'first note')
  is('pin synced to native registry', nativePinned.has('s-1'))
  is('updatedAt assigned', typeof w1.meta.updatedAt === 'string')

  // Conflict check with stale stamp
  let conflictCode = ''
  try {
    await writeSessionMeta(ctx, 's-1', { note: 'stale write', expectedUpdatedAt: '2020-01-01T00:00:00.000Z' })
  } catch (err) {
    conflictCode = err.code
  }
  eq('stale expectedUpdatedAt throws META_CONFLICT', conflictCode, 'META_CONFLICT')

  // Valid update with current stamp
  const w2 = await writeSessionMeta(ctx, 's-1', { note: 'updated', expectedUpdatedAt: w1.meta.updatedAt })
  eq('updated note saved', w2.meta.note, 'updated')

  // Native unpin is authoritative on read
  nativePinned.delete('s-1')
  const readAfterUnpin = await readSessionMeta(ctx)
  eq('native unpin reflected in readSessionMeta', readAfterUnpin.sessions['s-1'].pinned, false)
  eq('tags preserved after native unpin', readAfterUnpin.sessions['s-1'].tags, ['Docker', 'Bug'])

  // Native pin refusal throws PIN_SYNC_FAILED and does NOT write pinned:true to disk
  rejectNativePin = true
  let pinErrCode = ''
  try {
    await writeSessionMeta(ctx, 's-archived', { pinned: true })
  } catch (err) {
    pinErrCode = err.code
  }
  rejectNativePin = false
  eq('native pin refusal throws PIN_SYNC_FAILED', pinErrCode, 'PIN_SYNC_FAILED')
  const onDiskAfterRefusal = JSON.parse(await readFile(sessionMetaPath(ctx), 'utf8'))
  eq('refused pin is not persisted to metadata file', onDiskAfterRefusal.sessions['s-archived'], undefined)
}

// 2b. Corrupt .dsh-session-meta.json refuses reads and writes with META_READ_FAILED without overwriting disk data.
{
  const corruptRaw = '{corrupt-json-do-not-wipe'
  await writeFile(sessionMetaPath(ctx), corruptRaw, 'utf8')
  let readCode = ''
  try {
    await readSessionMeta(ctx)
  } catch (err) {
    readCode = err.code
  }
  eq('corrupt meta file throws META_READ_FAILED on read', readCode, 'META_READ_FAILED')

  let writeCode = ''
  try {
    await writeSessionMeta(ctx, 's-2', { note: 'should abort' })
  } catch (err) {
    writeCode = err.code
  }
  eq('corrupt meta file throws META_READ_FAILED on write', writeCode, 'META_READ_FAILED')
  eq('corrupt meta file is preserved intact on disk', await readFile(sessionMetaPath(ctx), 'utf8'), corruptRaw)
}

// 3. Native ctx.sessionSearch: unavailable / disabled degrades cleanly.
{
  const resMissing = await searchSessionsContent(ctx, 'hello', 20, { scope: 'messages' })
  eq('missing sessionSearch returns available=false', resMissing.available, false)
  eq('missing sessionSearch returns empty matches', resMissing.matches, [])

  const disabledCtx = makeCtx({ capabilities: () => ({ enabled: false, indexedFields: [], maxLimit: 50 }), search: async () => { throw new Error('should not call') } })
  const resDisabled = await searchSessionsContent(disabledCtx, 'hello', 20, { scope: 'all' })
  eq('disabled sessionSearch returns available=false', resDisabled.available, false)
}

// 4. Native ctx.sessionSearch: field scoping (messages vs all), deduplication, and incomplete progress.
{
  const received = []
  const searchSvc = {
    capabilities: () => ({ enabled: true, indexedFields: ['title', 'prompt', 'response', 'tool-call'], maxLimit: 50 }),
    search: async (req, opts) => {
      received.push({ req, opts })
      return {
        items: [
          { sessionId: 's-1', createdAt: 1, match: { field: 'prompt', seq: 2, time: 2, snippet: 'hit 1', highlights: [] } },
          { sessionId: 's-1', createdAt: 1, match: { field: 'response', seq: 3, time: 3, snippet: 'dup', highlights: [] } },
          { sessionId: 's-2', createdAt: 2, match: { field: 'response', seq: 4, time: 4, snippet: 'hit 2', highlights: [] } },
        ],
        hasMore: true,
        complete: false,
      }
    },
  }
  const searchCtx = makeCtx(searchSvc)
  const msgRes = await searchSessionsContent(searchCtx, '  docker  ', 999, { scope: 'messages', continuation: true })
  eq('messages fields scoped to prompt+response', received[0].req.fields, ['prompt', 'response'])
  eq('limit clamped to maxLimit', received[0].req.limit, 50)
  eq('continuation forwarded', received[0].opts.continuation, true)
  eq('preferContentExcerpt set', received[0].opts.preferContentExcerpt, true)
  eq('deduped matches', msgRes.matches.map((m) => m.sessionId), ['s-1', 's-2'])
  eq('incomplete propagates ready=false', msgRes.ready, false)
  eq('hasMore propagates', msgRes.hasMore, true)

  await searchSessionsContent(searchCtx, 'docker', 20, { scope: 'all' })
  eq('all scope intersects indexedFields', received[1].req.fields, ['title', 'prompt', 'response', 'tool-call'])
}

await rm(base, { recursive: true, force: true })

if (fail.length) { console.error('FAIL'); for (const f of fail) console.error(' - ' + f); process.exit(1) }
console.log('all daily meta and native search assertions passed')
