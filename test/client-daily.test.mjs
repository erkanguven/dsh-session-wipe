import { readFileSync } from 'node:fs'
import vm from 'node:vm'

const fail = []
const eq = (name, got, want) => {
  if (JSON.stringify(got) !== JSON.stringify(want)) {
    fail.push(`${name}: got ${JSON.stringify(got)} want ${JSON.stringify(want)}`)
  }
}
const is = (name, cond) => {
  if (!cond) fail.push(name)
}

/** Minimal synchronous React hook harness to exercise real components in client.js without DOM deps. */
function createMiniReact() {
  let current = null
  function createElement(type, props, ...children) {
    return { type, props: props || {}, children: children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false) }
  }
  function useState(init) {
    const comp = current
    const idx = comp.hookIdx++
    if (!(idx in comp.hooks)) {
      comp.hooks[idx] = typeof init === 'function' ? init() : init
    }
    const setState = (next) => {
      comp.hooks[idx] = typeof next === 'function' ? next(comp.hooks[idx]) : next
    }
    return [comp.hooks[idx], setState]
  }
  function useRef(init) {
    const comp = current
    const idx = comp.hookIdx++
    if (!(idx in comp.hooks)) comp.hooks[idx] = { current: init }
    return comp.hooks[idx]
  }
  function useMemo(fn, deps) {
    const comp = current
    const idx = comp.hookIdx++
    const prev = comp.hooks[idx]
    const same = prev && deps && prev.deps && prev.deps.length === deps.length && deps.every((d, i) => Object.is(d, prev.deps[i]))
    if (same) return prev.val
    const val = fn()
    comp.hooks[idx] = { val, deps }
    return val
  }
  function useEffect(fn, deps) {
    const comp = current
    const idx = comp.hookIdx++
    const prev = comp.hooks[idx]
    const same = prev && deps && prev.deps && prev.deps.length === deps.length && deps.every((d, i) => Object.is(d, prev.deps[i]))
    if (!same) {
      if (prev?.cleanup) prev.cleanup()
      comp.pendingEffects.push({ idx, fn, deps })
    }
  }
  function useSyncExternalStore(_sub, getSnap) {
    return getSnap()
  }
  function createComponentInstance(fn) {
    const inst = { fn, hooks: [], hookIdx: 0, pendingEffects: [] }
    return {
      render(props) {
        inst.hookIdx = 0
        inst.pendingEffects = []
        current = inst
        const tree = expand(inst.fn(props))
        current = null
        for (const eff of inst.pendingEffects) {
          const cleanup = eff.fn()
          inst.hooks[eff.idx] = { deps: eff.deps, cleanup: typeof cleanup === 'function' ? cleanup : null }
        }
        return tree
      },
    }
  }
  function expand(node) {
    if (node == null || typeof node !== 'object') return node
    if (Array.isArray(node)) return node.map(expand)
    if (typeof node.type === 'function') {
      const sub = createComponentInstance(node.type)
      return sub.render({ ...node.props, children: node.children })
    }
    return { ...node, children: (node.children || []).map(expand) }
  }
  return {
    React: { createElement, useState, useRef, useMemo, useEffect, useSyncExternalStore },
    createComponentInstance,
  }
}

function findAll(tree, pred, acc = []) {
  if (tree == null || typeof tree !== 'object') return acc
  if (Array.isArray(tree)) {
    for (const item of tree) findAll(item, pred, acc)
    return acc
  }
  if (pred(tree)) acc.push(tree)
  if (Array.isArray(tree.children)) {
    for (const child of tree.children) findAll(child, pred, acc)
  }
  return acc
}

function textOf(node) {
  if (node == null || typeof node === 'boolean') return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(textOf).join('')
  return (node.children || []).map(textOf).join('')
}

// Load real client.js bundle into a controlled VM sandbox.
const source = readFileSync(new URL('../client.js', import.meta.url), 'utf8')
const { React, createComponentInstance } = createMiniReact()

let apiHandler = async () => ({ ok: true, data: {} })
const deleteCalls = []
const clearedSets = []
const toasts = []

const toastElements = []
const fakeHead = { children: [], appendChild(el) { this.children.push(el) } }
const fakeBody = {
  appendChild(el) {
    if (String(el?.className || '').includes('dsbs-toast')) {
      toastElements.push(el)
      const txt = el.children?.length
        ? el.children.map((c) => c.textContent).join(' ')
        : el.textContent
      toasts.push(txt)
    }
  },
}
const fakeDocument = {
  head: fakeHead,
  body: fakeBody,
  getElementById: () => null,
  createElement: (tag) => {
    const listeners = {}
    return {
      tag,
      className: '',
      textContent: '',
      children: [],
      style: {},
      dataset: {},
      appendChild(child) { this.children.push(child) },
      addEventListener(type, fn) { (listeners[type] ||= []).push(fn) },
      dispatch(type) { for (const fn of listeners[type] || []) fn() },
      setAttribute() {},
      remove() {},
      click() { this.dispatch('click') },
    }
  },
  addEventListener() {},
  removeEventListener() {},
}

const broadcastChannels = []
class MockBroadcastChannel {
  constructor(name) {
    this.name = name
    this.listeners = new Set()
    this.posted = []
    this.closed = false
    broadcastChannels.push(this)
  }
  addEventListener(type, fn) {
    if (type === 'message') this.listeners.add(fn)
  }
  removeEventListener(type, fn) {
    if (type === 'message') this.listeners.delete(fn)
  }
  postMessage(data) {
    this.posted.push(data)
  }
  deliver(data) {
    for (const fn of this.listeners) fn({ data })
  }
  close() {
    this.closed = true
  }
}
const copiedTexts = []

let loadedFactory = null
const sandbox = {
  window: {
    __ModuleLoader__: {
      load(def) { loadedFactory = def.factory },
    },
    addEventListener() {},
    removeEventListener() {},
  },
  navigator: {
    clipboard: {
      writeText: async (text) => { copiedTexts.push(text) },
    },
  },
  BroadcastChannel: MockBroadcastChannel,
  document: fakeDocument,
  fetch: async (_url, opts) => {
    const body = JSON.parse(opts.body)
    if (body.action === 'delete') deleteCalls.push(body)
    const res = await apiHandler(body)
    return {
      ok: res.status === undefined || (res.status >= 200 && res.status < 300),
      status: res.status ?? 200,
      json: async () => res.body ?? { ok: true, data: res.data ?? {} },
    }
  },
  setTimeout: (fn, ms) => {
    const id = setTimeout(fn, ms)
    id.unref?.()
    return id
  },
  clearTimeout,
  Date,
  Map,
  Set,
  Promise,
  Intl,
  URL,
  Blob,
  Error,
  Number,
  String,
  Array,
  Object,
  JSON,
  console,
}
vm.runInNewContext(source, sandbox)
is('client.js registered module factory', typeof loadedFactory === 'function')

const mod = loadedFactory((name) => {
  if (name === 'react') return React
  throw new Error(`unexpected require(${name})`)
})

// Mount plugin via apply(ctx) to capture DailySessionsPanel and BatchPurgeDialog directly.
const now = Date.now()
let sessionItems = [
  { id: 's-pin', displayTitle: 'Pinned Session', updatedAt: now - 1000 },
  { id: 's-idle-1', displayTitle: 'Idle One', updatedAt: now - 2000 },
  { id: 's-idle-2', displayTitle: 'Idle Two', updatedAt: now - 3000 },
  { id: 's-run', displayTitle: 'Active Agent', updatedAt: now - 4000, running: true },
]
const statusMap = new Map([['s-run', { running: true }]])
let registeredDailyComp = null
let registeredBatchDialog = null
let batchProps = null
let registeredNativeDelete = null
let nativeDeleteProps = null
let openSessionCalls = []
let sidebarModeOverride = 'daily'
let archivedSessionIds = []
let pinnedSessionIdsOverride = null
const renameCalls = []
const markCalls = []
const forkCalls = []
const archiveCalls = []
const unarchiveCalls = []
const pinCalls = []
let archiveRefuseActiveOnce = false

