/**
 * dsh-better-sessions — Host half (v2.1.1 for DSH 0.4+).
 *
 * One authenticated route, `POST /api/better-sessions`, registered on the
 * Connection service's owner-only Fetch channel so the same signed browser
 * cookie, Host/Origin fence and launch-token admission that protect `/api`
 * also protect destructive operations, metadata writes, and search queries.
 *
 * v2 delegates core storage primitives to DSH 0.4 native services:
 *   - Permanent deletion + cross-process write locking: `ctx.workspaceRegistry.deleteSession()`
 *   - Full-text message search: `ctx.sessionSearch`
 *   - Markdown export: DSH native `GET /api/session.markdown?sessionId=...` (browser-side)
 *
 * While upstream `#16727` gaps remain in DSH 0.4.0-rc.1, this host keeps:
 *   - Pre-mutation preview and explicit opt-in checks (active work & loaded sessions)
 *   - Live-session release before invoking `deleteSession()`
 *   - Post-delete cleanup for `session_projcache`, schedules, spill files, plugin
 *     metadata (`.dsh-session-meta.json`), and `api-session/removed` broadcasts.
 *
 * No shared service is monkey-patched. Every optional capability is feature-detected
 * at call time.
 *
 * @module dsh-better-sessions
 */

import { createHash, randomUUID } from 'node:crypto'
import { homedir, tmpdir } from 'node:os'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { lstat, mkdir, readdir, readFile, rename, rm, unlink, writeFile } from 'node:fs/promises'

/** The exact route this bundle owns, on the shared owner-only `/api` channel. */
export const ROUTE_PATH = '/api/better-sessions'

/** Services that must exist before the plugin activates. */
export const inject = ['connection', 'sessions', 'sessionPersistence', 'workspaceRegistry']

/** Bound the JSON envelope before parsing. */
const MAX_BODY_BYTES = 64 * 1024

/** A session id must be one addressable path segment and nothing else. */
const SESSION_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,199}$/

/** Prefix DSH gives the projection-cache document of one session. */
const PROJ_CACHE_DIR = ['storages', 'session_projcache', 'sessions']

/** Where plugin display settings live under DSH_HOME. */
const SETTINGS_FILE = ['storages', 'better_sessions', 'settings.json']

/** Legacy settings path from the previous `dsh-session-wipe` package name. */
const LEGACY_SETTINGS_FILE = ['storages', 'session_wipe', 'settings.json']

/** Allowed UI language overrides (`auto` follows DSH's own active locale). */
const LANGUAGES = new Set(['auto', 'tr'])

/** Allowed left-sidebar modes (`native` keeps DSH's default list; `daily` swaps in Daily). */
const SIDEBAR_MODES = new Set(['native', 'daily'])

/** Semantic fields for DSH 0.4 `ctx.sessionSearch`. */
const ALL_SEARCH_FIELDS = ['title', 'prompt', 'response', 'thinking', 'tool-call', 'tool-result']
const MESSAGE_SEARCH_FIELDS = ['prompt', 'response']

/* ------------------------------------------------------------------ */
/* Errors                                                              */
/* ------------------------------------------------------------------ */

/** A refusal or failure with a stable, UI-facing code and HTTP status. */
export class SessionPurgeError extends Error {
  /**
   * @param {string} code - stable machine-readable code.
   * @param {string} message - human-readable explanation.
   * @param {number} [status] - HTTP status for the route.
   * @param {Record<string, unknown>} [details] - optional structured facts.
   */
  constructor(code, message, status = 400, details) {
    super(message)
    this.name = 'SessionPurgeError'
    this.code = code
    this.status = status
    if (details !== undefined) this.details = details
  }
}

/** @param {unknown} error @returns {string} a diagnostic string. */
function messageOf(error) {
  return error instanceof Error ? error.message : String(error)
}

/** @param {unknown} error @returns {boolean} whether this is an ENOENT-class miss. */
function isMissing(error) {
  return error instanceof Error && /** @type {{ code?: string }} */ (error).code === 'ENOENT'
}

/* ------------------------------------------------------------------ */
/* Path helpers                                                        */
/* ------------------------------------------------------------------ */

/**
 * Whether `target` is strictly inside `root`, compared lexically on absolute paths.
 * @param {string} root - absolute root directory.
 * @param {string} target - absolute candidate path.
 * @returns {boolean} true when target is a strict descendant of root.
 */
export function isInside(root, target) {
  if (typeof root !== 'string' || typeof target !== 'string') return false
  if (!isAbsolute(root) || !isAbsolute(target)) return false
  const rel = relative(resolve(root), resolve(target))
  return rel !== '' && rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel)
}

/** The DSH home this process runs against. */
export function dshHome() {
  const configured = process.env.DSH_HOME
  if (typeof configured === 'string' && configured.trim() !== '') return resolve(configured)
  return join(homedir(), '.dsh')
}

/**
 * The persistence root: the backend's own configured root when it exposes one,
 * otherwise the conventional `<DSH_HOME>/sessions` layout.
 * @param {object | undefined} persistence - the session persistence service.
 * @returns {string} an absolute root directory.
 */
export function sessionsRoot(persistence) {
  const configured = persistence?.root
  if (typeof configured === 'string' && isAbsolute(configured)) return resolve(configured)
  const nested = persistence?.config?.root
  if (typeof nested === 'string' && isAbsolute(nested)) return resolve(nested)
  return join(dshHome(), 'sessions')
}

/* ------------------------------------------------------------------ */
/* Service probes                                                      */
/* ------------------------------------------------------------------ */

/** @param {object} ctx @param {string} name @returns {any} the service or undefined. */
function service(ctx, name) {
  try {
    return typeof ctx?.get === 'function' ? ctx.get(name) : undefined
  } catch {
    return undefined
  }
}

/**
 * Whether a registry-global id set contains one id, read defensively.
 * @param {object | undefined} registry - the workspace registry service.
 * @param {'pinnedSessionIds' | 'archivedSessionIds'} field - the id set to read.
 * @param {string} id - session identity.
 * @returns {boolean}
 */
function includes(registry, field, id) {
  if (registry === undefined) return false
  let value
  try {
    value = registry[field]
  } catch {
    return false
  }
  return Array.isArray(value) && value.includes(id)
}

/**
 * Whether this process currently holds a live session entry.
 * @param {object} ctx - host context.
 * @param {string} id - session identity.
 * @returns {boolean}
 */
function isResident(ctx, id) {
  const sessions = service(ctx, 'sessions')
  if (sessions === undefined || typeof sessions.get !== 'function') return false
  try {
    return sessions.get(id) !== undefined
  } catch {
    return false
  }
}

/**
 * Work families this session still runs, asked through DSH's `workspace/session-activity` waterfall.
 * @param {object} ctx - host context.
 * @param {string} id - session identity.
 * @returns {Promise<Array<{kind: string, items: Array<{id?: string, label?: string}>}>>}
 */
async function activityOf(ctx, id) {
  if (typeof ctx?.waterfall !== 'function') return []
  let entries
  try {
    entries = await ctx.waterfall('workspace/session-activity', { sessionId: id }, () => Promise.resolve([]))
  } catch (error) {
    throw new SessionPurgeError(
      'ACTIVITY_CHECK_FAILED',
      `Could not verify running work for session "${id}": ${messageOf(error)}`,
      500,
    )
  }
  if (!Array.isArray(entries)) return []
  return entries
    .filter((entry) => entry !== null && typeof entry === 'object')
    .map((entry) => ({
      kind: typeof entry.kind === 'string' && entry.kind !== '' ? entry.kind : 'other',
      items: Array.isArray(entry.items)
        ? entry.items.map((item) => ({
          ...(item !== null && typeof item === 'object' && typeof item.id === 'string' ? { id: item.id } : {}),
          ...(item !== null && typeof item === 'object' && typeof item.label === 'string' ? { label: item.label } : {}),
        }))
        : [],
    }))
}

/**
 * Ask every provider to stop work for a set of sessions using DSH 0.4's
 * `{ sessionIds }` contract. Best effort: failures are logged and callers
 * re-check activity.
 * @param {object} ctx - host context.
 * @param {readonly string[]} ids - session identities, root first.
 */
