/**
 * The HTTP surface of the Host half (v2.0.0).
 */

import { apply, ROUTE_PATH } from '../index.js'
import { mkdtemp, mkdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const fail = []
const eq = (name, got, want) => { if (JSON.stringify(got) !== JSON.stringify(want)) fail.push(`${name}: got ${JSON.stringify(got)} want ${JSON.stringify(want)}`) }
const is = (name, cond) => { if (!cond) fail.push(name) }

function mount(ctx) {
  let route
  const disposers = []
  const host = {
    ...ctx,
    effect: (fn, label) => {
      const dispose = fn()
      disposers.push([label, dispose])
      return dispose
    },
    connection: { fetch: { register: (value) => { route = value; return () => {} } } },
  }
  apply(host)
  return { route, disposers }
}

async function post(route, body) {
  const request = new Request(`http://127.0.0.1${ROUTE_PATH}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  })
  const response = await route.fetch(request)
  let payload
  try {
    payload = await response.json()
  } catch {
    payload = undefined
  }
  return { status: response.status, payload }
}

const base = await mkdtemp(join(tmpdir(), 'dsh-purge-route-v2-'))
const root = join(base, 'sessions')
const sessionDir = join(root, '--project--', 'session-abc')
await mkdir(sessionDir, { recursive: true })

let stored = [{
  header: { id: 'session-abc', cwd: '/project' },
  sizeBytes: 42,
  location: { path: join(sessionDir, 'session.v4.jsonl.zstd') },
}]
const persistence = {
  root,
  list: async () => stored,
  stat: async (id) => stored.find((r) => r.header.id === id),
}

const searchCalls = []
const sessionSearch = {
  capabilities: () => ({ enabled: true, indexedFields: ['title', 'prompt', 'response'], maxLimit: 100 }),
  search: async (query, opts) => {
    searchCalls.push({ query, opts })
    return {
      items: [{ sessionId: 'session-abc', createdAt: 1, match: { field: 'prompt', seq: 1, time: 1, snippet: 'hello world', highlights: [] } }],
      hasMore: false,
      complete: true,
    }
  },
}

const registry = {
  pinnedSessionIds: [],
  archivedSessionIds: [],
  list: () => [],
  deleteSession: async (id) => {
    stored = stored.filter((r) => r.header.id !== id)
    return [id]
  },
}

const emitted = []
const ctx = {
  get(name) {
    if (name === 'sessions') return { get: () => undefined, list: () => [] }
    if (name === 'sessionPersistence') return persistence
    if (name === 'workspaceRegistry') return registry
    if (name === 'sessionSearch') return sessionSearch
    return undefined
  },
  emit: (event, id) => emitted.push([event, id]),
  logger: { warn() {}, info() {}, error() {}, debug() {} },
  waterfall: async () => [],
  parallel: async () => {},
}

const { route, disposers } = mount(ctx)

/* Registration ------------------------------------------------------ */

is('route registered', route !== undefined)
eq('route path', route.path, ROUTE_PATH)
eq('route methods', route.methods, ['POST'])
eq('route body mode', route.requestBody, 'buffered')
is('one effect installed', disposers.length === 1)
eq('effect label names the route', disposers[0][0], `[better-sessions] ${ROUTE_PATH} route`)

/* Envelope rejections ----------------------------------------------- */

{
  const { status, payload } = await post(route, '{not json')
  eq('invalid json status', status, 400)
  eq('invalid json code', payload.error.code, 'INVALID_JSON')
  eq('invalid json ok', payload.ok, false)
}

{
  const { status, payload } = await post(route, [])
  eq('array body status', status, 400)
  eq('array body code', payload.error.code, 'INVALID_REQUEST')
}

{
  const { status, payload } = await post(route, { action: 'explode', sessionId: 'session-abc' })
  eq('unknown action status', status, 400)
  eq('unknown action code', payload.error.code, 'INVALID_ACTION')
}

for (const sessionId of ['../escape', '.', '', 'a'.repeat(201), '-leading', 'has space', 'x/y']) {
  const { status, payload } = await post(route, { action: 'preview', sessionId })
  eq(`reject id ${JSON.stringify(sessionId)} status`, status, 400)
  eq(`reject id ${JSON.stringify(sessionId)} code`, payload.error.code, 'INVALID_SESSION_ID')
}

{
  const { status, payload } = await post(route, { action: 'delete', sessionId: 'session-abc' })
  eq('missing confirm status', status, 400)
  eq('missing confirm code', payload.error.code, 'CONFIRMATION_REQUIRED')
}

{
  const big = JSON.stringify({ action: 'preview', sessionId: 'session-abc', pad: 'x'.repeat(70 * 1024) })
  const { status, payload } = await post(route, big)
  eq('oversize status', status, 413)
  eq('oversize code', payload.error.code, 'BODY_TOO_LARGE')
}

/* Native Search Route ----------------------------------------------- */

{
  const { status, payload } = await post(route, { action: 'search', query: 'hello', scope: 'messages' })
  eq('search status', status, 200)
  eq('search available', payload.data.available, true)
  eq('search matches', payload.data.matches, [{ sessionId: 'session-abc', field: 'prompt', snippet: 'hello world' }])
  eq('search messages fields', searchCalls[0].query.fields, ['prompt', 'response'])
}

/* Preview & Preview-Batch ------------------------------------------- */

{
  const { status, payload } = await post(route, { action: 'preview', sessionId: 'session-abc' })
  eq('preview status', status, 200)
  eq('preview ok', payload.ok, true)
  eq('preview sessionId', payload.data.sessionId, 'session-abc')
  eq('preview found', payload.data.found, true)
  eq('preview directory', payload.data.targets[0].directory, sessionDir)
  eq('preview size', payload.data.sizeBytes, 42)
  eq('preview needsRelease', payload.data.needsRelease, false)
  eq('preview needsStop', payload.data.needsStop, false)
}

{
  stored.push(
    { header: { id: 'sub-1', origin: 'subagent', parentSession: 'session-abc' }, sizeBytes: 5 },
    { header: { id: 'side-1', origin: 'side', parentSession: 'session-abc' }, sizeBytes: 5 },
  )
  const { status, payload } = await post(route, { action: 'preview-batch', sessionIds: ['session-abc'] })
  eq('preview-batch status', status, 200)
  eq('preview-batch descendantsCount', payload.data.descendantsCount, 2)
  eq('preview-batch descendants', payload.data.descendants, ['sub-1', 'side-1'])
  eq('preview-batch totalCount', payload.data.totalCount, 3)

  const bad = await post(route, { action: 'preview-batch', sessionIds: [] })
  eq('preview-batch empty rejected', bad.status, 400)
  eq('preview-batch empty code', bad.payload.error.code, 'INVALID_REQUEST')
  stored = stored.filter((r) => r.header.id === 'session-abc')
}

/* Ghost refusal ----------------------------------------------------- */

{
  const { status, payload } = await post(route, { action: 'delete', sessionId: 'ghost-1', confirm: true })
  eq('ghost status', status, 404)
  eq('ghost code', payload.error.code, 'SESSION_NOT_FOUND')
}

/* Delete ------------------------------------------------------------ */

{
  const { status, payload } = await post(route, { action: 'delete', sessionId: 'session-abc', confirm: true })
  eq('delete status', status, 200)
  eq('delete ok', payload.ok, true)
  eq('delete deleted', payload.data.deleted, ['session-abc'])
  eq('delete partial', payload.data.partial, false)
  eq('delete broadcast once', emitted, [['api-session/removed', 'session-abc']])
}

/* Settings ---------------------------------------------------------- */

const prevHome = process.env.DSH_HOME
process.env.DSH_HOME = join(base, 'home')

{
  const { status, payload } = await post(route, { action: 'get-settings' })
  eq('settings default status', status, 200)
  eq('settings default', payload.data, { language: 'auto', sidebarMode: 'daily' })
}

{
  const { status, payload } = await post(route, { action: 'set-settings', language: 'tr' })
  eq('settings write status', status, 200)
  eq('settings write', payload.data, { language: 'tr', sidebarMode: 'daily' })
}

{
  const { status, payload } = await post(route, { action: 'set-settings', sidebarMode: 'native' })
  eq('settings sidebarMode write status', status, 200)
  eq('settings sidebarMode write', payload.data, { language: 'tr', sidebarMode: 'native' })
}

{
  const { status, payload } = await post(route, { action: 'set-settings', language: 'de' })
  eq('settings reject status', status, 400)
  eq('settings reject code', payload.error.code, 'INVALID_LANGUAGE')
}

{
  const { status, payload } = await post(route, { action: 'set-settings', sidebarMode: 'invalid' })
  eq('settings reject sidebarMode status', status, 400)
  eq('settings reject sidebarMode code', payload.error.code, 'INVALID_SIDEBAR_MODE')
}

{
  const { payload } = await post(route, { action: 'get-settings' })
  eq('settings persisted', payload.data, { language: 'tr', sidebarMode: 'native' })
}

if (prevHome === undefined) delete process.env.DSH_HOME
else process.env.DSH_HOME = prevHome

await rm(base, { recursive: true, force: true })

if (fail.length) { console.error('FAIL'); for (const f of fail) console.error(' - ' + f); process.exit(1) }
console.log('all route assertions passed')