apiHandler = async (body) => {
  if (body.action === 'get-settings') return { data: { language: 'auto', sidebarMode: sidebarModeOverride } }
  if (body.action === 'get-meta') return { data: { sessions: { 's-pin': { pinned: true, tags: ['ops'], note: 'keep' } } } }
  return { data: {} }
}

const sessionsSvc = {
  list: {
    subscribe: () => () => {},
    getSnapshot: () => ({ items: sessionItems }),
  },
  refresh: async () => {},
  open: (id) => openSessionCalls.push(id),
  using: async (sessionId, _opts, fn) => {
    await fn({
      binding: {
        session: {
          rename: async (title) => { renameCalls.push({ sessionId, title }) },
        },
      },
    })
    return { ok: true }
  },
}

let workspaceDeleteAction = null
const betterSidebarSvc = {
  registerTab(def) { registeredDailyComp = def.component; return () => {} },
}
const uiSessionSvc = {
  sessionStatus: {
    subscribe: () => () => {},
    getSnapshot: () => statusMap,
    readingReady: { subscribe: () => () => {}, getSnapshot: () => true },
    mark: async (sessionId, unread) => { markCalls.push({ sessionId, unread }) },
  },
}
const workspacesSvc = {
  list: {
    subscribe: () => () => {},
    getSnapshot: () => ({
      items: [{ workspaceId: 'ws-1', title: 'Main', sessionIds: ['s-ws-1', 's-ws-2'] }],
      archivedSessionIds,
      ...(pinnedSessionIdsOverride !== null ? { pinnedSessionIds: pinnedSessionIdsOverride } : {}),
    }),
  },
}
const uiWorkspaceSvc = {
  selection: { subscribe: () => () => {}, getSnapshot: () => ({ sessionId: 's-idle-1' }) },
  clearMain: () => clearedSets.push('cleared-main'),
  forkSession: async (sessionId, _onCreated, opts) => { forkCalls.push({ sessionId, opts }) },
  pinSession: async (sessionId) => {
    pinCalls.push(sessionId)
    if (pinnedSessionIdsOverride !== null && !pinnedSessionIdsOverride.includes(sessionId)) {
      pinnedSessionIdsOverride = [...pinnedSessionIdsOverride, sessionId]
    }
  },
  archiveSession: async (sessionId, opts) => {
    archiveCalls.push({ sessionId, opts })
    if (archiveRefuseActiveOnce && !opts?.stopActivity) {
      archiveRefuseActiveOnce = false
      const err = new Error('active')
      err.name = 'WorkspaceArchiveError'
      err.rpcError = { code: 'workspace/session-active', details: { activity: { running: true } } }
      throw err
    }
    if (!archivedSessionIds.includes(sessionId)) archivedSessionIds = [...archivedSessionIds, sessionId]
    if (pinnedSessionIdsOverride !== null) {
      pinnedSessionIdsOverride = pinnedSessionIdsOverride.filter((id) => id !== sessionId)
    }
  },
  unarchiveSession: async (sessionId) => {
    unarchiveCalls.push(sessionId)
    archivedSessionIds = archivedSessionIds.filter((id) => id !== sessionId)
  },
}
const contextMenusSvc = {
  register(def) { workspaceDeleteAction = def; return () => {} },
}

const ctx = {
  betterSidebar: betterSidebarSvc,
  uiSession: uiSessionSvc,
  workspaces: workspacesSvc,
  contextMenus: contextMenusSvc,
  get(name) {
    if (name === 'uiSession') return uiSessionSvc
    if (name === 'uiWorkspace') return uiWorkspaceSvc
    if (name === 'locale') return {
      subscribe: () => () => {},
      getSnapshot: () => ({ active: 'en' }),
      bind: () => () => undefined,
      register() {},
    }
    if (name === 'betterSidebar') return betterSidebarSvc
    if (name === 'workspaces') return workspacesSvc
    return undefined
  },
  slots: {
    inject(_name, fn) { return fn() },
    register(meta, Component) {
      if (meta?.id === 'better-sessions-batch-confirm') {
        registeredBatchDialog = Component
        batchProps = { ...(meta.inject?.() ?? {}), t: () => undefined }
      }
      if (meta?.id === 'better-sessions-delete') {
        registeredNativeDelete = Component
        nativeDeleteProps = { ...(meta.inject?.() ?? {}), t: () => undefined }
      }
      return () => {}
    },
  },
  inject(_deps, fn) { return fn(ctx) },
  sessions: sessionsSvc,
  effect: (fn) => fn(),
  on: () => () => {},
}

mod.apply(ctx)
await new Promise((r) => setTimeout(r, 20))
is('captured DailySessionsPanel component', typeof registeredDailyComp === 'function')
is('captured BatchPurgeDialog component', typeof registeredBatchDialog === 'function')
is('captured PurgeMenuItem component', typeof registeredNativeDelete === 'function')
is('captured workspace delete-all action', typeof workspaceDeleteAction?.resolve === 'function')

// Render DailySessionsPanel instance
const DailyWrapper = () => registeredDailyComp({ scope: { sessionId: 's-idle-1' } })
// Extract the actual DailySessionsPanel function + props from the wrapper output:
const initialEl = DailyWrapper()
const DailyPanel = initialEl.type
const panelProps = initialEl.props
const panel = createComponentInstance(DailyPanel)

// Wait for get-meta effect inside panel
let tree = panel.render(panelProps)
await new Promise((r) => setTimeout(r, 20))
tree = panel.render(panelProps)

// 1. Pinned deduplication: `Pinned Session` renders ONCE (only in Pinned section, not duplicated in Today)
const rowButtons = findAll(tree, (n) => n.type === 'button' && n.props.className === 'dsbs-daily-open')
const pinOccurrences = rowButtons.filter((b) => textOf(b).includes('Pinned Session'))
eq('pinned session appears exactly once (not duplicated in date group)', pinOccurrences.length, 1)
eq('all 4 unique sessions rendered once each', rowButtons.length, 4)

// 2. Enter Select mode: tri-state master checkbox, compact icon actions, divider, and Cancel live in the single-row top header (no bottom bar)
const injectedCss = fakeHead.children.map((el) => el?.textContent || '').join('\n')
is('injected CSS guards hover styles with @media (hover: hover)', injectedCss.includes('@media (hover: hover){'))
is('injected CSS has no bottom daily-bar rule', !injectedCss.includes('dsbs-daily-bar'))

const selectBtn = findAll(tree, (n) => n.type === 'button' && textOf(n).includes('Select'))[0]
selectBtn.props.onClick()
tree = panel.render(panelProps)

const findTopBar = (t) => findAll(t, (n) => typeof n.props.className === 'string' && n.props.className.includes('dsbs-daily-top-select'))[0]
const findMasterBtn = (t) => findAll(findTopBar(t), (n) => n.type === 'button' && n.props.className?.includes('dsbs-daily-master-btn'))[0]
const findDeleteActionBtn = (t) => findAll(findTopBar(t), (n) => n.type === 'button' && n.props.className?.includes('dsbs-daily-action-danger'))[0]
const findArchiveActionBtn = (t) => findAll(findTopBar(t), (n) => n.type === 'button' && n.props.className === 'dsbs-daily-action-btn')[0]
const deleteHeaderLabel = (t) => findDeleteActionBtn(t)?.props?.['aria-label'] ?? ''
is('select mode renders actions in top header', Boolean(findTopBar(tree)))
eq('no bottom daily-bar rendered in select mode', findAll(tree, (n) => n.props.className === 'dsbs-daily-bar').length, 0)
is('top header shows 0 selected and Cancel', textOf(findMasterBtn(tree)).includes('0 selected') && textOf(findTopBar(tree)).includes('Cancel'))
eq('top header renders vertical divider between icons and Cancel', findAll(findTopBar(tree), (n) => n.props.className === 'dsbs-daily-divider').length, 1)
eq('master checkbox starts unchecked', findMasterBtn(tree)?.props['aria-checked'], 'false')
eq('delete icon button is icon-only without visible text', textOf(findDeleteActionBtn(tree)).trim(), '')
eq('archive icon button is icon-only without visible text', textOf(findArchiveActionBtn(tree)).trim(), '')