async function stopActivity(ctx, ids) {
  if (typeof ctx?.parallel !== 'function' || !Array.isArray(ids) || ids.length === 0) return
  try {
    await ctx.parallel('workspace/session-stop', { sessionIds: [...ids] })
  } catch (error) {
    ctx.logger?.warn?.(`[better-sessions] workspace/session-stop for [${ids.join(', ')}] failed: ${messageOf(error)}`)
  }
}

/**
 * Whether the persistence backend still tracks this session as created but
 * unmaterialized (`revision` starting with `memory:`).
 * @param {object | undefined} persistence - the session persistence service.
 * @param {string} id - session identity.
 * @returns {Promise<boolean>}
 */
async function isPending(persistence, id) {
  if (persistence === undefined || typeof persistence.stat !== 'function') return false
  try {
    const snapshot = await persistence.stat(id)
    if (snapshot === undefined) return false
    return String(snapshot.revision ?? '').startsWith('memory:')
  } catch {
    return false
  }
}

/**
 * Which of these ids still have an unmaterialized write handle.
 * @param {object | undefined} persistence - the session persistence service.
 * @param {readonly string[]} ids - targets to inspect.
 * @returns {Promise<string[]>}
 */
async function pendingIds(persistence, ids) {
  const pending = []
  for (const id of ids) {
    if (await isPending(persistence, id)) pending.push(id)
  }
  return pending
}

/* ------------------------------------------------------------------ */
/* Header index and cascade                                            */
/* ------------------------------------------------------------------ */

/**
 * Every stored header, read from the persistence listing (plus any live-only
 * headers from `ctx.sessions`, matching DSH 0.4 `WorkspaceRegistry.deleteSession`).
 * @param {object | undefined} persistence - the session persistence service.
 * @param {object | undefined} [sessionsSvc] - optional live session store.
 * @returns {Promise<Array<{header: object, sizeBytes?: number, location?: { path?: string }}>>}
 */
async function storedHeaders(persistence, sessionsSvc) {
  if (persistence === undefined || typeof persistence.list !== 'function') return []
  let listing
  try {
    listing = await persistence.list()
  } catch (error) {
    throw new SessionPurgeError('SESSION_LIST_FAILED', `Could not list stored sessions: ${messageOf(error)}`, 500)
  }
  if (!Array.isArray(listing)) {
    throw new SessionPurgeError('SESSION_LIST_FAILED', 'The session listing did not return an array.', 500)
  }
  const rows = []
  const seen = new Set()
  for (const item of listing) {
    const header = item?.header ?? item
    if (header === null || typeof header !== 'object' || typeof header.id !== 'string') continue
    seen.add(header.id)
    rows.push({
      header,
      ...(typeof item?.sizeBytes === 'number' ? { sizeBytes: item.sizeBytes } : {}),
      ...(item?.location && typeof item.location === 'object' ? { location: item.location } : {}),
    })
  }
  if (typeof sessionsSvc?.list === 'function') {
    try {
      for (const live of sessionsSvc.list() ?? []) {
        const header = live?.header
        if (header && typeof header.id === 'string' && !seen.has(header.id)) {
          seen.add(header.id)
          rows.push({ header })
        }
      }
    } catch {
      // Live catalog enumeration is best-effort for preview parity.
    }
  }
  return rows
}

/**
 * Every `subagent` and `side` descendant reachable through `parentSession`,
 * matching DSH 0.4's `collectDeletionSet` in `@deepseek-ai/dsh-workspace`.
 * Ordinary `fork` and `rewind` sessions are independent and excluded.
 * @param {Array<{header: object}>} rows - all known session rows.
 * @param {string} id - root session identity.
 * @returns {string[]} descendant ids, breadth first.
 */
export function collectDescendants(rows, id) {
  /** @type {Map<string, string[]>} */
  const children = new Map()
  for (const { header } of rows) {
    if (header.origin !== 'subagent' && header.origin !== 'side') continue
    if (typeof header.parentSession !== 'string' || header.parentSession === '') continue
    const list = children.get(header.parentSession) ?? []
    if (!list.includes(header.id)) list.push(header.id)
    children.set(header.parentSession, list)
  }
  const seen = new Set([id])
  const found = []
  const queue = [id]
  for (let index = 0; index < queue.length; index += 1) {
    const current = queue[index]
    for (const child of children.get(current) ?? []) {
      if (seen.has(child)) continue
      seen.add(child)
      found.push(child)
      queue.push(child)
    }
  }
  return found
}

/* ------------------------------------------------------------------ */
/* Metadata & residual cleanup (ghosts + upstream #16727 gaps)         */
/* ------------------------------------------------------------------ */

/**
 * Drop pin/archive state and workspace membership for ghost sessions that no
 * longer exist in persistence.
 * @param {object} ctx - host context.
 * @param {string} id - session identity.
 * @param {Array<{code: string, message: string}>} warnings - collected warnings.
 * @returns {Promise<{unpinned: boolean, unarchived: boolean, detached: number}>}
 */
async function cleanWorkspace(ctx, id, warnings) {
  const cleared = { unpinned: false, unarchived: false, detached: 0 }
  const registry = service(ctx, 'workspaceRegistry')
  if (registry === undefined) return cleared

  try {
    if (typeof registry.unpinSession === 'function' && includes(registry, 'pinnedSessionIds', id)) {
      await registry.unpinSession(id)
      cleared.unpinned = true
    }
  } catch (error) {
    warnings.push({ code: 'WORKSPACE_UNPINSESSION_FAILED', message: `unpinSession failed for "${id}": ${messageOf(error)}` })
  }

  try {
    if (typeof registry.unarchiveSession === 'function' && includes(registry, 'archivedSessionIds', id)) {
      await registry.unarchiveSession(id)
      cleared.unarchived = true
    }
  } catch (error) {
    warnings.push({ code: 'WORKSPACE_UNARCHIVESESSION_FAILED', message: `unarchiveSession failed for "${id}": ${messageOf(error)}` })
  }

  if (typeof registry.list !== 'function') return cleared
  let entities
  try {
    entities = registry.list()
  } catch (error) {
    warnings.push({ code: 'WORKSPACE_LIST_FAILED', message: `Workspaces could not be listed: ${messageOf(error)}` })
    return cleared
  }
  for (const entity of entities) {
    let ids
    try {
      ids = entity?.record?.sessionIds ?? entity?.sessionIds
    } catch {
      continue
    }
    if (!Array.isArray(ids) || !ids.includes(id)) continue
    try {
      await entity.detachSession(id)
      cleared.detached += 1
    } catch (error) {
      warnings.push({ code: 'WORKSPACE_DETACH_FAILED', message: `Workspace membership could not be removed: ${messageOf(error)}` })
    }
  }
  return cleared
}

/** Test seam: workspace ghost cleanup, reachable without a full host context. */
export const cleanWorkspaceForTest = cleanWorkspace

/**
 * Remove the projection-cache document through the live storage domain and
 * unlink the on-disk file plus any `.bak.*` siblings (upstream `#16727` gap).
 * @param {object} ctx - host context.
 * @param {string} id - session identity.
 * @param {Array<{code: string, message: string}>} warnings - collected warnings.
 */
async function cleanProjectionCache(ctx, id, warnings) {
  const domain = service(ctx, 'storageDomain')
  if (domain !== undefined && typeof domain.get === 'function') {
    try {
      const table = domain.get('session_projcache')?.table?.('sessions')
      if (table !== undefined && typeof table.delete === 'function') await table.delete(id)
    } catch (error) {
      warnings.push({ code: 'PROJECTION_CACHE_DELETE_FAILED', message: `Projection cache record could not be deleted: ${messageOf(error)}` })
    }
  }

  const directory = join(dshHome(), ...PROJ_CACHE_DIR)
  let names
  try {
    names = await readdir(directory)
  } catch (error) {
    if (isMissing(error)) return
    warnings.push({ code: 'PROJECTION_CACHE_READ_FAILED', message: `Projection cache directory could not be read: ${messageOf(error)}` })
    return
  }
  const primary = `${id}.json`
  const backupPrefix = `${primary}.bak.`
  for (const name of names) {
    if (name !== primary && !name.startsWith(backupPrefix)) continue
    try {
      await unlink(join(directory, name))
    } catch (error) {
      if (isMissing(error)) continue
      warnings.push({ code: 'PROJECTION_CACHE_UNLINK_FAILED', message: `Projection cache file "${name}" could not be removed: ${messageOf(error)}` })
    }
  }
}

/**
 * Delete scheduled tasks bound to one session through the schedule service.
 * @param {object} ctx - host context.
 * @param {string} id - session identity.
 * @param {Array<{code: string, message: string}>} warnings - collected warnings.
 */
async function cleanSchedules(ctx, id, warnings) {
  const schedule = service(ctx, 'schedule')
  if (schedule === undefined || typeof schedule.catalog !== 'function' || typeof schedule.edit !== 'function') return
  let tasks
  try {
    tasks = await schedule.catalog()
  } catch (error) {
    warnings.push({ code: 'SCHEDULE_READ_FAILED', message: `Scheduled tasks could not be inspected: ${messageOf(error)}` })
    return
  }
  if (!Array.isArray(tasks)) return
  for (const task of tasks) {
    if (task === null || typeof task !== 'object' || typeof task.id !== 'string') continue
    const bound = new Set()
    if (Array.isArray(task.involvedSessionIds)) for (const value of task.involvedSessionIds) bound.add(value)
    if (typeof task.targetSessionId === 'string') bound.add(task.targetSessionId)
    if (typeof task.target?.sessionId === 'string') bound.add(task.target.sessionId)
    if (!bound.has(id)) continue
    try {
      await schedule.edit({ id: task.id, action: 'delete' })
    } catch (error) {
      warnings.push({ code: 'SCHEDULE_DELETE_FAILED', message: `Scheduled task "${task.id}" could not be deleted: ${messageOf(error)}` })
    }
  }
}

/**
 * Remove session-scoped spill directories (`<tmpdir>/dsh-spill-XXXXXX/session-<hash>`).
 * @param {object} ctx - host context.
 * @param {string} id - session identity.
 * @param {Array<{code: string, message: string}>} warnings - collected warnings.
 */
async function cleanSpill(ctx, id, warnings) {
  /** @type {Set<string>} */
  const roots = new Set()

  const store = service(ctx, 'spillStore')
  if (store !== undefined && typeof store.root === 'string' && isAbsolute(store.root)) roots.add(store.root)

  try {
    const base = tmpdir()
    for (const entry of await readdir(base, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue
      if (!/^dsh-spill-[A-Za-z0-9]{6}$/.test(entry.name)) continue
      roots.add(join(base, entry.name))
    }
  } catch {
    // An unreadable temp directory only narrows the sweep to the active root.
  }

  if (roots.size === 0) return
  const leaf = `session-${createHash('sha256').update(id).digest('hex').slice(0, 12)}`

  for (const root of roots) {
    const directory = join(root, leaf)
    if (!isInside(root, directory)) continue
    let info
    try {
      info = await lstat(directory)
    } catch (error) {
      if (isMissing(error)) continue
      warnings.push({ code: 'SPILL_READ_FAILED', message: `Spill directory could not be inspected: ${messageOf(error)}` })
      continue
    }
    if (info.isSymbolicLink() || !info.isDirectory()) {
      warnings.push({ code: 'SPILL_SKIPPED', message: `Spill path "${directory}" is not a real directory; skipped.` })
      continue
    }
    try {
      await rm(directory, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 })
    } catch (error) {
      warnings.push({ code: 'SPILL_DELETE_FAILED', message: `Spill directory could not be deleted: ${messageOf(error)}` })
    }
  }
}

/**
 * Release a session that this process still holds so `deleteSession()` can
 * acquire its persistence deletion reservation without hitting `SessionAlreadyOwnedError`.
 * @param {object} ctx - host context.
 * @param {string} id - session identity.
 * @returns {Promise<{released: boolean, notes: string[]}>}
 */
export async function releaseResident(ctx, id) {
  const notes = []
  const agents = service(ctx, 'agents')
  if (agents !== undefined && typeof agents.get === 'function') {
    let agent
    try {
      agent = agents.get(id)
    } catch {
      agent = undefined
    }
    if (agent !== undefined && typeof agent.cancel === 'function') {
      try {
        await Promise.race([
          Promise.resolve().then(() => agent.cancel({ kind: 'user' })),
          new Promise((settle) => setTimeout(settle, 1500)),
        ])
        notes.push('turn cancelled')
      } catch (error) {
        notes.push(`cancel threw: ${messageOf(error)}`)
      }
    }
  }

  const sessions = service(ctx, 'sessions')
  if (sessions === undefined) {
    notes.push('session store unavailable')
    return { released: false, notes }
  }

  try {
    const live = typeof sessions.get === 'function' ? sessions.get(id) : undefined
    if (live === undefined) {
      notes.push('already-not-loaded')
    } else if (typeof sessions.liveEntryFor === 'function') {
      const entry = sessions.liveEntryFor(live)
      if (entry !== undefined && typeof entry.detach === 'function') {
        entry.detach()
        notes.push('entry detached')
      } else if (typeof sessions.detachEntered === 'function') {
        sessions.detachEntered(entry)
        notes.push('entry detached')
      } else {
        notes.push('store exposes no detach capability')
      }
    } else if (typeof sessions.detachEntered === 'function') {
      notes.push('store exposes no entry lookup')
    } else {
      notes.push('store exposes no detach capability')
    }
  } catch (error) {
    notes.push(`detach threw: ${messageOf(error)}`)
  }

  for (let attempt = 0; attempt < 20; attempt += 1) {
    if (!isResident(ctx, id)) return { released: true, notes }
    await new Promise((settle) => setTimeout(settle, 100))
  }
  return { released: !isResident(ctx, id), notes }
}

/**
 * Emit `api-session/removed` for every deleted/cleaned id so connected clients
 * drop rows immediately (upstream `#16727` gap in DSH 0.4.0-rc.1).
 * @param {object} ctx
 * @param {Iterable<string>} ids
 * @param {Array<{code: string, message: string}>} warnings
 */
function broadcastRemoved(ctx, ids, warnings) {
  if (typeof ctx?.emit !== 'function') return
  for (const item of new Set(ids)) {
    try {
      ctx.emit('api-session/removed', item)
    } catch (error) {
      warnings.push({ code: 'REMOVED_EMIT_FAILED', message: `Removal broadcast failed for "${item}": ${messageOf(error)}` })
    }
  }
}

/**
 * Run post-delete cleanup for confirmed deleted ids.
 * @param {object} ctx
 * @param {readonly string[]} ids
 * @param {Array<{code: string, message: string}>} warnings
 */
async function postDeleteCleanup(ctx, ids, warnings) {
  if (!Array.isArray(ids) || ids.length === 0) return
  for (const id of ids) {
    await cleanProjectionCache(ctx, id, warnings)
    await cleanSchedules(ctx, id, warnings)
    await cleanSpill(ctx, id, warnings)
  }
  await pruneSessionMeta(ctx, [...ids])
  broadcastRemoved(ctx, ids, warnings)
}

/* ------------------------------------------------------------------ */
/* Plan and execute                                                    */
/* ------------------------------------------------------------------ */

/**
 * Resolve what a native delete will touch, without mutating anything.
 * @param {object} ctx - host context.
 * @param {string} id - session identity.
 * @returns {Promise<object>} the preview plan.
 */