// Tri-state master click from 0 -> selects all visible (4), then click again -> clears back to 0
findMasterBtn(tree).props.onClick()
tree = panel.render(panelProps)
eq('master checkbox selects all visible when 0 selected', findMasterBtn(tree)?.props['aria-checked'], 'true')
is('master label shows 4 selected', textOf(findMasterBtn(tree)).includes('4 selected'))
findMasterBtn(tree).props.onClick()
tree = panel.render(panelProps)
eq('master checkbox clears all when all selected', findMasterBtn(tree)?.props['aria-checked'], 'false')
is('master label returns to 0 selected', textOf(findMasterBtn(tree)).includes('0 selected'))

const clickRowByTitle = (t, title) => {
  const btn = findAll(t, (n) => n.type === 'button' && n.props.className === 'dsbs-daily-open' && textOf(n).includes(title))[0]
  is(`found row button for ${title}`, Boolean(btn))
  btn.props.onClick()
}
clickRowByTitle(tree, 'Idle One')
tree = panel.render(panelProps)
clickRowByTitle(tree, 'Idle Two')
tree = panel.render(panelProps)
eq('2 sessions selected shown in top Delete button aria-label', deleteHeaderLabel(tree), 'Delete (2)')
is('master label shows 2 selected', textOf(findMasterBtn(tree)).includes('2 selected'))
eq('master checkbox becomes mixed when partially selected', findMasterBtn(tree)?.props['aria-checked'], 'mixed')
is('master checkbox renders mixed tick icon', findAll(findMasterBtn(tree), (n) => String(n.props.className || '').includes('dsbs-daily-tick-mixed')).length === 1)
eq('selected rows use dsbs-daily-row-selected card class', findAll(tree, (n) => String(n.props.className || '').includes('dsbs-daily-row-selected')).length, 2)
eq('select mode does not apply active left-bar class to selected rows', findAll(tree, (n) => String(n.props.className || '').includes('dsbs-daily-row-active')).length, 0)

// 3. Clicking the ALREADY-ACTIVE scope/filter must NOT clear selection!
const filterBtn = findAll(tree, (n) => n.type === 'button' && n.props['aria-label'] === 'Search & filters')[0]
filterBtn.props.onClick()
tree = panel.render(panelProps)

const quickScopeBtn = findAll(tree, (n) => n.type === 'button' && textOf(n).includes('Titles, tags & notes'))[0]
quickScopeBtn.props.onClick()
tree = panel.render(panelProps)
const allFilterBtn = findAll(tree, (n) => n.type === 'button' && textOf(n).includes('All sessions'))[0]
allFilterBtn.props.onClick()
tree = panel.render(panelProps)
eq('clicking same scope/filter preserves selection', deleteHeaderLabel(tree), 'Delete (2)')

// Clicking mixed master checkbox clears partial selection
findMasterBtn(tree).props.onClick()
tree = panel.render(panelProps)
eq('clicking mixed master checkbox clears selection', findMasterBtn(tree)?.props['aria-checked'], 'false')
eq('delete aria-label resets to Delete after clearing', deleteHeaderLabel(tree), 'Delete')

// Re-select 2 items to verify changing filter clears selection
clickRowByTitle(tree, 'Idle One')
tree = panel.render(panelProps)
clickRowByTitle(tree, 'Idle Two')
tree = panel.render(panelProps)

// Switching to a DIFFERENT filter ('Pinned') DOES clear selection
const pinnedFilterBtn = findAll(tree, (n) => n.type === 'button' && n.props.className?.includes('dsbs-sheet-choice') && textOf(n).includes('Pinned'))[0]
pinnedFilterBtn.props.onClick()
tree = panel.render(panelProps)
eq('changing filter clears selection', deleteHeaderLabel(tree), 'Delete')
is('master label shows 0 selected after filter change', textOf(findMasterBtn(tree)).includes('0 selected'))

// Reset back to All sessions & close filter sheet
const allFilterBtn2 = findAll(tree, (n) => n.type === 'button' && textOf(n).includes('All sessions'))[0]
allFilterBtn2.props.onClick()
tree = panel.render(panelProps)
const closeSheetBtn = findAll(tree, (n) => n.type === 'button' && textOf(n) === 'Close')[0]
closeSheetBtn.props.onClick()
tree = panel.render(panelProps)

// 4. Preview / Delete parity when an item disappears while confirmation sheet is open
clickRowByTitle(tree, 'Idle One')
tree = panel.render(panelProps)
clickRowByTitle(tree, 'Idle Two')
tree = panel.render(panelProps)
const openDelBtn = findDeleteActionBtn(tree)
eq('openDelBtn has aria-label Delete (2)', openDelBtn?.props?.['aria-label'], 'Delete (2)')
openDelBtn.props.onClick()
tree = panel.render(panelProps)

// Simulate `s-idle-2` disappearing from listSnap (archived/deleted on another device) before user confirms!
sessionItems = sessionItems.filter((s) => s.id !== 's-idle-2')
await new Promise((r) => setTimeout(r, 380))
tree = panel.render(panelProps)

deleteCalls.length = 0
toasts.length = 0
apiHandler = async (body) => {
  if (body.action === 'delete') return { data: { deleted: [body.sessionId], cleaned: [], failed: [], partial: false } }
  return { data: {} }
}
const confirmDelBtn = findAll(tree, (n) => n.type === 'button' && n.props.className === 'dsbs-inline-del-confirm')[0]
is('inline delete button reflects drifted confirmed count (1)', Boolean(confirmDelBtn) && textOf(confirmDelBtn).includes('Tap again to delete (1)') && confirmDelBtn.props['data-cooldown'] === 'false')
confirmDelBtn.props.onClick()
await new Promise((r) => setTimeout(r, 25))
tree = panel.render(panelProps)
eq('ONLY confirmed visible id was deleted (s-idle-2 skipped)', deleteCalls.map((c) => c.sessionId), ['s-idle-1'])
eq('stopActivity false when no active sessions selected', deleteCalls[0].stopActivity, false)

// 5. Running session protection: amber Stop & delete strip with 700ms cooldown, never silently stopped!
// Re-enter select mode and pick `s-run` + `s-pin`
const selectBtn2 = findAll(tree, (n) => n.type === 'button' && textOf(n).includes('Select'))[0]
selectBtn2.props.onClick()
tree = panel.render(panelProps)
clickRowByTitle(tree, 'Active Agent')
tree = panel.render(panelProps)
clickRowByTitle(tree, 'Pinned Session')
tree = panel.render(panelProps)
const openDelBtn2 = findDeleteActionBtn(tree)
eq('openDelBtn2 has aria-label Delete (2)', openDelBtn2?.props?.['aria-label'], 'Delete (2)')
openDelBtn2.props.onClick()
tree = panel.render(panelProps)
await new Promise((r) => setTimeout(r, 25))
tree = panel.render(panelProps)

const activeStrip = findAll(tree, (n) => n.props?.className?.includes('dsbs-inline-del-active'))[0]
is('active work amber strip rendered', Boolean(activeStrip) && textOf(activeStrip).includes('Stop & delete (2)') && textOf(activeStrip).includes('Stops 1 active'))
const confirmBtnBlocked = findAll(activeStrip, (n) => n.type === 'button' && n.props.className === 'dsbs-inline-del-confirm')[0]
eq('active delete button blocked during 700ms cooldown', confirmBtnBlocked?.props?.['data-cooldown'], 'true')

await new Promise((r) => setTimeout(r, 720))
tree = panel.render(panelProps)
const confirmBtnReady = findAll(tree, (n) => n.type === 'button' && n.props.className === 'dsbs-inline-del-confirm')[0]
eq('active delete button unlocked after cooldown', confirmBtnReady?.props?.['data-cooldown'], 'false')

// 6. Partial failure (HTTP 200 with partial: true) MUST be reported as partial failure, NOT full success!
deleteCalls.length = 0
toasts.length = 0
apiHandler = async (body) => {
  if (body.action === 'delete' && body.sessionId === 's-run') {
    return { data: { deleted: [], cleaned: [], failed: [{ id: 's-run', message: 'EBUSY' }], partial: true } }
  }
  if (body.action === 'delete') {
    return { data: { deleted: [body.sessionId], cleaned: [], failed: [], partial: false } }
  }
  return { data: {} }
}
confirmBtnReady.props.onClick()
await new Promise((r) => setTimeout(r, 25))
tree = panel.render(panelProps)
const callById = new Map(deleteCalls.map((c) => [c.sessionId, c]))
eq('stopActivity true ONLY for active session s-run', callById.get('s-run')?.stopActivity, true)
eq('stopActivity false for idle session s-pin', callById.get('s-pin')?.stopActivity, false)
eq('partial failure toast shown instead of full success', toasts.at(-1), 'Deleted 1 / 2 sessions (1 failed)')

// 7. Workspace BatchPurgeDialog defaults stop to false and reports partial: true accurately
const menuItems = workspaceDeleteAction.resolve({ workspaceId: 'ws-1', displayTitle: 'Main' })
menuItems[0].run()
const batchDialog = createComponentInstance(registeredBatchDialog)
let batchTree = batchDialog.render(batchProps)
const batchCheckboxes = findAll(batchTree, (n) => n.type === 'input' && n.props.type === 'checkbox')
eq('BatchPurgeDialog stop-activity checkbox defaults to false', batchCheckboxes[1]?.props?.checked, false)
batchCheckboxes[0].props.onChange({ target: { checked: true } })
batchTree = batchDialog.render(batchProps)
deleteCalls.length = 0
toasts.length = 0
apiHandler = async (body) => {
  if (body.action === 'delete' && body.sessionId === 's-ws-2') {
    return { data: { deleted: [], cleaned: [], failed: [{ id: 's-ws-2', message: 'EACCES' }], partial: true } }
  }
  return { data: { deleted: [body.sessionId], cleaned: [], failed: [], partial: false } }
}
const batchConfirmBtn = findAll(batchTree, (n) => n.type === 'button' && n.props.className?.includes('dsbs-btn-danger'))[0]
batchConfirmBtn.props.onClick()
await new Promise((r) => setTimeout(r, 25))
eq('BatchPurgeDialog sends stopActivity: false by default', deleteCalls.every((c) => c.stopActivity === false), true)
eq('BatchPurgeDialog reports partial failure on HTTP 200 partial:true', toasts.at(-1), 'Deleted 1 / 2 sessions (1 failed)')