async function buildPlan(ctx, id) {
  const persistence = service(ctx, 'sessionPersistence')
  const registry = service(ctx, 'workspaceRegistry')
  const sessionsSvc = service(ctx, 'sessions')
  const root = sessionsRoot(persistence)

  const rows = await storedHeaders(persistence, sessionsSvc)
  const byId = new Map(rows.map((row) => [row.header.id, row]))
  let target = byId.get(id)

  if (target === undefined) {
    let observed
    try {
      observed = await persistence?.stat?.(id)
    } catch {
      observed = undefined
    }
    if (observed !== undefined) {
      target = {
        header: observed.header ?? observed,
        ...(typeof observed.sizeBytes === 'number' ? { sizeBytes: observed.sizeBytes } : {}),
        ...(observed.location && typeof observed.location === 'object' ? { location: observed.location } : {}),
      }
    }
    if (target?.header?.id !== id) target = undefined
  }

  const descendants = target === undefined ? [] : collectDescendants(rows, id)
  const ids = target === undefined ? [] : [id, ...descendants]

  const targets = []
  for (const targetId of ids) {
    const row = byId.get(targetId) ?? (targetId === id ? target : undefined)
    let sizeBytes = typeof row?.sizeBytes === 'number' ? row.sizeBytes : undefined
    let locationPath = typeof row?.location?.path === 'string' ? row.location.path : undefined
    if ((sizeBytes === undefined || locationPath === undefined) && typeof persistence?.stat === 'function') {
      try {
        const info = await persistence.stat(targetId)
        if (sizeBytes === undefined && typeof info?.sizeBytes === 'number') sizeBytes = info.sizeBytes
        if (locationPath === undefined && typeof info?.location?.path === 'string') locationPath = info.location.path
      } catch {
        // Preview stats are display-only; never fail preview over stat.
      }
    }
    const directory = locationPath ? dirname(locationPath) : null
    const activity = await activityOf(ctx, targetId)
    targets.push({
      id: targetId,
      origin: row?.header?.origin ?? null,
      directory,
      missing: directory === null,
      resident: isResident(ctx, targetId),
      activity,
      active: activity.length > 0,
      sizeBytes: sizeBytes ?? 0,
    })
  }

  const archived = includes(registry, 'archivedSessionIds', id)
  const pinned = includes(registry, 'pinnedSessionIds', id)
  const rootHeader = target?.header
  const subagentWithParent = Boolean(
    rootHeader?.origin === 'subagent'
    && typeof rootHeader.parentSession === 'string'
    && byId.has(rootHeader.parentSession),
  )

  return {
    sessionId: id,
    found: target !== undefined,
    root,
    subagentWithParent,
    pending: target === undefined ? false : await isPending(persistence, id),
    resident: targets.some((row) => row.resident) || isResident(ctx, id),
    residentIds: [...new Set([...targets.filter((row) => row.resident).map((row) => row.id), ...(isResident(ctx, id) ? [id] : [])])],
    active: targets.some((row) => row.active),
    activity: targets.flatMap((row) => row.activity.map((family) => ({ ...family, sessionId: row.id }))),
    archived,
    pinned,
    sizeBytes: targets.reduce((sum, row) => sum + row.sizeBytes, 0),
    targets,
    descendants: targets.slice(1).map((row) => row.id),
  }
}

/** Ids whose delete is already running in this process. */
const inFlight = new Set()

/**
 * Translate a native `WorkspaceRegistry.deleteSession` error into a stable
 * `SessionPurgeError` (except partial delete failures, which the caller handles).
 * @param {unknown} error
 * @param {string} id
 * @returns {SessionPurgeError}
 */
function mapNativeDeleteError(error, id) {
  if (error instanceof SessionPurgeError) return error
  const name = error instanceof Error ? error.name : ''
  const code = /** @type {{ code?: string } | null} */ (error && typeof error === 'object' ? error : null)?.code ?? ''
  if (name === 'WorkspaceUnknownSessionError') {
    return new SessionPurgeError('SESSION_NOT_FOUND', `Session "${id}" was not found.`, 404)
  }
  if (name === 'WorkspaceSessionDeleteOriginError') {
    return new SessionPurgeError(
      'SUBAGENT_DELETE_FORBIDDEN',
      `Subagent session "${id}" can only be deleted together with its parent session.`,
      409,
    )
  }
  if (name === 'WorkspaceSessionDeleteUnsupportedError' || code === 'SESSION_DELETE_UNSUPPORTED') {
    return new SessionPurgeError(
      'DELETE_UNSUPPORTED',
      'This DSH session persistence backend does not support permanent session deletion.',
      501,
    )
  }
  if (name === 'WorkspaceSessionReleaseTimeoutError') {
    return new SessionPurgeError(
      'SESSION_RELEASE_TIMEOUT',
      `Session "${id}" did not release its live holders in time. Retry once it settles.`,
      409,
    )
  }
  if (name === 'SessionAlreadyOwnedError' || code === 'SESSION_ALREADY_OWNED') {
    return new SessionPurgeError(
      'SESSION_BUSY',
      `Session "${id}" is currently open in another writer. Close it and retry.`,
      409,
    )
  }
  return new SessionPurgeError('DELETE_FAILED', `Session "${id}" could not be deleted: ${messageOf(error)}`, 500)
}

/**
 * Delete one session tree using DSH 0.4's native `workspaceRegistry.deleteSession()`.
 *
 * Every refusal is decided before the first mutation: `subagentWithParent`,
 * `pending`, `activity`, and `resident` are checked first. Native deletion is
 * never bypassed with a manual filesystem fallback on failure.
 *
 * @param {object} ctx - host context.
 * @param {string} id - session identity.
 * @param {{force?: boolean, stopActivity?: boolean}} [options] - request options.
 * @returns {Promise<object>} the deletion report.
 */
export async function purgeSession(ctx, id, options = {}) {
  if (inFlight.has(id)) {
    throw new SessionPurgeError('DELETE_IN_PROGRESS', `Session "${id}" is already being deleted.`, 409)
  }
  inFlight.add(id)
  try {
    return await runPurge(ctx, id, options)
  } finally {
    inFlight.delete(id)
  }
}

/**
 * @param {object} ctx
 * @param {string} id
 * @param {{force?: boolean, stopActivity?: boolean}} options
 */
async function runPurge(ctx, id, options) {
  const warnings = []
  let plan = await buildPlan(ctx, id)
  let released = false
  let stopped = false

  if (plan.subagentWithParent) {
    throw new SessionPurgeError(
      'SUBAGENT_DELETE_FORBIDDEN',
      `Subagent session "${id}" can only be deleted together with its parent session.`,
      409,
    )
  }

  const targetIds = plan.targets.map((row) => row.id)
  const pendingTargets = await pendingIds(service(ctx, 'sessionPersistence'), targetIds)
  if (plan.pending || pendingTargets.length > 0) {
    const named = [...new Set([...(plan.pending ? [id] : []), ...pendingTargets])]
    throw new SessionPurgeError(
      'SESSION_PENDING',
      `Session${named.length === 1 ? '' : 's'} ${named.map((value) => `"${value}"`).join(', ')} still ha${named.length === 1 ? 's' : 've'} an unmaterialized write handle. Retry once the first turn settles.`,
      409,
      { sessionIds: named },
    )
  }

  // Decide BOTH refusals before mutating anything.
  if (plan.active && options.stopActivity !== true) {
    throw new SessionPurgeError(
      'SESSION_ACTIVE',
      `Session "${id}" still has work in progress. Tick "Stop its running work" to stop it and delete anyway.`,
      409,
      { activity: plan.activity },
    )
  }
  if (plan.residentIds.length > 0 && options.force !== true) {
    const residentIds = plan.residentIds
    throw new SessionPurgeError(
      'SESSION_LOADED',
      `Session${residentIds.length === 1 ? '' : 's'} ${residentIds.map((value) => `"${value}"`).join(', ')} still loaded in this DSH process. Tick "Release it from memory" to delete now, or restart DSH and delete without opening ${residentIds.length === 1 ? 'it' : 'them'}.`,
      409,
      { sessionIds: residentIds },
    )
  }

  // Stop active work using DSH 0.4's `{ sessionIds }` payload before releasing.
  if (plan.active) {
    const activeIds = plan.targets.filter((row) => row.active).map((row) => row.id)
    await stopActivity(ctx, activeIds)
    for (let attempt = 0; attempt < 12; attempt += 1) {
      let stillAny = false
      for (const activeId of activeIds) {
        if ((await activityOf(ctx, activeId)).length > 0) {
          stillAny = true
          break
        }
      }
      if (!stillAny) break
      await new Promise((settle) => setTimeout(settle, 250))
    }
    plan = await buildPlan(ctx, id)
    if (plan.active) {
      throw new SessionPurgeError(
        'SESSION_STILL_ACTIVE',
        `Session "${id}" is still running work after a stop request. Retry once it settles.`,
        409,
        { activity: plan.activity },
      )
    }
    stopped = true
  }

  // Release live in-process holders before calling `deleteSession()` so its
  // persistence reservation does not hit `SessionAlreadyOwnedError` (#16727).
  if (plan.residentIds.length > 0) {
    for (const residentId of [...plan.residentIds].reverse()) {
      const release = await releaseResident(ctx, residentId)
      if (!release.released) {
        throw new SessionPurgeError(
          'SESSION_RELEASE_FAILED',
          `Session "${residentId}" could not be released from memory (${release.notes.join('; ')}). Close its tab and retry, or restart DSH.`,
          409,
        )
      }
    }
    released = true
    plan = await buildPlan(ctx, id)
  }

  // Ghost cleanup when no stored history exists.
  if (!plan.found) {
    const cleared = await cleanWorkspace(ctx, id, warnings)
    await cleanProjectionCache(ctx, id, warnings)
    await cleanSchedules(ctx, id, warnings)
    await cleanSpill(ctx, id, warnings)
    const ghost = cleared.unpinned || cleared.unarchived || cleared.detached > 0
    if (!ghost) {
      throw new SessionPurgeError('SESSION_NOT_FOUND', `Session "${id}" was not found.`, 404)
    }
    await pruneSessionMeta(ctx, [id])
    broadcastRemoved(ctx, [id], warnings)
    for (const warning of warnings) ctx.logger?.warn?.(`[better-sessions] ${warning.code}: ${warning.message}`)
    return {
      sessionId: id,
      deleted: [],
      cleaned: [id],
      failed: [],
      cleanupOnly: true,
      partial: false,
      warnings,
      released,
      stopped,
    }
  }

  const registry = service(ctx, 'workspaceRegistry')
  if (registry === undefined || typeof registry.deleteSession !== 'function') {
    throw new SessionPurgeError(
      'DELETE_UNSUPPORTED',
      'WorkspaceRegistry.deleteSession() is unavailable. DSH 0.4.0-rc.1 or later is required.',
      501,
    )
  }

  const expectedIds = plan.targets.map((row) => row.id)

  try {
    const rawDeleted = await registry.deleteSession(id)
    const deleted = Array.isArray(rawDeleted) && rawDeleted.length > 0 ? [...rawDeleted] : expectedIds
    await postDeleteCleanup(ctx, deleted, warnings)
    for (const warning of warnings) ctx.logger?.warn?.(`[better-sessions] ${warning.code}: ${warning.message}`)
    return {
      sessionId: id,
      deleted,
      cleaned: [],
      failed: [],
      partial: false,
      warnings,
      released,
      stopped,
    }
  } catch (error) {
    if (error instanceof Error && error.name === 'WorkspaceSessionDeleteFailedError') {
      const remainingRaw = /** @type {{ remainingSessionIds?: readonly string[] }} */ (error).remainingSessionIds
      const remaining = Array.isArray(remainingRaw) ? [...remainingRaw] : expectedIds
      const remainingSet = new Set(remaining)
      const deleted = expectedIds.filter((item) => !remainingSet.has(item))
      const detail = messageOf(error.cause ?? error)
      await postDeleteCleanup(ctx, deleted, warnings)
      warnings.push({ code: 'NATIVE_DELETE_PARTIAL', message: detail })
      for (const warning of warnings) ctx.logger?.warn?.(`[better-sessions] ${warning.code}: ${warning.message}`)
      return {
        sessionId: id,
        deleted,
        cleaned: [],
        failed: remaining.map((failedId) => ({ id: failedId, code: 'PURGE_FAILED', message: detail })),
        partial: true,
        warnings,
        released,
        stopped,
      }
    }
    throw mapNativeDeleteError(error, id)
  }
}

/* ------------------------------------------------------------------ */
/* Settings                                                            */
/* ------------------------------------------------------------------ */

/** @returns {string} absolute path to the plugin settings file. */
function settingsPath() {
  return join(dshHome(), ...SETTINGS_FILE)
}

/** @returns {string} legacy settings path from `dsh-session-wipe`. */
function legacySettingsPath() {
  return join(dshHome(), ...LEGACY_SETTINGS_FILE)
}

/**
 * Read persisted plugin display settings, falling back to the legacy
 * `session_wipe` path when the new file has not been written yet.
 * @returns {Promise<{language: 'auto' | 'tr', sidebarMode: 'native' | 'daily'}>}
 */
export async function readSettings() {
  let raw
  try {
    raw = await readFile(settingsPath(), 'utf8')
  } catch (error) {
    if (!isMissing(error)) return { language: 'auto', sidebarMode: 'daily' }
    try {
      raw = await readFile(legacySettingsPath(), 'utf8')
    } catch {
      return { language: 'auto', sidebarMode: 'daily' }
    }
  }
  try {
    const parsed = JSON.parse(raw)
    const language = typeof parsed?.language === 'string' && LANGUAGES.has(parsed.language)
      ? /** @type {'auto' | 'tr'} */ (parsed.language)
      : 'auto'
    const sidebarMode = typeof parsed?.sidebarMode === 'string' && SIDEBAR_MODES.has(parsed.sidebarMode)
      ? /** @type {'native' | 'daily'} */ (parsed.sidebarMode)
      : 'daily'
    return { language, sidebarMode }
  } catch {
    return { language: 'auto', sidebarMode: 'daily' }
  }
}

/**
 * Persist plugin display settings under `DSH_HOME`.
 * @param {{language?: unknown, sidebarMode?: unknown}} patch
 * @returns {Promise<{language: 'auto' | 'tr', sidebarMode: 'native' | 'daily'}>}
 */
export async function writeSettings(patch) {
  const hasLanguage = patch !== null && typeof patch === 'object' && 'language' in patch && patch.language !== undefined
  const hasSidebarMode = patch !== null && typeof patch === 'object' && 'sidebarMode' in patch && patch.sidebarMode !== undefined
  if (!hasLanguage && !hasSidebarMode) {
    throw new SessionPurgeError('INVALID_LANGUAGE', 'language must be "auto" or "tr".', 400)
  }
  if (hasLanguage && (typeof patch.language !== 'string' || !LANGUAGES.has(patch.language))) {
    throw new SessionPurgeError('INVALID_LANGUAGE', 'language must be "auto" or "tr".', 400)
  }
  if (hasSidebarMode && (typeof patch.sidebarMode !== 'string' || !SIDEBAR_MODES.has(patch.sidebarMode))) {
    throw new SessionPurgeError('INVALID_SIDEBAR_MODE', 'sidebarMode must be "native" or "daily".', 400)
  }
  const current = await readSettings()
  const next = {
    language: hasLanguage ? /** @type {'auto' | 'tr'} */ (patch.language) : current.language,
    sidebarMode: hasSidebarMode ? /** @type {'native' | 'daily'} */ (patch.sidebarMode) : current.sidebarMode,
  }
  await writeAtomicJson(settingsPath(), JSON.stringify({ ...next, updatedAt: new Date().toISOString() }))
  return next
}

/* ------------------------------------------------------------------ */
/* Session metadata (pins, tags, notes) — stored in sessions root      */
/* ------------------------------------------------------------------ */

const META_FILE_NAME = '.dsh-session-meta.json'
const MAX_META_TAGS = 20
const MAX_TAG_LENGTH = 32
const MAX_NOTE_LENGTH = 1000
const MAX_SEARCH_QUERY_LENGTH = 200
const MAX_SEARCH_RESULTS = 60
const RESERVED_SESSION_IDS = new Set(['__proto__', 'constructor', 'prototype'])

/** @param {unknown} id @returns {boolean} */
function isValidSessionId(id) {
  return typeof id === 'string' && SESSION_ID.test(id) && !RESERVED_SESSION_IDS.has(id)
}

/**
 * Case-fold text while preserving 1-to-1 UTF-16 length for Turkish dotted capital `İ`.
 * @param {string} text
 * @returns {string}
 */
export function foldForSearch(text) {
  return String(text ?? '').toLowerCase().replace(/\u0307/g, '')
}

/**
 * Absolute path of the persistent session metadata JSON file.
 * Lives under `<sessionsRoot>/.dsh-session-meta.json`.
 * @param {object} [ctx]
 * @returns {string}
 */
export function sessionMetaPath(ctx) {
  return join(sessionsRoot(service(ctx, 'sessionPersistence')), META_FILE_NAME)
}

/**
 * Atomically write a UTF-8 JSON file via temp sibling + rename.
 * @param {string} target
 * @param {string} payload
 */