// 8. Checkbox fill stays on interactive-bg-primary (never white-on-white brand-primary in dark mode)
is(
  'daily-tick-on uses interactive-bg-primary for contrast against white check icon',
  /\.\$\{PREFIX\}-daily-tick-on\{background:var\(--dsw-alias-interactive-bg-primary/.test(source),
)

// 9. DSH 0.4 client contracts: uiSession:sessionStatus, native /api/session.markdown, fork/rewind visible, /workspace fallback avoided
is(
  'injects DSH 0.4 colon-separated uiSession:sessionStatus key',
  source.includes("['uiSession', 'uiSession:sessionStatus']") && !source.includes("'uiSession.sessionStatus'"),
)
is(
  'uses DSH 0.4 native /api/session.markdown export endpoint',
  source.includes('/api/session.markdown?sessionId='),
)
{
  const savedItems = sessionItems
  sessionItems = [
    { id: 's-fork', origin: 'fork', parentId: 's-root', title: 'Forked Chat', displayTitle: 'Forked Chat', updatedAt: now - 1000, running: false, blank: false },
    { id: 's-rewind', origin: 'rewind', parentId: 's-root', title: 'Rewound Chat', displayTitle: 'Rewound Chat', updatedAt: now - 2000, running: false, blank: false },
    { id: 's-side', origin: 'side', parentId: 's-root', title: 'Hidden Side Chat', displayTitle: 'Hidden Side Chat', updatedAt: now - 3000, running: false, blank: false },
    { id: 's-sub', origin: 'subagent', parentId: 's-root', title: 'Hidden Subagent', displayTitle: 'Hidden Subagent', updatedAt: now - 4000, running: false, blank: false },
    { id: 's-untitled-ws', cwd: '/workspace', displayTitle: 'workspace', updatedAt: now - 5000, running: false, blank: false },
  ]
  const dsh04Panel = createComponentInstance(DailyPanel)
  const dsh04Tree = dsh04Panel.render(panelProps)
  const rowTexts = findAll(dsh04Tree, (n) => n.type === 'button' && n.props.className?.includes('dsbs-daily-open')).map(textOf)
  is('independent fork session is shown in Daily', rowTexts.some((t) => t.includes('Forked Chat')))
  is('independent rewind session is shown in Daily', rowTexts.some((t) => t.includes('Rewound Chat')))
  is('side chat is hidden from Daily top-level list', !rowTexts.some((t) => t.includes('Hidden Side Chat')))
  is('subagent is hidden from Daily top-level list', !rowTexts.some((t) => t.includes('Hidden Subagent')))
  is('untitled /workspace session renders Untitled · HH:MM instead of workspace', rowTexts.some((t) => t.includes('Untitled · ')) && !rowTexts.some((t) => t === 'workspace'))
  sessionItems = savedItems
}

// 10. Single-delete partial failure uses only host-confirmed deleted/cleaned IDs, and batch confirm shows linked descendants
is(
  'single-delete removedIds does not unconditionally include sessionId on partial failure',
  !source.includes('const removedIds = new Set([\n              sessionId,'),
)
{
  const prevHandler = apiHandler
  const previewBatchCalls = []
  apiHandler = async (body) => {
    if (body.action === 'preview-batch') {
      previewBatchCalls.push(body.sessionIds)
      return { data: { sessionIds: body.sessionIds, descendants: ['sub-a', 'side-b'], descendantsCount: 2, activeIds: [], totalCount: body.sessionIds.length + 2 } }
    }
    return prevHandler(body)
  }
  const p = createComponentInstance(DailyPanel)
  let t = p.render(panelProps)
  await new Promise((r) => setTimeout(r, 20))
  t = p.render(panelProps)
  const selBtn = findAll(t, (n) => n.type === 'button' && textOf(n).includes('Select'))[0]
  selBtn.props.onClick()
  t = p.render(panelProps)
  const rowBtn = findAll(t, (n) => n.type === 'button' && n.props.className === 'dsbs-daily-open' && textOf(n).includes('Idle One'))[0]
  rowBtn.props.onClick()
  t = p.render(panelProps)
  const delBtn = findDeleteActionBtn(t)
  eq('test #10 delete button aria-label shows Delete (1)', delBtn?.props?.['aria-label'], 'Delete (1)')
  delBtn.props.onClick()
  t = p.render(panelProps)
  await new Promise((r) => setTimeout(r, 25))
  t = p.render(panelProps)
  eq('batch confirm calls preview-batch once', previewBatchCalls.length, 1)
  eq('batch delete does not open modal sheet', findAll(t, (n) => n.props?.className?.includes('dsbs-sheet-backdrop')).length, 0)
  const armedStrip = findAll(t, (n) => n.props?.className?.includes('dsbs-inline-del-armed'))[0]
  is('batch delete renders inline armed strip', Boolean(armedStrip))
  const stripText = textOf(armedStrip)
  is('batch inline strip displays Tap again to delete (1)', stripText.includes('Tap again to delete (1)'))
  is('batch inline strip displays linked sub-sessions count', stripText.includes('+2 sub-session(s)'))
  const confirmBtn10 = findAll(armedStrip, (n) => n.type === 'button' && n.props.className === 'dsbs-inline-del-confirm')[0]
  eq('batch inline strip starts in cooldown', confirmBtn10?.props?.['data-cooldown'], 'true')
  const cancelBtn10 = findAll(armedStrip, (n) => n.type === 'button' && n.props.className === 'dsbs-inline-del-cancel')[0]
  cancelBtn10.props.onClick()
  t = p.render(panelProps)
  eq('clicking cancel disarms inline batch strip', findAll(t, (n) => n.props?.className?.includes('dsbs-inline-del-armed')).length, 0)
  apiHandler = prevHandler
}

// 8. Row action ("...") menu opens as an anchored popover near its trigger button,
//    flips upward near the bottom of the viewport, and clamps horizontally on mobile.
{
  const prevInnerW = sandbox.window.innerWidth
  const prevInnerH = sandbox.window.innerHeight
  try {
    sandbox.window.innerWidth = 1440
    sandbox.window.innerHeight = 900
    const p = createComponentInstance(DailyPanel)
    let t = p.render(panelProps)
    const moreBtn = findAll(t, (n) => n.type === 'button' && n.props.className === 'dsbs-daily-more-btn')[0]
    is('row more button has aria-haspopup="menu"', moreBtn?.props['aria-haspopup'] === 'menu')
    moreBtn.props.onClick({
      stopPropagation() {},
      currentTarget: { getBoundingClientRect: () => ({ top: 260, bottom: 292, left: 210, right: 242, width: 32, height: 32 }) },
    })
    t = p.render(panelProps)
    const pop = findAll(t, (n) => n.type === 'dialog' && n.props.className?.includes('dsbs-popover'))[0]
    is('row action menu renders as dsbs-popover dialog', Boolean(pop))
    eq('desktop popover anchors directly beneath trigger button', pop?.props.style?.top, '296px')
    eq('desktop popover aligns left edge with trigger button', pop?.props.style?.left, '210px')
    const sep = findAll(t, (n) => n.type === 'hr' && n.props.className === 'dsbs-popover-sep')
    eq('row action popover includes section dividers', sep.length, 2)

    // Near bottom-right on mobile viewport -> flips upward and clamps horizontally
    sandbox.window.innerWidth = 390
    sandbox.window.innerHeight = 700
    const pMob = createComponentInstance(DailyPanel)
    let tm = pMob.render(panelProps)
    const moreMob = findAll(tm, (n) => n.type === 'button' && n.props.className === 'dsbs-daily-more-btn')[0]
    moreMob.props.onClick({
      stopPropagation() {},
      currentTarget: { getBoundingClientRect: () => ({ top: 640, bottom: 674, left: 344, right: 378, width: 34, height: 34 }) },
    })
    tm = pMob.render(panelProps)
    const popMob = findAll(tm, (n) => n.type === 'dialog' && n.props.className?.includes('dsbs-popover'))[0]
    const mobTop = Number.parseInt(popMob?.props.style?.top || '0', 10)
    const mobLeft = Number.parseInt(popMob?.props.style?.left || '0', 10)
    is('mobile popover near bottom flips above trigger', mobTop > 0 && mobTop < 640)
    is('mobile popover clamps inside narrow viewport', mobLeft >= 8 && mobLeft + 220 <= 390 - 8)
  } finally {
    sandbox.window.innerWidth = prevInnerW
    sandbox.window.innerHeight = prevInnerH
  }
}

// 11. Native row menu parity: Rename, Mark as unread, Fork session, Copy Session ID, Archive (+ active confirm) & Archived filter + Unarchive
{
  const p = createComponentInstance(DailyPanel)
  let t = p.render(panelProps)
  const openMenuFor = (title) => {
    const btn = findAll(t, (n) => n.type === 'button' && n.props.className === 'dsbs-daily-more-btn' && String(n.props['aria-label'] || '').startsWith(title))[0]
    is(`found more button for ${title}`, Boolean(btn))
    btn.props.onClick({
      stopPropagation() {},
      currentTarget: { getBoundingClientRect: () => ({ top: 100, bottom: 132, left: 100, right: 132, width: 32, height: 32 }) },
    })
    t = p.render(panelProps)
    return findAll(t, (n) => n.type === 'button' && n.props.role === 'menuitem')
  }

  // Copy Session ID
  let items = openMenuFor('Idle One')
  const copyBtn = items.find((b) => textOf(b).includes('Copy Session ID'))
  is('menu shows Copy Session ID', Boolean(copyBtn))
  copyBtn.props.onClick()
  await new Promise((r) => setTimeout(r, 10))
  eq('Copy Session ID writes id to clipboard', copiedTexts.at(-1), 's-idle-1')
  t = p.render(panelProps)

  // Mark as unread
  items = openMenuFor('Idle One')
  const markBtn = items.find((b) => textOf(b).includes('Mark as unread'))
  is('menu shows Mark as unread', Boolean(markBtn))
  markBtn.props.onClick()
  await new Promise((r) => setTimeout(r, 10))
  eq('Mark as unread calls sessionStatus.mark(id, true)', markCalls.at(-1), { sessionId: 's-idle-1', unread: true })
  t = p.render(panelProps)

  // Fork session
  items = openMenuFor('Idle One')
  const forkBtn = items.find((b) => textOf(b).includes('Fork session'))
  is('menu shows Fork session', Boolean(forkBtn))
  forkBtn.props.onClick()
  await new Promise((r) => setTimeout(r, 10))
  eq('Fork session calls uiWorkspace.forkSession', forkCalls.at(-1), { sessionId: 's-idle-1', opts: { allowMigration: false } })
  t = p.render(panelProps)

  // Rename session via compact modal sheet
  items = openMenuFor('Idle One')
  const renameBtn = items.find((b) => textOf(b).includes('Rename'))
  is('menu shows Rename', Boolean(renameBtn))
  renameBtn.props.onClick()
  t = p.render(panelProps)
  const renameInput = findAll(t, (n) => n.type === 'input' && n.props.className === 'dsbs-sheet-input')[0]
  eq('Rename input prefilled with current title', renameInput?.props.value, 'Idle One')
  renameInput.props.onChange({ target: { value: 'Renamed One' } })
  t = p.render(panelProps)
  const saveRenameBtn = findAll(t, (n) => n.type === 'button' && n.props.className === 'dsbs-sheet-commit')[0]
  saveRenameBtn.props.onClick()
  await new Promise((r) => setTimeout(r, 10))
  eq('Rename calls sessions.using -> session.rename', renameCalls.at(-1), { sessionId: 's-idle-1', title: 'Renamed One' })
  t = p.render(panelProps)

  // Archive active session triggers confirmation sheet, then retries with { stopActivity: true }
  archiveRefuseActiveOnce = true
  items = openMenuFor('Active Agent')
  const archiveBtn = items.find((b) => textOf(b).includes('Archive session'))
  is('menu shows Archive session', Boolean(archiveBtn))
  archiveBtn.props.onClick()
  await new Promise((r) => setTimeout(r, 10))
  t = p.render(panelProps)
  const confirmArchiveBtn = findAll(t, (n) => n.type === 'button' && textOf(n).includes('Stop and archive'))[0]
  is('active archive refusal opens Stop and archive confirm sheet', Boolean(confirmArchiveBtn))
  confirmArchiveBtn.props.onClick()
  await new Promise((r) => setTimeout(r, 10))
  eq('Stop and archive retries with stopActivity: true', archiveCalls.at(-1), { sessionId: 's-run', opts: { stopActivity: true } })
  t = p.render(panelProps)

  // Archived session is hidden from default Daily list and visible under Archived filter with Unarchive action
  const visibleDefault = findAll(t, (n) => n.type === 'button' && n.props.className === 'dsbs-daily-open').map(textOf)
  is('archived session is hidden from default Daily list', !visibleDefault.some((x) => x.includes('Active Agent')))
  const filterBtn = findAll(t, (n) => n.type === 'button' && n.props['aria-label'] === 'Search & filters')[0]
  filterBtn.props.onClick({ currentTarget: { getBoundingClientRect: () => ({ top: 40, bottom: 72, left: 200, right: 232, width: 32, height: 32 }) } })
  t = p.render(panelProps)
  const archivedFilterOpt = findAll(t, (n) => n.type === 'button' && n.props.role === 'menuitemradio' && textOf(n).includes('Archived (1)'))[0]
  is('Filters popover includes Archived (1) option', Boolean(archivedFilterOpt))
  archivedFilterOpt.props.onClick()
  t = p.render(panelProps)
  const closeFilterBtn = findAll(t, (n) => n.type === 'button' && n.props.className === 'dsbs-sheet-commit')[0]
  closeFilterBtn.props.onClick()
  t = p.render(panelProps)
  const visibleArchived = findAll(t, (n) => n.type === 'button' && n.props.className === 'dsbs-daily-open').map(textOf)
  is('Archived filter displays archived session', visibleArchived.some((x) => x.includes('Active Agent')))
  const archivedItems = openMenuFor('Active Agent')
  const unarchiveBtn = archivedItems.find((b) => textOf(b).includes('Unarchive session'))
  is('archived row menu shows Unarchive session', Boolean(unarchiveBtn))
  is('archived row menu hides Pin', !archivedItems.some((b) => textOf(b).includes('Pin')))
  unarchiveBtn.props.onClick()
  await new Promise((r) => setTimeout(r, 10))
  eq('Unarchive calls uiWorkspace.unarchiveSession', unarchiveCalls.at(-1), 's-run')
  archivedSessionIds = []
}

// 12. Shift+click selects contiguous visible range in Select mode
{
  const p = createComponentInstance(DailyPanel)
  let t = p.render(panelProps)
  const selBtn = findAll(t, (n) => n.type === 'button' && textOf(n).includes('Select'))[0]
  selBtn.props.onClick()
  t = p.render(panelProps)
  const rows = () => findAll(t, (n) => n.type === 'button' && n.props.className === 'dsbs-daily-open')
  const r0 = rows()
  eq('select mode shows 3 rows in visual order', r0.length, 3)
  // Click first row (Pinned Session), then Shift+click 3rd row (Active Agent) -> selects all 3
  r0[0].props.onClick({ shiftKey: false })
  t = p.render(panelProps)
  rows()[2].props.onClick({ shiftKey: true })
  t = p.render(panelProps)
  const delBtn = findDeleteActionBtn(t)
  eq('Shift+click selects full range across 3 rows', delBtn?.props?.['aria-label'], 'Delete (3)')
  is('Shift+click updates master label to 3 selected', textOf(findMasterBtn(t)).includes('3 selected'))
}

// 13. BroadcastChannel syncs tag/note updates across open tabs
{
  is('plugin opens dsh-better-sessions:meta BroadcastChannel', broadcastChannels.some((c) => c.name === 'dsh-better-sessions:meta'))
  const ch = broadcastChannels.find((c) => c.name === 'dsh-better-sessions:meta')
  ch.deliver({ type: 'meta-update', sessionId: 's-idle-1', meta: { pinned: false, tags: ['synced'], note: 'from tab B' } })
  const p = createComponentInstance(DailyPanel)
  const t = p.render(panelProps)
  const allText = textOf(t)
  is('BroadcastChannel meta-update renders synced tag in Daily list', allText.includes('#synced'))
  is('BroadcastChannel meta-update renders synced note in Daily list', allText.includes('from tab B'))
  ch.deliver({ type: 'meta-delete', ids: ['s-idle-1'] })
  const tAfter = p.render(panelProps)
  is('BroadcastChannel meta-delete clears removed tag', !textOf(tAfter).includes('#synced'))
}

// 14. Search input matches Session ID directly
{
  const p = createComponentInstance(DailyPanel)
  let t = p.render(panelProps)
  const searchInput = findAll(t, (n) => n.type === 'input' && n.props.type === 'search')[0]
  searchInput.props.onChange({ target: { value: 's-idle-1' } })
  t = p.render(panelProps)
  const rows = findAll(t, (n) => n.type === 'button' && n.props.className === 'dsbs-daily-open').map(textOf)
  eq('Session ID query matches single target row', rows.length, 1)
  is('Session ID query returns Idle One', rows[0]?.includes('Idle One'))
}

// 15. Active & unread filter shows only active/unread sessions
{
  const p = createComponentInstance(DailyPanel)
  let t = p.render(panelProps)
  const filterBtn = findAll(t, (n) => n.type === 'button' && n.props['aria-label'] === 'Search & filters')[0]
  filterBtn.props.onClick({ currentTarget: { getBoundingClientRect: () => ({ top: 40, bottom: 72, left: 200, right: 232, width: 32, height: 32 }) } })
  t = p.render(panelProps)
  const activeOpt = findAll(t, (n) => n.type === 'button' && n.props.role === 'menuitemradio' && textOf(n).includes('Active & unread'))[0]
  is('Filters popover includes Active & unread option', Boolean(activeOpt))
  activeOpt.props.onClick()
  t = p.render(panelProps)
  const closeBtn = findAll(t, (n) => n.type === 'button' && n.props.className === 'dsbs-sheet-commit')[0]
  closeBtn.props.onClick()
  t = p.render(panelProps)
  const rows = findAll(t, (n) => n.type === 'button' && n.props.className === 'dsbs-daily-open').map(textOf)
  eq('Active & unread filter keeps only running session', rows.length, 1)
  is('Active & unread filter displays Active Agent', rows[0]?.includes('Active Agent'))
}

// 16. Batch Archive in Select mode + 6s Undo button in toast restores archived sessions
{
  const unarchiveCountBefore = unarchiveCalls.length
  const p = createComponentInstance(DailyPanel)
  let t = p.render(panelProps)
  const selBtn = findAll(t, (n) => n.type === 'button' && textOf(n).includes('Select'))[0]
  selBtn.props.onClick()
  t = p.render(panelProps)
  const idleRow = findAll(t, (n) => n.type === 'button' && n.props.className === 'dsbs-daily-open' && textOf(n).includes('Idle One'))[0]
  idleRow.props.onClick({ shiftKey: false })
  t = p.render(panelProps)
  const batchArchiveBtn = findArchiveActionBtn(t)
  is('Select header shows batch Archive icon button', Boolean(batchArchiveBtn) && batchArchiveBtn.props['aria-label'] === 'Archive (1)')
  batchArchiveBtn.props.onClick()
  await new Promise((r) => setTimeout(r, 15))
  is('batch Archive archived s-idle-1', archivedSessionIds.includes('s-idle-1'))
  const lastToast = toastElements.at(-1)
  const undoBtn = lastToast?.children?.find((c) => c.tag === 'button' && c.textContent === 'Undo')
  is('Archive toast exposes clickable Undo button', Boolean(undoBtn))
  undoBtn.click()
  await new Promise((r) => setTimeout(r, 15))
  is('Clicking Undo in archive toast calls unarchiveSession', unarchiveCalls.length === unarchiveCountBefore + 1 && unarchiveCalls.at(-1) === 's-idle-1')
  is('Undo restores s-idle-1 out of archivedSessionIds', !archivedSessionIds.includes('s-idle-1'))
}

// 17. Partial batch delete failure keeps only failed sessions selected in Select mode,
//     with inline Stop & delete amber strip, 700ms cooldown guard, and targeted stopActivity
{
  const prevHandler = apiHandler
  const deletePayloads = []
  apiHandler = async (body) => {
    if (body.action === 'delete') {
      deletePayloads.push(body)
      if (body.sessionId === 's-run') {
        return { status: 409, body: { ok: false, error: { code: 'SESSION_ACTIVE', message: 'active' } } }
      }
      return { data: { deleted: [body.sessionId], cleaned: [], failed: [], partial: false } }
    }
    return prevHandler(body)
  }
  const p = createComponentInstance(DailyPanel)
  let t = p.render(panelProps)
  const selBtn = findAll(t, (n) => n.type === 'button' && textOf(n).includes('Select'))[0]
  selBtn.props.onClick()
  t = p.render(panelProps)
  const rows = findAll(t, (n) => n.type === 'button' && n.props.className === 'dsbs-daily-open')
  rows.find((r) => textOf(r).includes('Idle One')).props.onClick({ shiftKey: false })
  t = p.render(panelProps)
  findAll(t, (n) => n.type === 'button' && n.props.className === 'dsbs-daily-open').find((r) => textOf(r).includes('Active Agent')).props.onClick({ shiftKey: false })
  t = p.render(panelProps)
  const delBtn = findDeleteActionBtn(t)
  eq('test #17 delete button aria-label shows Delete (2)', delBtn?.props?.['aria-label'], 'Delete (2)')
  delBtn.props.onClick()
  t = p.render(panelProps)
  await new Promise((r) => setTimeout(r, 25))
  t = p.render(panelProps)
  const armedActive = findAll(t, (n) => n.props?.className?.includes('dsbs-inline-del-active'))[0]
  is('batch delete with active session renders amber Stop & delete strip', Boolean(armedActive) && textOf(armedActive).includes('Stop & delete (2)') && textOf(armedActive).includes('Stops 1 active'))
  const confirmDuringCooldown = findAll(armedActive, (n) => n.type === 'button' && n.props.className === 'dsbs-inline-del-confirm')[0]
  eq('active batch delete starts in cooldown', confirmDuringCooldown?.props?.['data-cooldown'], 'true')
  confirmDuringCooldown.props.onClick()
  eq('clicking confirm during cooldown does not delete', deletePayloads.length, 0)
  await new Promise((r) => setTimeout(r, 720))
  t = p.render(panelProps)
  const confirmDelBtn = findAll(t, (n) => n.type === 'button' && n.props.className === 'dsbs-inline-del-confirm')[0]
  eq('active batch delete unlocks after 700ms cooldown', confirmDelBtn?.props?.['data-cooldown'], 'false')
  confirmDelBtn.props.onClick()
  await new Promise((r) => setTimeout(r, 25))
  t = p.render(panelProps)
  const idlePayload = deletePayloads.find((d) => d.sessionId === 's-idle-1')
  const runPayload = deletePayloads.find((d) => d.sessionId === 's-run')
  eq('batch delete passes stopActivity:false for idle session', idlePayload?.stopActivity, false)
  eq('batch delete passes stopActivity:true only for active session', runPayload?.stopActivity, true)
  const retryDelBtn = findDeleteActionBtn(t)
  is('partial batch delete keeps failed session selected in Select mode', retryDelBtn?.props?.['aria-label'] === 'Delete (1)')
  apiHandler = prevHandler
}

// 18. P1: Inline batch delete stays blocked while preview-batch is loading or failed,
//     Retry arms once ready, and changing selection auto-disarms
{
  const prevHandler = apiHandler
  let failOnce = true
  apiHandler = async (body) => {
    if (body.action === 'preview-batch') {
      if (failOnce) {
        failOnce = false
        return { status: 500, body: { ok: false, error: { code: 'INTERNAL_ERROR', message: 'boom' } } }
      }
      return { data: { sessionIds: body.sessionIds, descendants: ['sub-1'], descendantsCount: 1, activeIds: [], totalCount: 2 } }
    }
    return prevHandler(body)
  }
  const p = createComponentInstance(DailyPanel)
  let t = p.render(panelProps)
  findAll(t, (n) => n.type === 'button' && textOf(n).includes('Select'))[0].props.onClick()
  t = p.render(panelProps)
  findAll(t, (n) => n.type === 'button' && n.props.className === 'dsbs-daily-open' && textOf(n).includes('Idle One'))[0].props.onClick({ shiftKey: false })
  t = p.render(panelProps)
  findDeleteActionBtn(t).props.onClick()
  t = p.render(panelProps)
  const loadingStatus = findAll(t, (n) => n.props?.className?.includes('dsbs-daily-batch-del-status'))[0]
  is('loading preview-batch renders Checking… inline status', Boolean(loadingStatus) && textOf(loadingStatus).includes('Checking'))
  eq('no confirm button rendered while preview-batch is loading', findAll(t, (n) => n.type === 'button' && n.props.className === 'dsbs-inline-del-confirm').length, 0)
  await new Promise((r) => setTimeout(r, 25))
  t = p.render(panelProps)
  const errStrip = findAll(t, (n) => n.props?.className?.includes('dsbs-daily-batch-del-err'))[0]
  is('preview-batch failure renders inline error strip', Boolean(errStrip))
  eq('no confirm button rendered when preview-batch fails', findAll(t, (n) => n.type === 'button' && n.props.className === 'dsbs-inline-del-confirm').length, 0)
  const retryBtn = findAll(errStrip, (n) => n.type === 'button' && textOf(n).trim() === 'Retry')[0]
  is('preview-batch failure renders Retry button', Boolean(retryBtn))
  retryBtn.props.onClick()
  t = p.render(panelProps)
  await new Promise((r) => setTimeout(r, 25))
  t = p.render(panelProps)
  const readyStrip = findAll(t, (n) => n.props?.className?.includes('dsbs-inline-del-armed'))[0]
  is('Retry arms inline batch delete strip once preview succeeds', Boolean(readyStrip) && textOf(readyStrip).includes('Tap again to delete (1)') && textOf(readyStrip).includes('+1 sub-session(s)'))
  // Changing selection automatically disarms the inline strip (and clears its timers)
  findAll(t, (n) => n.type === 'button' && n.props.className === 'dsbs-daily-open' && textOf(n).includes('Active Agent'))[0].props.onClick({ shiftKey: false })
  t = p.render(panelProps)
  eq('changing selection auto-disarms inline batch delete strip', findAll(t, (n) => n.props?.className?.includes('dsbs-inline-del-armed')).length, 0)
  apiHandler = prevHandler
}

// 19. P2: Live workspaces.list.pinnedSessionIds drives pin display & Archive/Undo syncs both native and disk metadata pins
{
  const prevHandler = apiHandler
  const setMetaCalls = []
  apiHandler = async (body) => {
    if (body.action === 'set-meta') {
      setMetaCalls.push(body)
      return { data: { sessionId: body.sessionId, meta: { pinned: body.pinned === true, tags: ['ops'], note: 'keep' } } }
    }
    return prevHandler(body)
  }
  pinnedSessionIdsOverride = ['s-pin']
  const pinCountBefore = pinCalls.length
  const p = createComponentInstance(DailyPanel)
  let t = p.render(panelProps)
  const morePinBtn = findAll(t, (n) => n.type === 'button' && n.props.className === 'dsbs-daily-more-btn' && String(n.props['aria-label'] || '').startsWith('Pinned Session'))[0]
  morePinBtn.props.onClick({
    stopPropagation() {},
    currentTarget: { getBoundingClientRect: () => ({ top: 100, bottom: 132, left: 100, right: 132, width: 32, height: 32 }) },
  })
  t = p.render(panelProps)
  const archiveBtn = findAll(t, (n) => n.type === 'button' && n.props.role === 'menuitem' && textOf(n).includes('Archive session'))[0]
  archiveBtn.props.onClick()
  await new Promise((r) => setTimeout(r, 20))
  eq('archiving pinned session drops native pin immediately', pinnedSessionIdsOverride, [])
  eq('archiving pinned session clears disk metadata pin', setMetaCalls.at(-1), { action: 'set-meta', sessionId: 's-pin', pinned: false })
  const undoBtn = toastElements.at(-1)?.children?.find((c) => c.tag === 'button' && c.textContent === 'Undo')
  is('Archive Undo button present for pinned session', Boolean(undoBtn))
  undoBtn.click()
  await new Promise((r) => setTimeout(r, 20))
  is('Archive Undo restores native pin via uiWorkspace.pinSession', pinCalls.length === pinCountBefore + 1 && pinCalls.at(-1) === 's-pin')
  eq('Archive Undo restores disk metadata pin', setMetaCalls.at(-1), { action: 'set-meta', sessionId: 's-pin', pinned: true })
  eq('pinnedSessionIds contains s-pin again after Undo', pinnedSessionIdsOverride, ['s-pin'])
  pinnedSessionIdsOverride = null
  apiHandler = prevHandler
}

// 20. Unified 2-tap inline delete (Daily popover + Native PurgeMenuItem): normal, active+descendants, cooldown, cancel, pending, SESSION_ACTIVE race
{
  const prevHandler = apiHandler
  let previewResponse = { sessionId: 's-idle-1', found: true, pending: false, active: false, resident: true, descendants: [] }
  let rejectActiveOnce = false
  apiHandler = async (body) => {
    if (body.action === 'preview') return { data: previewResponse }
    if (body.action === 'delete') {
      if (rejectActiveOnce && body.stopActivity !== true) {
        rejectActiveOnce = false
        return { status: 409, body: { ok: false, error: { code: 'SESSION_ACTIVE', message: 'active' } } }
      }
      return { data: { deleted: [body.sessionId], cleaned: [], failed: [], partial: false } }
    }
    return prevHandler(body)
  }

  const p = createComponentInstance(DailyPanel)
  let t = p.render(panelProps)
  const openMore = (title) => {
    const btn = findAll(t, (n) => n.type === 'button' && n.props.className === 'dsbs-daily-more-btn' && String(n.props['aria-label'] || '').startsWith(title))[0]
    btn.props.onClick({
      stopPropagation() {},
      currentTarget: { getBoundingClientRect: () => ({ top: 100, bottom: 132, left: 100, right: 132, width: 32, height: 32 }) },
    })
    t = p.render(panelProps)
  }

  // 20a. Normal session: idle row says plain "Delete" (no ellipsis, no size), 1st tap arms inline, cooldown blocks immediate click, cancel resets, 2nd tap after cooldown deletes with force:true
  openMore('Idle One')
  const idleDelBtn = findAll(t, (n) => n.type === 'button' && n.props.role === 'menuitem' && textOf(n).trim() === 'Delete')[0]
  is('inline delete idle label is plain Delete without ellipsis or size', Boolean(idleDelBtn))
  deleteCalls.length = 0
  idleDelBtn.props.onClick({ stopPropagation() {} })
  await new Promise((r) => setTimeout(r, 15))
  t = p.render(panelProps)
  const armedBtn1 = findAll(t, (n) => n.type === 'button' && n.props.className === 'dsbs-inline-del-confirm')[0]
  is('1st tap arms inline with Tap again to delete', Boolean(armedBtn1) && textOf(armedBtn1).includes('Tap again to delete'))
  eq('armed button starts in cooldown', armedBtn1?.props?.['data-cooldown'], 'true')
  armedBtn1.props.onClick({ stopPropagation() {} })
  eq('immediate tap during 350ms cooldown does not delete', deleteCalls.length, 0)

  // Cancel button disarms back to idle while keeping menu open
  const cancelInlineBtn = findAll(t, (n) => n.type === 'button' && n.props.className === 'dsbs-inline-del-cancel')[0]
  cancelInlineBtn.props.onClick({ stopPropagation() {} })
  t = p.render(panelProps)
  is('cancel returns row to idle Delete without closing popover', findAll(t, (n) => n.type === 'button' && textOf(n).trim() === 'Delete').length === 1)

  // Re-arm and confirm after 350ms cooldown
  findAll(t, (n) => n.type === 'button' && textOf(n).trim() === 'Delete')[0].props.onClick({ stopPropagation() {} })
  await new Promise((r) => setTimeout(r, 390))
  t = p.render(panelProps)
  const readyBtn1 = findAll(t, (n) => n.type === 'button' && n.props.className === 'dsbs-inline-del-confirm')[0]
  eq('normal cooldown clears after 350ms', readyBtn1?.props?.['data-cooldown'], 'false')
  readyBtn1.props.onClick({ stopPropagation() {} })
  await new Promise((r) => setTimeout(r, 15))
  t = p.render(panelProps)
  eq('2nd tap sends delete with confirm:true force:true stopActivity:false', deleteCalls.at(-1), {
    action: 'delete', sessionId: 's-idle-1', confirm: true, force: true, stopActivity: false,
  })
  eq('popover closes after delete', findAll(t, (n) => n.type === 'dialog').length, 0)

  // 20b. Active session with 2 sub-sessions: arms with Stop & delete, sub-line, and 700ms cooldown; 2nd tap sends stopActivity:true
  previewResponse = { sessionId: 's-run', found: true, pending: false, active: true, needsStop: true, resident: true, descendants: ['sub-1', 'sub-2'] }
  openMore('Active Agent')
  deleteCalls.length = 0
  findAll(t, (n) => n.type === 'button' && textOf(n).trim() === 'Delete')[0].props.onClick({ stopPropagation() {} })
  await new Promise((r) => setTimeout(r, 15))
  t = p.render(panelProps)
  const armedActive = findAll(t, (n) => n.type === 'button' && n.props.className === 'dsbs-inline-del-confirm')[0]
  is('active session arms with Stop & delete + sub-session count', Boolean(armedActive) && textOf(armedActive).includes('Stop & delete') && textOf(armedActive).includes('+2 sub-session(s)'))
  await new Promise((r) => setTimeout(r, 400))
  t = p.render(panelProps)
  eq('active session stays in cooldown past 400ms (700ms guard)', findAll(t, (n) => n.type === 'button' && n.props.className === 'dsbs-inline-del-confirm')[0]?.props?.['data-cooldown'], 'true')
  await new Promise((r) => setTimeout(r, 340))
  t = p.render(panelProps)
  const readyActive = findAll(t, (n) => n.type === 'button' && n.props.className === 'dsbs-inline-del-confirm')[0]
  eq('active session unlocks after 700ms cooldown', readyActive?.props?.['data-cooldown'], 'false')
  readyActive.props.onClick({ stopPropagation() {} })
  await new Promise((r) => setTimeout(r, 15))
  t = p.render(panelProps)
  eq('active 2nd tap sends stopActivity:true', deleteCalls.at(-1), {
    action: 'delete', sessionId: 's-run', confirm: true, force: true, stopActivity: true,
  })

  // 20c. Pending session closes menu and shows toast instead of arming
  previewResponse = { sessionId: 's-idle-1', found: true, pending: true, active: false, descendants: [] }
  toasts.length = 0
  openMore('Idle One')
  findAll(t, (n) => n.type === 'button' && textOf(n).trim() === 'Delete')[0].props.onClick({ stopPropagation() {} })
  await new Promise((r) => setTimeout(r, 15))
  t = p.render(panelProps)
  eq('pending session closes popover without arming', findAll(t, (n) => n.type === 'dialog').length, 0)
  is('pending session shows pending toast', toasts.at(-1)?.includes('unmaterialized content'))

  // 20d. Race condition: session becomes active after preview -> SESSION_ACTIVE re-arms inline into Stop & delete
  previewResponse = { sessionId: 's-idle-1', found: true, pending: false, active: false, descendants: [] }
  rejectActiveOnce = true
  openMore('Idle One')
  findAll(t, (n) => n.type === 'button' && textOf(n).trim() === 'Delete')[0].props.onClick({ stopPropagation() {} })
  await new Promise((r) => setTimeout(r, 390))
  t = p.render(panelProps)
  findAll(t, (n) => n.type === 'button' && n.props.className === 'dsbs-inline-del-confirm')[0].props.onClick({ stopPropagation() {} })
  await new Promise((r) => setTimeout(r, 20))
  t = p.render(panelProps)
  const rearmed = findAll(t, (n) => n.type === 'button' && n.props.className === 'dsbs-inline-del-confirm')[0]
  is('SESSION_ACTIVE race re-arms inline into Stop & delete', Boolean(rearmed) && textOf(rearmed).includes('Stop & delete'))

  // 20e. Native sidebar PurgeMenuItem keeps menu open on 1st tap and closes menu on 2nd tap
  let nativeMenuOpen = true
  previewResponse = { sessionId: 's-idle-1', found: true, pending: false, active: false, descendants: [] }
  const nativeComp = createComponentInstance(registeredNativeDelete)
  const nProps = { ...nativeDeleteProps, sessionId: 's-idle-1', useMenuOpenState: () => [nativeMenuOpen, (v) => { nativeMenuOpen = v }] }
  let nt = nativeComp.render(nProps)
  deleteCalls.length = 0
  findAll(nt, (n) => n.type === 'button' && n.props.className === 'dsbs-item')[0].props.onClick({ stopPropagation() {} })
  await new Promise((r) => setTimeout(r, 390))
  nt = nativeComp.render(nProps)
  eq('native sidebar menu stays open while armed', nativeMenuOpen, true)
  findAll(nt, (n) => n.type === 'button' && n.props.className === 'dsbs-inline-del-confirm')[0].props.onClick({ stopPropagation() {} })
  await new Promise((r) => setTimeout(r, 15))
  eq('native sidebar menu closes after 2nd tap delete', nativeMenuOpen, false)
  eq('native sidebar 2nd tap deletes with force:true', deleteCalls.at(-1)?.force, true)

  apiHandler = prevHandler
}

if (fail.length) {
  console.error('FAIL')
  for (const f of fail) console.error(' - ' + f)
  process.exit(1)
}
console.log('all client daily safety and UX regression assertions passed')