async function writeAtomicJson(target, payload) {
  await mkdir(dirname(target), { recursive: true })
  const tmp = `${target}.${randomUUID()}.tmp`
  await writeFile(tmp, payload, 'utf8')
  try {
    await rename(tmp, target)
  } catch (error) {
    await unlink(tmp).catch(() => {})
    throw error
  }
}

/**
 * Normalize one session's metadata entry.
 * @param {unknown} raw
 * @returns {{ pinned: boolean, tags: string[], note: string, updatedAt?: string } | null}
 */
function normalizeMetaEntry(raw) {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return null
  const obj = /** @type {Record<string, unknown>} */ (raw)
  const pinned = obj.pinned === true
  const tags = []
  const seen = new Set()
  if (Array.isArray(obj.tags)) {
    for (const item of obj.tags) {
      if (typeof item !== 'string') continue
      const cleaned = item.trim().slice(0, MAX_TAG_LENGTH)
      if (cleaned === '') continue
      const key = foldForSearch(cleaned)
      if (seen.has(key)) continue
      seen.add(key)
      tags.push(cleaned)
      if (tags.length >= MAX_META_TAGS) break
    }
  }
  const note = typeof obj.note === 'string' ? obj.note.trim().slice(0, MAX_NOTE_LENGTH) : ''
  if (!pinned && tags.length === 0 && note === '') return null
  const updatedAt = typeof obj.updatedAt === 'string' ? obj.updatedAt : undefined
  return updatedAt ? { pinned, tags, note, updatedAt } : { pinned, tags, note }
}

/**
 * Read the raw on-disk metadata file without merging native DSH pins.
 * Returns `{}` only when the file does not exist (`ENOENT`); throws
 * `META_READ_FAILED` on I/O or JSON parse errors so subsequent writes never
 * overwrite an unreadable or corrupt metadata file with an empty map.
 * @param {object} [ctx]
 * @returns {Promise<Record<string, { pinned: boolean, tags: string[], note: string, updatedAt?: string }>>}
 */
async function readSessionMetaFile(ctx) {
  let raw
  try {
    raw = await readFile(sessionMetaPath(ctx), 'utf8')
  } catch (error) {
    if (isMissing(error)) return {}
    throw new SessionPurgeError(
      'META_READ_FAILED',
      `Could not read session metadata: ${messageOf(error)}`,
      500,
    )
  }
  let parsed
  try {
    parsed = JSON.parse(raw)
  } catch (error) {
    throw new SessionPurgeError(
      'META_READ_FAILED',
      `Session metadata file is corrupted: ${messageOf(error)}`,
      500,
    )
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new SessionPurgeError('META_READ_FAILED', 'Session metadata file has an invalid root value.', 500)
  }
  const source = parsed.sessions
  /** @type {Record<string, { pinned: boolean, tags: string[], note: string, updatedAt?: string }>} */
  const sessions = Object.create(null)
  if (source !== undefined) {
    if (source === null || typeof source !== 'object' || Array.isArray(source)) {
      throw new SessionPurgeError('META_READ_FAILED', 'Session metadata sessions map is invalid.', 500)
    }
    for (const [id, value] of Object.entries(source)) {
      if (!isValidSessionId(id)) continue
      const normalized = normalizeMetaEntry(value)
      if (normalized !== null) sessions[id] = normalized
    }
  }
  return { ...sessions }
}

/** Per-file serialization chain so concurrent metadata writes never interleave. */
const metaWriteChainByPath = new Map()

/**
 * Serialize a metadata file mutation for one root.
 * @template T
 * @param {object} ctx
 * @param {() => Promise<T>} fn
 * @returns {Promise<T>}
 */
function enqueueMetaWrite(ctx, fn) {
  const key = sessionMetaPath(ctx)
  const prev = metaWriteChainByPath.get(key) ?? Promise.resolve()
  const next = prev.then(fn)
  const settled = next.then(() => {}, () => {}).finally(() => {
    if (metaWriteChainByPath.get(key) === settled) metaWriteChainByPath.delete(key)
  })
  metaWriteChainByPath.set(key, settled)
  return next
}

/**
 * Read DSH's native pinned session id set defensively.
 * @param {object} [ctx]
 * @returns {{ available: boolean, ids: Set<string> }}
 */
function readNativePinnedState(ctx) {
  const registry = service(ctx, 'workspaceRegistry')
  if (registry === undefined) return { available: false, ids: new Set() }
  try {
    const value = registry.pinnedSessionIds
    if (!Array.isArray(value)) return { available: false, ids: new Set() }
    return { available: true, ids: new Set(value.filter((id) => isValidSessionId(id))) }
  } catch {
    return { available: false, ids: new Set() }
  }
}

/**
 * Sync a pin toggle to DSH's native workspace pin state.
 * Returns `true` when synced (or when no native pin service exists), `false`
 * if DSH declined or threw.
 * @param {object} ctx
 * @param {string} sessionId
 * @param {boolean} pinned
 * @returns {Promise<boolean>}
 */
async function syncNativePin(ctx, sessionId, pinned) {
  const controller = service(ctx, 'workspaceController')
  const registry = service(ctx, 'workspaceRegistry')
  try {
    if (pinned) {
      if (typeof controller?.pinSession === 'function') {
        await controller.pinSession({ sessionId })
        return true
      }
      if (typeof registry?.pinSession === 'function') {
        if (!includes(registry, 'pinnedSessionIds', sessionId)) {
          await registry.pinSession(sessionId)
        }
        return true
      }
    } else {
      if (typeof controller?.unpinSession === 'function') {
        await controller.unpinSession({ sessionId })
        return true
      }
      if (typeof registry?.unpinSession === 'function') {
        if (includes(registry, 'pinnedSessionIds', sessionId)) {
          await registry.unpinSession(sessionId)
        }
        return true
      }
    }
    return true
  } catch {
    return false
  }
}

/**
 * Read all session metadata entries merged with DSH native pins.
 * @param {object} [ctx]
 * @returns {Promise<{ sessions: Record<string, { pinned: boolean, tags: string[], note: string, updatedAt?: string }> }>}
 */
export async function readSessionMeta(ctx) {
  const diskSessions = await readSessionMetaFile(ctx)
  const native = readNativePinnedState(ctx)
  if (!native.available) {
    return { sessions: diskSessions }
  }
  /** @type {Record<string, { pinned: boolean, tags: string[], note: string, updatedAt?: string }>} */
  const sessions = {}
  for (const [id, entry] of Object.entries(diskSessions)) {
    const pinned = native.ids.has(id)
    if (!pinned && entry.tags.length === 0 && entry.note === '') continue
    sessions[id] = { ...entry, pinned }
  }
  for (const id of native.ids) {
    if (sessions[id] === undefined) {
      sessions[id] = { pinned: true, tags: [], note: '' }
    }
  }
  return { sessions }
}

/**
 * Persist the metadata document atomically.
 * @param {object} ctx
 * @param {Record<string, { pinned: boolean, tags: string[], note: string, updatedAt?: string }>} sessions
 */
async function saveSessionMetaMap(ctx, sessions) {
  const target = sessionMetaPath(ctx)
  const payload = JSON.stringify({ version: 1, sessions }, null, 2)
  await writeAtomicJson(target, payload)
}

/**
 * Update pin, tags, or note for one session, syncing pins natively before
 * persisting so metadata on disk never diverges from DSH's native pin state.
 * @param {object} ctx
 * @param {string} sessionId
 * @param {{ pinned?: unknown, tags?: unknown, note?: unknown, expectedUpdatedAt?: string | null }} patch
 * @returns {Promise<{ sessionId: string, meta: { pinned: boolean, tags: string[], note: string, updatedAt?: string } | null }>}
 */
export async function writeSessionMeta(ctx, sessionId, patch) {
  if (!isValidSessionId(sessionId)) {
    throw new SessionPurgeError('INVALID_SESSION_ID', 'Invalid sessionId.', 400)
  }
  return enqueueMetaWrite(ctx, async () => {
    const diskSessions = await readSessionMetaFile(ctx)
    const native = readNativePinnedState(ctx)
    const diskPrev = diskSessions[sessionId]
    const effectivePinned = native.available
      ? native.ids.has(sessionId)
      : diskPrev?.pinned === true
    const currentEffective = diskPrev !== undefined
      ? { ...diskPrev, pinned: effectivePinned }
      : effectivePinned
        ? { pinned: true, tags: [], note: '' }
        : null

    if (patch?.expectedUpdatedAt !== undefined) {
      const currentStamp = diskPrev?.updatedAt ?? null
      const expectedStamp = typeof patch.expectedUpdatedAt === 'string' && patch.expectedUpdatedAt !== ''
        ? patch.expectedUpdatedAt
        : null
      if (currentStamp !== expectedStamp) {
        throw new SessionPurgeError(
          'META_CONFLICT',
          'Session metadata was modified on another device.',
          409,
          { current: currentEffective },
        )
      }
    }

    const prev = currentEffective ?? { pinned: false, tags: [], note: '' }
    const nextPinned = patch?.pinned !== undefined ? patch.pinned === true : prev.pinned
    if (patch?.pinned !== undefined) {
      const synced = await syncNativePin(ctx, sessionId, nextPinned)
      if (!synced && native.available) {
        throw new SessionPurgeError(
          'PIN_SYNC_FAILED',
          'DSH declined updating the pin state for this session.',
          409,
        )
      }
    }
    let nextStamp = new Date().toISOString()
    if (diskPrev?.updatedAt !== undefined && nextStamp <= diskPrev.updatedAt) {
      const prevMs = Date.parse(diskPrev.updatedAt)
      nextStamp = new Date((Number.isFinite(prevMs) ? prevMs : Date.now()) + 1).toISOString()
    }
    const merged = {
      pinned: nextPinned,
      tags: patch?.tags !== undefined ? patch.tags : prev.tags,
      note: patch?.note !== undefined ? patch.note : prev.note,
      updatedAt: nextStamp,
    }
    const normalized = normalizeMetaEntry(merged)
    if (normalized === null) {
      delete diskSessions[sessionId]
    } else {
      diskSessions[sessionId] = normalized
    }
    await saveSessionMetaMap(ctx, diskSessions)
    return { sessionId, meta: normalized }
  })
}

/**
 * Best-effort cleanup of metadata entries for deleted sessions.
 * @param {object} ctx
 * @param {string[]} ids
 */
async function pruneSessionMeta(ctx, ids) {
  if (!Array.isArray(ids) || ids.length === 0) return
  try {
    await enqueueMetaWrite(ctx, async () => {
      const diskSessions = await readSessionMetaFile(ctx)
      let changed = false
      for (const id of ids) {
        if (Object.hasOwn(diskSessions, id)) {
          delete diskSessions[id]
          changed = true
        }
      }
      if (changed) await saveSessionMetaMap(ctx, diskSessions)
    })
  } catch {
    // Metadata pruning must never fail a completed purge.
  }
}

/* ------------------------------------------------------------------ */
/* Native full-text search via DSH 0.4 `ctx.sessionSearch`             */
/* ------------------------------------------------------------------ */

/**
 * Search conversation contents using DSH 0.4's native `SessionSearchService`.
 * When the service is unmounted or disabled, returns `available: false` cleanly
 * so the UI keeps local Quick search working and displays a clear notice.
 *
 * @param {object} ctx - host context.
 * @param {string} query - raw search string.
 * @param {number} [limit] - maximum session hits.
 * @param {{ scope?: 'all' | 'messages', continuation?: boolean }} [options]
 * @returns {Promise<{ available: boolean, query: string, matches: Array<{ sessionId: string, field: string, snippet: string }>, ready: boolean, complete: boolean, hasMore: boolean }>}
 */
export async function searchSessionsContent(ctx, query, limit = MAX_SEARCH_RESULTS, options = {}) {
  const trimmed = String(query ?? '').trim().slice(0, MAX_SEARCH_QUERY_LENGTH)
  if (trimmed === '') {
    return { available: true, query: '', matches: [], ready: true, complete: true, hasMore: false }
  }

  const searchSvc = service(ctx, 'sessionSearch')
  if (searchSvc === undefined || (typeof searchSvc.search !== 'function' && typeof searchSvc.stream !== 'function')) {
    return { available: false, query: trimmed, matches: [], ready: true, complete: true, hasMore: false }
  }

  let caps = null
  try {
    if (typeof searchSvc.capabilities === 'function') caps = searchSvc.capabilities()
  } catch {
    caps = null
  }
  if (caps !== null && caps.enabled === false) {
    return { available: false, query: trimmed, matches: [], ready: true, complete: true, hasMore: false }
  }

  const maxLimit = typeof caps?.maxLimit === 'number' && Number.isFinite(caps.maxLimit) && caps.maxLimit >= 1
    ? Math.floor(caps.maxLimit)
    : MAX_SEARCH_RESULTS
  const clampedLimit = Math.max(1, Math.min(maxLimit, Number.isFinite(limit) ? Math.floor(limit) : MAX_SEARCH_RESULTS))

  const desiredFields = options.scope === 'messages' ? MESSAGE_SEARCH_FIELDS : ALL_SEARCH_FIELDS
  const indexedSet = Array.isArray(caps?.indexedFields) && caps.indexedFields.length > 0
    ? new Set(caps.indexedFields)
    : null
  const fields = indexedSet ? desiredFields.filter((f) => indexedSet.has(f)) : desiredFields
  if (fields.length === 0) {
    return { available: true, query: trimmed, matches: [], ready: true, complete: true, hasMore: false }
  }

  const request = {
    query: trimmed,
    scope: { kind: 'global' },
    fields,
    limit: clampedLimit,
  }
  const callOptions = {
    preferContentExcerpt: true,
    ...(options.continuation === true ? { continuation: true } : {}),
  }

  let result
  try {
    if (typeof searchSvc.search === 'function') {
      result = await searchSvc.search(request, callOptions)
    } else {
      const items = []
      let hasMore = false
      let complete = true
      for await (const frame of searchSvc.stream(request, callOptions)) {
        if (frame?.type === 'matches' && Array.isArray(frame.items)) {
          items.push(...frame.items)
        } else if (frame?.type === 'done') {
          hasMore = frame.hasMore === true
          complete = frame.complete !== false
          break
        }
      }
      result = { items, hasMore, complete }
    }
  } catch (error) {
    const code = /** @type {{ code?: string } | null} */ (error && typeof error === 'object' ? error : null)?.code
    if (code === 'SESSION_SEARCH_DISABLED' || code === 'SESSION_SEARCH_CLOSED') {
      return { available: false, query: trimmed, matches: [], ready: true, complete: true, hasMore: false }
    }
    throw new SessionPurgeError('SEARCH_FAILED', `Session content search failed: ${messageOf(error)}`, 500)
  }

  const matches = []
  const seen = new Set()
  for (const hit of Array.isArray(result?.items) ? result.items : []) {
    const sid = hit?.sessionId
    if (typeof sid !== 'string' || sid === '' || seen.has(sid)) continue
    seen.add(sid)
    matches.push({
      sessionId: sid,
      field: typeof hit?.match?.field === 'string' ? hit.match.field : 'prompt',
      snippet: typeof hit?.match?.snippet === 'string' ? hit.match.snippet : '',
    })
  }
  const complete = result?.complete !== false
  return {
    available: true,
    query: trimmed,
    matches,
    ready: complete,
    complete,
    hasMore: result?.hasMore === true,
  }
}

/* ------------------------------------------------------------------ */
/* Route                                                               */
/* ------------------------------------------------------------------ */

/** @param {number} status @param {unknown} payload @returns {Response} */
function json(status, payload) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    },
  })
}

/**
 * Validate the request envelope.
 * @param {unknown} body - parsed JSON body.
 */
function readEnvelope(body) {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    throw new SessionPurgeError('INVALID_REQUEST', 'The request body must be a JSON object.', 400)
  }
  const value = /** @type {Record<string, unknown>} */ (body)
  const action = value.action
  if (action === 'get-settings') return { action }
  if (action === 'set-settings') {
    const hasLanguage = 'language' in value && value.language !== undefined
    const hasSidebarMode = 'sidebarMode' in value && value.sidebarMode !== undefined
    if (!hasLanguage && !hasSidebarMode) {
      throw new SessionPurgeError('INVALID_LANGUAGE', 'language must be "auto" or "tr".', 400)
    }
    if (hasLanguage && (typeof value.language !== 'string' || !LANGUAGES.has(value.language))) {
      throw new SessionPurgeError('INVALID_LANGUAGE', 'language must be "auto" or "tr".', 400)
    }
    if (hasSidebarMode && (typeof value.sidebarMode !== 'string' || !SIDEBAR_MODES.has(value.sidebarMode))) {
      throw new SessionPurgeError('INVALID_SIDEBAR_MODE', 'sidebarMode must be "native" or "daily".', 400)
    }
    return {
      action,
      ...(hasLanguage ? { language: value.language } : {}),
      ...(hasSidebarMode ? { sidebarMode: value.sidebarMode } : {}),
    }
  }
  if (action === 'get-meta') return { action }
  if (action === 'set-meta') {
    const sessionId = value.sessionId
    if (!isValidSessionId(sessionId)) {
      throw new SessionPurgeError(
        'INVALID_SESSION_ID',
        'sessionId must be 1-200 characters of letters, digits, dot, underscore or hyphen, and start with a letter or digit.',
        400,
      )
    }
    const expectedUpdatedAt = value.expectedUpdatedAt === null || typeof value.expectedUpdatedAt === 'string'
      ? value.expectedUpdatedAt
      : undefined
    return {
      action,
      sessionId,
      pinned: value.pinned,
      tags: value.tags,
      note: value.note,
      ...(expectedUpdatedAt !== undefined ? { expectedUpdatedAt } : {}),
    }
  }
  if (action === 'search') {
    const query = typeof value.query === 'string' ? value.query.slice(0, MAX_SEARCH_QUERY_LENGTH) : ''
    const limit = typeof value.limit === 'number' ? value.limit : MAX_SEARCH_RESULTS
    const scope = value.scope === 'messages' ? 'messages' : 'all'
    const continuation = value.continuation === true
    return { action, query, limit, scope, continuation }
  }
  if (action === 'preview-batch') {
    if (!Array.isArray(value.sessionIds) || value.sessionIds.length === 0 || value.sessionIds.length > 500) {
      throw new SessionPurgeError('INVALID_REQUEST', 'sessionIds must be a non-empty array of at most 500 session ids.', 400)
    }
    const sessionIds = []
    const seen = new Set()
    for (const item of value.sessionIds) {
      if (!isValidSessionId(item)) {
        throw new SessionPurgeError(
          'INVALID_SESSION_ID',
          'sessionId must be 1-200 characters of letters, digits, dot, underscore or hyphen, and start with a letter or digit.',
          400,
        )
      }
      if (!seen.has(item)) {
        seen.add(item)
        sessionIds.push(item)
      }
    }
    return { action, sessionIds }
  }
  if (action !== 'preview' && action !== 'delete') {
    throw new SessionPurgeError(
      'INVALID_ACTION',
      'action must be "preview", "preview-batch", "delete", "get-settings", "set-settings", "get-meta", "set-meta", or "search".',
      400,
    )
  }
  const sessionId = value.sessionId
  if (!isValidSessionId(sessionId)) {
    throw new SessionPurgeError(
      'INVALID_SESSION_ID',
      'sessionId must be 1-200 characters of letters, digits, dot, underscore or hyphen, and start with a letter or digit.',
      400,
    )
  }
  if (action === 'delete' && value.confirm !== true) {
    throw new SessionPurgeError('CONFIRMATION_REQUIRED', 'Set confirm to true to delete a session.', 400)
  }
  return {
    action,
    sessionId,
    force: value.force === true,
    stopActivity: value.stopActivity === true,
  }
}

/**
 * Compute batch deletion scope in one persistence read: counts unique linked
 * `subagent` and `side` descendants across all selected root sessions.
 * @param {object} ctx
 * @param {readonly string[]} sessionIds
 */
async function buildBatchPreview(ctx, sessionIds) {
  const persistence = service(ctx, 'sessionPersistence')
  const sessionsSvc = service(ctx, 'sessions')
  const rows = await storedHeaders(persistence, sessionsSvc)
  const selectedSet = new Set(sessionIds)
  const descendantSet = new Set()
  const activeRootSet = new Set()
  for (const id of sessionIds) {
    const desc = collectDescendants(rows, id)
    for (const childId of desc) {
      if (!selectedSet.has(childId)) descendantSet.add(childId)
    }
    if ((await activityOf(ctx, id)).length > 0) {
      activeRootSet.add(id)
    } else {
      for (const childId of desc) {
        if ((await activityOf(ctx, childId)).length > 0) {
          activeRootSet.add(id)
          break
        }
      }
    }
  }
  const descendants = [...descendantSet]
  return {
    sessionIds: [...sessionIds],
    descendants,
    descendantsCount: descendants.length,
    activeIds: [...activeRootSet],
    totalCount: sessionIds.length + descendants.length,
  }
}

/**
 * Handle one request on the owner-only channel.
 * @param {object} ctx - host context.
 * @param {Request} request - authenticated request.
 * @returns {Promise<Response>}
 */
async function handleRequest(ctx, request) {
  let text
  try {
    text = await request.text()
  } catch {
    return json(400, { ok: false, error: { code: 'INVALID_BODY', message: 'The request body could not be read.' } })
  }
  if (Buffer.byteLength(text, 'utf8') > MAX_BODY_BYTES) {
    return json(413, { ok: false, error: { code: 'BODY_TOO_LARGE', message: 'The request body is too large.' } })
  }

  let body
  try {
    body = JSON.parse(text)
  } catch {
    return json(400, { ok: false, error: { code: 'INVALID_JSON', message: 'The request body must be JSON.' } })
  }

  let envelope
  try {
    envelope = readEnvelope(body)
  } catch (error) {
    if (error instanceof SessionPurgeError) {
      return json(error.status, { ok: false, error: { code: error.code, message: error.message } })
    }
    return json(400, { ok: false, error: { code: 'INVALID_REQUEST', message: messageOf(error) } })
  }

  try {
    if (envelope.action === 'get-settings') {
      return json(200, { ok: true, data: await readSettings() })
    }
    if (envelope.action === 'set-settings') {
      return json(200, { ok: true, data: await writeSettings(envelope) })
    }
    if (envelope.action === 'get-meta') {
      return json(200, { ok: true, data: await readSessionMeta(ctx) })
    }
    if (envelope.action === 'set-meta') {
      return json(200, { ok: true, data: await writeSessionMeta(ctx, envelope.sessionId, envelope) })
    }
    if (envelope.action === 'search') {
      return json(200, {
        ok: true,
        data: await searchSessionsContent(ctx, envelope.query, envelope.limit, {
          scope: envelope.scope,
          continuation: envelope.continuation,
        }),
      })
    }
    if (envelope.action === 'preview-batch') {
      return json(200, { ok: true, data: await buildBatchPreview(ctx, envelope.sessionIds) })
    }
    if (envelope.action === 'preview') {
      const plan = await buildPlan(ctx, envelope.sessionId)
      return json(200, {
        ok: true,
        data: {
          ...plan,
          needsRelease: plan.resident,
          needsStop: plan.active,
        },
      })
    }
    const report = await purgeSession(ctx, envelope.sessionId, envelope)
    return json(200, { ok: true, data: report })
  } catch (error) {
    if (error instanceof SessionPurgeError) {
      return json(error.status, {
        ok: false,
        error: {
          code: error.code,
          message: error.message,
          ...(error.details === undefined ? {} : { details: error.details }),
        },
      })
    }
    ctx.logger?.error?.(`[better-sessions] unexpected failure: ${error instanceof Error ? error.stack : String(error)}`)
    return json(500, {
      ok: false,
      error: { code: 'INTERNAL_ERROR', message: `The session could not be deleted: ${messageOf(error)}` },
    })
  }
}

/**
 * Mount the route on the shared owner-only `/api` channel.
 * @param {object} ctx - host context.
 */
export function apply(ctx) {
  ctx.effect(
    () => ctx.connection.fetch.register({
      path: ROUTE_PATH,
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: (request) => handleRequest(ctx, request),
    }),
    `[better-sessions] ${ROUTE_PATH} route`,
  )
}
