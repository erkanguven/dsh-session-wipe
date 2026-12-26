/**
 * dsh-session-wipe — Host half.
 *
 * One authenticated route, `POST /api/session-wipe`, registered on the
 * Connection service's owner-only Fetch channel so the same signed browser
 * cookie, Host/Origin fence and launch-token admission that protect `/api`
 * also protect this destructive operation. No raw `webServer` route.
 *
 * The deletion is staged, and every stage is preceded by a refusal check that
 * runs before anything is written:
 *
 *   1. validate the identity and the request envelope;
 *   2. resolve the target plus its subagent descendants and preflight every
 *      artifact (symlink, two-segment containment, realpath inside the root);
 *   3. refuse running work unless `stopActivity`, and refuse a session that is
 *      still loaded unless `force` (which cancels its turn and drops its live
 *      catalog entry first);
 *   4. quarantine: rename each session directory to a hidden sibling, which
 *      makes the session disappear atomically and proves the filesystem is
 *      writable before any metadata is touched;
 *   5. clear metadata: workspace membership, pin/archive state, projection
 *      cache, scheduled reminders, session-scoped spill files, search index;
 *   6. purge the quarantined directories;
 *   7. tell every connected client to drop the row.
 *
 * Files first, bookkeeping second, with a rollback for stage 4 only: a failed
 * rename restores what it moved, and a failed purge reports the leftover path
 * instead of pretending the delete succeeded.
 *
 * No shared service is monkey-patched. Every capability is feature-detected at
 * call time, so a missing or renamed service degrades into a warning instead of
 * taking the plugin (or the host) down.
 *
 * @module dsh-session-wipe
 */

import { createHash, randomUUID } from 'node:crypto'
import { homedir, tmpdir } from 'node:os'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { lstat, mkdir, readdir, readFile, realpath, rename, rm, stat, unlink, writeFile } from 'node:fs/promises'
import { promisify } from 'node:util'
import { zstdDecompress, zstdDecompressSync } from 'node:zlib'

const decompressZstd = promisify(zstdDecompress)

/** The exact route this bundle owns, on the shared owner-only `/api` channel. */
export const ROUTE_PATH = '/api/session-wipe'

/** Services that must exist before the plugin activates. */
export const inject = ['connection', 'sessions', 'sessionPersistence', 'workspaceRegistry']

/** Bound the JSON envelope before parsing. */
const MAX_BODY_BYTES = 64 * 1024

/** A session id must be one addressable path segment and nothing else. */
const SESSION_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,199}$/

/** How deep a subagent cascade may walk. */
const MAX_CASCADE_DEPTH = 8

/** Prefix DSH gives the projection-cache document of one session. */
const PROJ_CACHE_DIR = ['storages', 'session_projcache', 'sessions']

/** Where plugin display settings live under DSH_HOME. */
const SETTINGS_FILE = ['storages', 'session_wipe', 'settings.json']

/** Allowed UI language overrides (`auto` follows DSH's own active locale). */
const LANGUAGES = new Set(['auto', 'tr'])

/** Allowed left-sidebar modes (`native` keeps DSH's default list; `daily` swaps in Daily). */
const SIDEBAR_MODES = new Set(['native', 'daily'])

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
/* Path encoding — byte-identical to dsh-session-persistence-jsonl      */
/* ------------------------------------------------------------------ */

/**
 * Encode one arbitrary string as a single filesystem-safe path segment.
 * Mirrors `encodeSegment` in `@deepseek-ai/dsh-session-persistence-jsonl`, so a
 * caller-supplied id can never escape its directory.
 * @param {string} raw - the segment to encode.
 * @returns {string} an injective, filesystem-safe segment.
 */
export function encodeSegment(raw) {
  if (typeof raw !== 'string' || raw.length === 0) throw new TypeError('cannot encode an empty path segment')
  if (raw === '.') return '~002E'
  if (raw === '..') return '~002E~002E'
  let out = ''
  for (let index = 0; index < raw.length; index += 1) {
    const code = raw.charCodeAt(index)
    const char = String.fromCharCode(code)
    if (char !== '~' && /^[A-Za-z0-9._-]$/.test(char)) out += char
    else out += `~${code.toString(16).toUpperCase().padStart(4, '0')}`
  }
  return out
}

/**
 * Build the readable directory key for a project path.
 * Mirrors `projectKey` in the JSONL backend: separators collapse to `-`, unsafe
 * code units use the same `~XXXX` escape, and the result is length-bounded.
 * @param {string} cwd - the session's project directory.
 * @returns {string} one filesystem-safe project directory name.
 */
export function projectKey(cwd) {
  if (typeof cwd !== 'string' || cwd.length === 0) throw new TypeError('cannot encode an empty project path')
  let readable = ''
  let separatorRun = false
  for (let index = 0; index < cwd.length; index += 1) {
    const code = cwd.charCodeAt(index)
    const char = String.fromCharCode(code)
    if (char === '/' || char === '\\' || char === ':') {
      if (!separatorRun) readable += '-'
      separatorRun = true
    } else if (char !== '~' && /^[A-Za-z0-9._-]$/.test(char)) {
      readable += char
      separatorRun = false
    } else {
      readable += `~${code.toString(16).toUpperCase().padStart(4, '0')}`
      separatorRun = false
    }
  }
  return `--${(readable.replace(/^-+/, '') || 'root').slice(0, 251)}--`
}

/**
 * Whether `target` is strictly inside `root`, compared lexically on absolute
 * paths. Used as the first fence; `realpath` is the second.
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

/**
 * The conventional session directory for one header.
 * @param {string} root - absolute persistence root.
 * @param {{ cwd?: string }} header - stored session header.
 * @param {string} id - session identity.
 * @returns {string} the expected session directory.
 */
export function conventionalSessionDir(root, header, id) {
  const segment = encodeSegment(id)
  if (header?.cwd === undefined || typeof header.cwd !== 'string') return join(root, '_no-cwd', segment)
  return join(root, projectKey(header.cwd), segment)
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
 *
 * `pinnedSessionIds` and `archivedSessionIds` are lazy getters over the
 * persisted registry: before the registry has loaded they throw instead of
 * answering, and a composition without the workspace plugin exposes no set at
 * all. Both cases mean "not in the set" for display and cleanup purposes, and
 * neither may turn a preview or a delete into a failure.
 *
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
 * The live store entry of one session, or undefined when the process does not
 * hold it. This is the ONLY liveness witness the plugin trusts for "loaded":
 * `session.lock` files outlive their writer, while the store drops an entry on
 * detach.
 * @param {object} ctx - host context.
 * @param {string} id - session identity.
 * @returns {boolean} whether the session is loaded in this process.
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
 * Work families this session still runs, asked through the same waterfall the
 * shipped "stop and archive" path uses.
 * @param {object} ctx - host context.
 * @param {string} id - session identity.
 * @returns {Promise<Array<{kind: string, items: Array<{id?: string, label?: string}>}>>}
 */
async function activityOf(ctx, id) {
  if (typeof ctx?.waterfall !== 'function') return []
  let entries
  try {
    entries = await ctx.waterfall('workspace/session-activity', { sessionId: id }, () => Promise.resolve([]))
  } catch {
    return []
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
 * Ask every provider to stop this session's work, exactly as the shipped
 * stop-and-archive path does. Best effort: a throwing provider is logged, and
 * the caller re-reads activity to decide.
 * @param {object} ctx - host context.
 * @param {string} id - session identity.
 */
async function stopActivity(ctx, id) {
  if (typeof ctx?.parallel !== 'function') return
  try {
    await ctx.parallel('workspace/session-stop', { sessionId: id })
  } catch (error) {
    ctx.logger?.warn?.(`[session-wipe] workspace/session-stop for '${id}' failed: ${messageOf(error)}`)
  }
}

/**
 * Whether the persistence backend still tracks this session as created but
 * unmaterialized: such an id lives only in the backend's pending map, so a
 * filesystem removal finds nothing and every listing keeps reporting it.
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
 *
 * Checked per target, not just for the root: a subagent created in this process
 * whose log has not been written yet would otherwise surface as
 * `ARTIFACT_UNRESOLVED` (a partial success) instead of the accurate
 * `SESSION_PENDING` refusal. Accounting is safe either way, but the diagnostic
 * should name the real reason.
 *
 * @param {object | undefined} persistence - the session persistence service.
 * @param {readonly string[]} ids - targets to inspect.
 * @returns {Promise<string[]>} the ids that are pending.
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
 * Every stored header, read from the persistence listing.
 *
 * A failing listing is surfaced, never swallowed: treating a storage fault as
 * "no sessions" would let the ghost-cleanup path strip a live session's
 * workspace accounting while its log is still on disk. The Workspace registry
 * makes the same choice — a storage fault must not masquerade as an unknown
 * session.
 *
 * @param {object | undefined} persistence - the session persistence service.
 * @returns {Promise<Array<{header: object, sizeBytes?: number}>>}
 */
async function storedHeaders(persistence) {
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
  for (const item of listing) {
    const header = item?.header ?? item
    if (header === null || typeof header !== 'object' || typeof header.id !== 'string') continue
    rows.push({
      header,
      ...(typeof item?.sizeBytes === 'number' ? { sizeBytes: item.sizeBytes } : {}),
    })
  }
  return rows
}

/**
 * The root session plus every subagent descendant reachable through
 * `parentSession`. Forks are deliberately excluded: a fork is an independent
 * top-level session even though its header points at the source.
 * @param {Array<{header: object}>} rows - all stored rows.
 * @param {string} id - root session identity.
 * @returns {string[]} descendant ids, breadth first.
 */
export function collectDescendants(rows, id) {
  /** @type {Map<string, string[]>} */
  const children = new Map()
  for (const { header } of rows) {
    if (header.origin !== 'subagent') continue
    if (typeof header.parentSession !== 'string' || header.parentSession === '') continue
    const list = children.get(header.parentSession) ?? []
    list.push(header.id)
    children.set(header.parentSession, list)
  }
  const seen = new Set([id])
  const found = []
  const queue = [{ id, depth: 0 }]
  for (let index = 0; index < queue.length; index += 1) {
    const current = queue[index]
    if (current.depth >= MAX_CASCADE_DEPTH) continue
    for (const child of children.get(current.id) ?? []) {
      if (seen.has(child)) continue
      seen.add(child)
      found.push(child)
      queue.push({ id: child, depth: current.depth + 1 })
    }
  }
  return found
}

/* ------------------------------------------------------------------ */
/* Artifact resolution                                                 */
/* ------------------------------------------------------------------ */

/**
 * Resolve one session's on-disk directory, fenced at every step.
 *
 * Candidates are: the backend's own `locate()` answer (only when its leaf is
 * exactly the encoded id and it is inside the root), the conventional layout
 * path, and a scan of every project directory for a child named after the
 * encoded id. The first candidate that exists as a real directory wins; a
 * symlink or junction is refused rather than followed.
 *
 * @param {string} root - absolute persistence root.
 * @param {object} header - stored session header.
 * @param {string} id - session identity.
 * @param {object | undefined} persistence - the session persistence service.
 * @returns {Promise<string | undefined>} an existing directory, when materialized.
 */
async function resolveSessionDir(root, header, id, persistence) {
  const segment = encodeSegment(id)
  /** @type {string[]} */
  const candidates = []

  if (persistence !== undefined && typeof persistence.locate === 'function') {
    try {
      const location = persistence.locate(header)
      const path = location !== undefined && typeof location.path === 'string' ? location.path : undefined
      if (path !== undefined && isAbsolute(path)) {
        const directory = resolve(dirname(path))
        if (basename(directory) === segment && isInside(root, directory)) candidates.push(directory)
      }
    } catch {
      // A backend without working diagnostics falls through to the layout scan.
    }
  }

  const conventional = conventionalSessionDir(root, header, id)
  if (isInside(root, conventional)) candidates.push(conventional)

  let projects = []
  try {
    projects = await readdir(root, { withFileTypes: true })
  } catch (error) {
    if (!isMissing(error)) {
      throw new SessionPurgeError('SESSION_ROOT_UNREADABLE', `Could not read the session root "${root}": ${messageOf(error)}`, 500)
    }
  }
  for (const project of projects) {
    if (!project.isDirectory()) continue
    const candidate = join(root, project.name, segment)
    if (isInside(root, candidate)) candidates.push(candidate)
  }

  for (const candidate of candidates) {
    let info
    try {
      info = await lstat(candidate)
    } catch (error) {
      if (isMissing(error)) continue
      throw new SessionPurgeError('ARTIFACT_UNREADABLE', `Could not inspect "${candidate}": ${messageOf(error)}`, 500)
    }
    // A link that names this session's directory is refused, not skipped. A
    // silent `continue` would leave `directory: null`, and the caller would then
    // report a clean delete after clearing the accounting while the log is still
    // reachable through the link — the exact "hidden but still on disk" state
    // this plugin exists to prevent. Note that a Windows junction reports
    // `isSymbolicLink() === false`, so this arm covers POSIX links and real
    // Windows symlinks; junctions are caught by the `realpath` fence below.
    if (info.isSymbolicLink()) {
      throw new SessionPurgeError('ARTIFACT_SYMLINK', `Refusing to use symlinked session directory "${candidate}".`, 409)
    }
    if (!info.isDirectory()) continue
    return candidate
  }
  return undefined
}

/**
 * Final fence before a directory may be removed: exactly two segments below the
 * root, the leaf named after the encoded id, not a symlink, and still inside the
 * real root after resolution.
 * @param {string} root - absolute persistence root.
 * @param {string} directory - resolved session directory.
 * @param {string} id - session identity.
 * @returns {Promise<string>} the resolved absolute directory.
 */
async function assertRemovable(root, directory, id) {
  const rootAbs = resolve(root)
  const dirAbs = resolve(directory)
  const rel = relative(rootAbs, dirAbs)
  const parts = rel.split(sep).filter((part) => part !== '')
  if (rel === '' || isAbsolute(rel) || parts.length !== 2 || parts[1] !== encodeSegment(id)) {
    throw new SessionPurgeError('ARTIFACT_UNSAFE_PATH', `Refusing to remove "${dirAbs}": it is not a session directory under "${rootAbs}".`, 409)
  }
  const info = await lstat(dirAbs)
  if (info.isSymbolicLink()) {
    throw new SessionPurgeError('ARTIFACT_SYMLINK', `Refusing to remove symlinked directory "${dirAbs}".`, 409)
  }
  if (!info.isDirectory()) {
    throw new SessionPurgeError('ARTIFACT_NOT_DIRECTORY', `Refusing to remove "${dirAbs}": not a directory.`, 409)
  }
  let realRoot
  let realDir
  try {
    realRoot = await realpath(rootAbs)
    realDir = await realpath(dirAbs)
  } catch (error) {
    throw new SessionPurgeError('ARTIFACT_UNREADABLE', `Could not resolve "${dirAbs}": ${messageOf(error)}`, 500)
  }
  const realRel = relative(realRoot, realDir)
  if (realRel === '' || isAbsolute(realRel) || realRel.split(sep).includes('..')) {
    throw new SessionPurgeError('ARTIFACT_OUTSIDE_ROOT', `Refusing to remove "${dirAbs}": it resolves outside "${realRoot}".`, 409)
  }
  return dirAbs
}

/**
 * Recursive byte size of one directory, bounded and best effort.
 * @param {string} directory - absolute directory.
 * @returns {Promise<number>} total size in bytes.
 */
async function directorySize(directory) {
  let total = 0
  let entries
  try {
    entries = await readdir(directory, { withFileTypes: true })
  } catch {
    return 0
  }
  for (const entry of entries) {
    const path = join(directory, entry.name)
    try {
      if (entry.isDirectory()) total += await directorySize(path)
      else if (entry.isFile()) total += (await stat(path)).size
    } catch {
      // A vanished entry contributes nothing.
    }
  }
  return total
}

/* ------------------------------------------------------------------ */
/* Metadata cleanup                                                    */
/* ------------------------------------------------------------------ */

/**
 * Drop pin/archive state and workspace membership. Display accounting only, so
 * every failure is collected as a warning and never aborts the delete.
 *
 * The raw durable list (`record.sessionIds`) is used instead of the filtered
 * `sessionIds` getter: the getter hides an id whose header is already gone,
 * which would silently skip the detach and leave the slot behind.
 *
 * @param {object} ctx - host context.
 * @param {string} id - session identity.
 * @param {string[]} warnings - collected warnings.
 * @returns {Promise<{unpinned: boolean, unarchived: boolean, detached: number}>}
 */
async function cleanWorkspace(ctx, id, warnings) {
  const cleared = { unpinned: false, unarchived: false, detached: 0 }
  const registry = service(ctx, 'workspaceRegistry')
  if (registry === undefined) return cleared

  // Membership is read FIRST: `unpinSession` / `unarchiveSession` resolve
  // without writing for an id that is not in the set, so "did not throw" is not
  // evidence that anything was cleared. Reporting a no-op as a cleanup would
  // also make every unknown id look like a ghost and hide `SESSION_NOT_FOUND`.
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

/** Test seam: the workspace cleanup, reachable without a full host context. */
export const cleanWorkspaceForTest = cleanWorkspace

/**
 * Remove the projection-cache document through the live storage domain (so the
 * in-memory table and the file agree) and then unlink the document plus any
 * `.bak.*` siblings the table does not own.
 * @param {object} ctx - host context.
 * @param {string} id - session identity.
 * @param {string[]} warnings - collected warnings.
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
 * Delete every scheduled task bound to one session, through the schedule
 * service's public `edit` verb.
 * @param {object} ctx - host context.
 * @param {string} id - session identity.
 * @param {string[]} warnings - collected warnings.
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
 * Remove the session-scoped spill directories (full oversized tool output).
 *
 * The local spill backend's default root is **per process**
 * (`<tmpdir>/dsh-spill-XXXXXX`), so the active root alone would miss files a
 * previous DSH run left behind. Every root the backend could have used is
 * therefore swept: the composed store's `root`, plus each `<tmpdir>/dsh-spill-*`
 * directory that matches the backend's own default-root naming. The discovery
 * shape is deliberately exact — `dsh-spill-` plus the six characters `mkdtemp`
 * appends — because the backend's own startup sweep refuses to treat a
 * differently shaped `dsh-spill-…` directory as one of its roots. Only the exact
 * `session-<sha256(sessionId)[0:12]>` child is touched inside each root.
 *
 * @param {object} ctx - host context.
 * @param {string} id - session identity.
 * @param {string[]} warnings - collected warnings.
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
 * Ask a composed full-text search backend to reconcile its derived index once.
 * The seam has no deletion verb, but every search starts with one corpus
 * reconciliation and drops rows whose session log is gone.
 * @param {object} ctx - host context.
 */
async function reconcileSearchIndex(ctx) {
  const query = service(ctx, 'sessionQuery')
  if (query === undefined || typeof query.searchSessions !== 'function') return
  try {
    await query.searchSessions({ query: 'dsh-session-wipe', limit: 1 })
  } catch {
    // A disabled or uncomposed backend declines; that must never fail the delete.
  }
}

/**
 * Release a session that this process still holds, so its log can be removed.
 *
 * Order matters: cancel the turn first (so nothing wakes and rewrites the log),
 * then drop the live catalog entry through the store's own detach capability,
 * then wait for the catalog to actually report the session gone.
 *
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

/* ------------------------------------------------------------------ */
/* Plan and execute                                                    */
/* ------------------------------------------------------------------ */

/**
 * Resolve everything a delete would touch, without writing anything.
 * @param {object} ctx - host context.
 * @param {string} id - session identity.
 * @returns {Promise<object>} the plan.
 */
async function buildPlan(ctx, id) {
  const persistence = service(ctx, 'sessionPersistence')
  const registry = service(ctx, 'workspaceRegistry')
  const root = sessionsRoot(persistence)

  const rows = await storedHeaders(persistence)
  const byId = new Map(rows.map((row) => [row.header.id, row]))
  let target = byId.get(id)

  if (target === undefined) {
    let observed
    try {
      observed = await persistence?.stat?.(id)
    } catch {
      observed = undefined
    }
    if (observed !== undefined) target = { header: observed.header ?? observed }
    if (target?.header?.id !== id) target = undefined
  }

  const descendants = target === undefined ? [] : collectDescendants(rows, id)
  const ids = target === undefined ? [] : [id, ...descendants]

  const targets = []
  for (const targetId of ids) {
    const row = byId.get(targetId)
    const header = row?.header ?? (targetId === id ? target?.header : undefined) ?? { id: targetId }
    let directory
    if (target !== undefined) {
      try {
        directory = await resolveSessionDir(root, header, targetId, persistence)
      } catch (error) {
        if (error instanceof SessionPurgeError) throw error
        directory = undefined
      }
    }
    const activity = await activityOf(ctx, targetId)
    targets.push({
      id: targetId,
      directory: directory ?? null,
      missing: directory === undefined,
      resident: isResident(ctx, targetId),
      activity,
      active: activity.length > 0,
      sizeBytes: directory === undefined ? 0 : await directorySize(directory),
    })
  }

  // The registry's pin/archive sets are lazy getters over persisted state, so a
  // registry that has not finished loading throws instead of answering. A
  // preview must never fail over a display-only fact.
  const archived = includes(registry, 'archivedSessionIds', id)
  const pinned = includes(registry, 'pinnedSessionIds', id)

  return {
    sessionId: id,
    found: target !== undefined,
    root,
    // Any target counts, and the root id is checked directly as well: a session
    // missing from persistence but still held in the store must not fall through
    // to the ghost-cleanup path with its accounting rewritten underneath it.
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

/**
 * Rename every resolved directory to a hidden sibling. Returns the quarantine
 * records, or throws after restoring whatever it already moved.
 * @param {Array<{id: string, directory: string}>} artifacts - validated directories.
 * @returns {Promise<Array<{path: string, original: string, id: string}>>}
 */
async function quarantine(artifacts) {
  /** @type {Array<{path: string, original: string, id: string}>} */
  const moved = []
  try {
    for (const artifact of artifacts) {
      const target = join(dirname(artifact.directory), `.${basename(artifact.directory)}.dsh-purge-${randomUUID()}`)
      await rename(artifact.directory, target)
      moved.push({ path: target, original: artifact.directory, id: artifact.id })
    }
    return moved
  } catch (error) {
    const rollback = []
    for (const item of moved.reverse()) {
      try {
        await rename(item.path, item.original)
      } catch (rollbackError) {
        rollback.push(`${item.path}: ${messageOf(rollbackError)}`)
      }
    }
    const suffix = rollback.length === 0 ? '' : ` Rollback also failed for ${rollback.join('; ')}.`
    throw new SessionPurgeError('ARTIFACT_BUSY', `Could not quarantine a session directory: ${messageOf(error)}.${suffix}`, 409)
  }
}

/**
 * Ids whose delete is already running in this process, so two concurrent
 * requests cannot quarantine the same directory twice.
 */
const inFlight = new Set()

/**
 * Delete one session tree.
 *
 * Every refusal is decided before the first mutation: `pending`, then both
 * `activity` and `resident` are evaluated together and rejected together, so a
 * request that will be refused never stopped work or detached an entry on its
 * way there. Only after those answers are final does the mutation phase run:
 * stop work (the waterfall needs the live agent) → release loaded entries →
 * resolve and validate every directory → quarantine → metadata → purge.
 *
 * @param {object} ctx - host context.
 * @param {string} id - session identity.
 * @param {{force: boolean, stopActivity: boolean, includeDescendants: boolean}} options - request options.
 * @returns {Promise<object>} the deletion report.
 */
export async function purgeSession(ctx, id, options) {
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
 * @param {object} ctx - host context.
 * @param {string} id - session identity.
 * @param {{force: boolean, stopActivity: boolean, includeDescendants: boolean}} options - request options.
 * @returns {Promise<object>} the deletion report.
 */
async function runPurge(ctx, id, options) {
  const warnings = []
  const scopeOf = (plan) => (options.includeDescendants ? plan.targets : plan.targets.slice(0, 1))
  let plan = await buildPlan(ctx, id)
  let released = false
  let stopped = false

  const scopedRows = scopeOf(plan)
  const pendingTargets = await pendingIds(service(ctx, 'sessionPersistence'), scopedRows.map((row) => row.id))
  if (plan.pending || pendingTargets.length > 0) {
    const named = [...new Set([...(plan.pending ? [id] : []), ...pendingTargets])]
    throw new SessionPurgeError(
      'SESSION_PENDING',
      `Session${named.length === 1 ? '' : 's'} ${named.map((value) => `"${value}"`).join(', ')} still ha${named.length === 1 ? 's' : 've'} an unmaterialized write handle. Retry once the first turn settles.`,
      409,
      { sessionIds: named },
    )
  }

  // BOTH refusals are decided BEFORE the first mutation. If a request will be
  // rejected, it must leave the host exactly as it found it: stopping work or
  // detaching a live entry on the way to a SESSION_LOADED / SESSION_ACTIVE
  // refusal would break that promise.
  const scopeIds = (value) => (options.includeDescendants
    ? value.residentIds
    : value.residentIds.filter((residentId) => residentId === id))
  const pendingRefusals = []
  if (scopedRows.some((row) => row.active)) {
    pendingRefusals.push({ code: 'SESSION_ACTIVE', need: 'stopActivity' })
  }
  if (scopeIds(plan).length > 0) {
    pendingRefusals.push({ code: 'SESSION_LOADED', need: 'force' })
  }
  for (const refusal of pendingRefusals) {
    if (options[refusal.need] === true) continue
    if (refusal.code === 'SESSION_ACTIVE') {
      throw new SessionPurgeError(
        'SESSION_ACTIVE',
        `Session "${id}" still has work in progress. Tick "Stop its running work" to stop it and delete anyway.`,
        409,
        { activity: plan.activity },
      )
    }
    const residentIds = scopeIds(plan)
    throw new SessionPurgeError(
      'SESSION_LOADED',
      `Session${residentIds.length === 1 ? '' : 's'} ${residentIds.map((value) => `"${value}"`).join(', ')} still loaded in this DSH process. Tick "Release it from memory" to delete now, or restart DSH and delete without opening ${residentIds.length === 1 ? 'it' : 'them'}.`,
      409,
      { sessionIds: residentIds },
    )
  }

  // Now the mutations are allowed: stop work first (the waterfall needs the
  // live agent), then release the still-loaded entries.
  if (scopeOf(plan).some((row) => row.active)) {
    const activeIds = scopeOf(plan).filter((row) => row.active).map((row) => row.id)
    for (const activeId of activeIds) await stopActivity(ctx, activeId)
    for (let attempt = 0; attempt < 12; attempt += 1) {
      const stillActive = []
      for (const activeId of activeIds) if ((await activityOf(ctx, activeId)).length > 0) stillActive.push(activeId)
      if (stillActive.length === 0) break
      await new Promise((settle) => setTimeout(settle, 250))
    }
    plan = await buildPlan(ctx, id)
    if (scopeOf(plan).some((row) => row.active)) {
      throw new SessionPurgeError(
        'SESSION_STILL_ACTIVE',
        `Session "${id}" is still running work after a stop request. Retry once it settles.`,
        409,
        { activity: plan.activity },
      )
    }
    stopped = true
  }

  const residentIds = scopeIds(plan)
  if (residentIds.length > 0) {
    for (const residentId of residentIds) {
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

  if (!plan.found && plan.targets.every((row) => row.missing)) {
    // Nothing on disk and no header: still clear any leftover accounting so the
    // row does not survive as an unremovable ghost.
    const cleared = await cleanWorkspace(ctx, id, warnings)
    await cleanProjectionCache(ctx, id, warnings)
    const ghost = cleared.unpinned || cleared.unarchived || cleared.detached > 0
    if (!ghost) {
      throw new SessionPurgeError('SESSION_NOT_FOUND', `Session "${id}" was not found.`, 404)
    }
    try {
      ctx.emit('api-session/removed', id)
    } catch (error) {
      warnings.push({ code: 'REMOVED_EMIT_FAILED', message: `Removal broadcast failed for "${id}": ${messageOf(error)}` })
    }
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

  const rows = scopeOf(plan)

  // Validate every removable directory BEFORE moving anything: one refusal
  // leaves the whole request untouched.
  const artifacts = []
  for (const row of rows) {
    if (row.directory === null) continue
    const directory = await assertRemovable(plan.root, row.directory, row.id)
    artifacts.push({ id: row.id, directory })
  }

  // A stored session whose directory could not be resolved is NOT a delete.
  // Clearing its accounting here would hide the row while its log stays on
  // disk — the failure this plugin exists to prevent — so it is reported as a
  // refusal instead of a silent success.
  if (artifacts.length === 0 && plan.found) {
    throw new SessionPurgeError(
      'ARTIFACT_NOT_RESOLVED',
      `Session "${id}" is recorded but its log directory could not be resolved under "${plan.root}". Nothing was changed.`,
      409,
      { sessionIds: rows.map((row) => row.id) },
    )
  }

  const quarantined = await quarantine(artifacts)

  const report = {
    sessionId: id,
    deleted: [],
    cleaned: [],
    failed: [],
    warnings,
    released,
    stopped,
  }

  /** Ids whose accounting changed; a Set so one id is reported and broadcast once. */
  const cleanedIds = new Set()
  /** Ids whose directory this request actually quarantined. */
  const quarantinedIds = new Set(quarantined.map((item) => item.id))

  for (const row of rows) {
    // A row whose directory could not be resolved may still have its log on
    // disk. Clearing its accounting would hide the row while the log survives —
    // the one failure this plugin exists to prevent — so it is reported instead
    // of being counted as cleaned. (The root-only case is already refused above
    // by ARTIFACT_NOT_RESOLVED; this covers a subagent in a mixed tree.)
    if (!quarantinedIds.has(row.id)) {
      warnings.push({
        code: 'ARTIFACT_UNRESOLVED',
        message: `Session "${row.id}" is recorded but its log directory could not be resolved; its accounting was left untouched.`,
      })
      report.failed.push({ id: row.id, code: 'ARTIFACT_UNRESOLVED', message: 'log directory could not be resolved' })
      continue
    }
    const cleared = await cleanWorkspace(ctx, row.id, warnings)
    await cleanProjectionCache(ctx, row.id, warnings)
    await cleanSchedules(ctx, row.id, warnings)
    await cleanSpill(ctx, row.id, warnings)
    if (cleared.unpinned || cleared.unarchived || cleared.detached > 0) cleanedIds.add(row.id)
  }
  report.cleaned = [...cleanedIds]

  for (const item of quarantined) {
    try {
      await rm(item.path, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 })
      report.deleted.push(item.id)
    } catch (error) {
      warnings.push({
        code: 'ARTIFACT_LEAK',
        message: `Session data at "${item.path}" could not be removed: ${messageOf(error)}`,
        path: item.path,
      })
      report.failed.push({ id: item.id, code: 'PURGE_FAILED', message: messageOf(error) })
    }
  }

  await reconcileSearchIndex(ctx)
  const purgedIds = [...report.deleted, ...report.cleaned]
  await pruneSessionMeta(ctx, purgedIds)
  await pruneSearchIndex(ctx, purgedIds)

  // Tell every connected surface to drop the row. `api-session/removed` is a
  // declared host event the remote layer forwards to clients. The Set keeps one
  // broadcast per id even when it is both deleted and cleaned.
  for (const item of new Set([...report.deleted, ...report.cleaned])) {
    try {
      ctx.emit('api-session/removed', item)
    } catch (error) {
      warnings.push({ code: 'REMOVED_EMIT_FAILED', message: `Removal broadcast failed for "${item}": ${messageOf(error)}` })
    }
  }

  // A quarantined directory the purge could not remove is a partial failure,
  // not a success: the caller must be able to say so.
  report.partial = report.failed.length > 0

  for (const warning of warnings) ctx.logger?.warn?.(`[session-wipe] ${warning.code}: ${warning.message}`)

  return report
}

/* ------------------------------------------------------------------ */
/* Settings                                                            */
/* ------------------------------------------------------------------ */

/** @returns {string} absolute path to the plugin settings file. */
function settingsPath() {
  return join(dshHome(), ...SETTINGS_FILE)
}

/**
 * Read the persisted plugin settings. Missing or unreadable files fall back to
 * `{ language: 'auto', sidebarMode: 'native' }`.
 * @returns {Promise<{language: 'auto' | 'tr', sidebarMode: 'native' | 'daily'}>}
 */
export async function readSettings() {
  try {
    const raw = await readFile(settingsPath(), 'utf8')
    const parsed = JSON.parse(raw)
    const language = typeof parsed?.language === 'string' && LANGUAGES.has(parsed.language)
      ? /** @type {'auto' | 'tr'} */ (parsed.language)
      : 'auto'
    const sidebarMode = typeof parsed?.sidebarMode === 'string' && SIDEBAR_MODES.has(parsed.sidebarMode)
      ? /** @type {'native' | 'daily'} */ (parsed.sidebarMode)
      : 'native'
    return { language, sidebarMode }
  } catch {
    return { language: 'auto', sidebarMode: 'native' }
  }
}

/**
 * Persist plugin display settings under `DSH_HOME`, so choices survive
 * restarts where the local port (and `localStorage` origin) changes.
 * @param {{language?: unknown, sidebarMode?: unknown}} patch - settings update.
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
const SEARCH_INDEX_FILE_NAME = '.dsh-session-search-index.json'
const SEARCH_INDEX_VERSION = 2
const MAX_META_TAGS = 20
const MAX_TAG_LENGTH = 32
const MAX_NOTE_LENGTH = 1000
const MAX_SEARCH_QUERY_LENGTH = 200
const MAX_SEARCH_RESULTS = 60
const DEFAULT_SEARCH_BUDGET_MS = 220
const SEARCH_FLUSH_AFTER_MS = 3000
const MAX_COMPRESSED_LOG_BYTES = 64 * 1024 * 1024
const MAX_SINGLE_FRAME_BYTES = 16 * 1024 * 1024
const MAX_PLAIN_LOG_BYTES = 32 * 1024 * 1024
const MAX_SEARCHABLE_TEXT_CHARS = 120_000
const SEARCHABLE_HEAD_CHARS = 72_000
const MD_RESULT_LIMIT = 4000
const ZSTD_MAGIC = 0xfd2fb528
const ZSTD_SKIPPABLE_MIN = 0x184d2a50
const ZSTD_SKIPPABLE_MAX = 0x184d2a5f
const RESERVED_SESSION_IDS = new Set(['__proto__', 'constructor', 'prototype'])

/**
 * Per-root in-memory mirror of `<sessionsRoot>/.dsh-session-search-index.json`.
 * Keyed by resolved `sessionsRoot` so distinct roots (and tests) stay isolated.
 * @type {Map<string, { loaded: boolean, entries: Map<string, { sig: string, text: string }>, dirty: boolean, lastFlushAt: number }>}
 */
const searchIndexByRoot = new Map()

/** @param {unknown} id @returns {boolean} */
function isValidSessionId(id) {
  return typeof id === 'string' && SESSION_ID.test(id) && !RESERVED_SESSION_IDS.has(id)
}

/**
 * Absolute path of the persistent session metadata JSON file.
 * Lives directly under the sessions root (e.g. `~/.dsh/sessions/.dsh-session-meta.json`)
 * so it survives `DSH_HOME` resets when `sessions/` is mounted on its own volume.
 * @param {object} [ctx]
 * @returns {string}
 */
export function sessionMetaPath(ctx) {
  return join(sessionsRoot(service(ctx, 'sessionPersistence')), META_FILE_NAME)
}

/**
 * Absolute path of the derived full-text search index cache.
 * Lives under `sessionsRoot` so restarts do not have to re-decompress every log.
 * @param {object} [ctx]
 * @returns {string}
 */
export function searchIndexPath(ctx) {
  return join(sessionsRoot(service(ctx, 'sessionPersistence')), SEARCH_INDEX_FILE_NAME)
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
 * @param {object} [ctx]
 * @returns {Promise<Record<string, { pinned: boolean, tags: string[], note: string, updatedAt?: string }>>}
 */
async function readSessionMetaFile(ctx) {
  try {
    const raw = await readFile(sessionMetaPath(ctx), 'utf8')
    const parsed = JSON.parse(raw)
    const source = parsed?.sessions
    /** @type {Record<string, { pinned: boolean, tags: string[], note: string, updatedAt?: string }>} */
    const sessions = Object.create(null)
    if (source !== null && typeof source === 'object' && !Array.isArray(source)) {
      for (const [id, value] of Object.entries(source)) {
        if (!isValidSessionId(id)) continue
        const normalized = normalizeMetaEntry(value)
        if (normalized !== null) sessions[id] = normalized
      }
    }
    return { ...sessions }
  } catch {
    return {}
  }
}

/**
 * Per-file serialization chain so concurrent metadata mutations (and purges)
 * never interleave read-modify-write operations on disk.
 * @type {Map<string, Promise<unknown>>}
 */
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
 * Read DSH's native pinned session id set defensively (the getter throws
 * before the workspace registry finishes loading).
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
 * Best-effort sync of a pin toggle to DSH's native workspace pin state so the
 * left sidebar and Daily stay in sync. Never fails the Daily metadata write.
 * @param {object} ctx
 * @param {string} sessionId
 * @param {boolean} pinned
 */
async function syncNativePin(ctx, sessionId, pinned) {
  const controller = service(ctx, 'workspaceController')
  const registry = service(ctx, 'workspaceRegistry')
  try {
    if (pinned) {
      if (typeof controller?.pinSession === 'function') {
        await controller.pinSession({ sessionId })
        return
      }
      if (typeof registry?.pinSession === 'function' && !includes(registry, 'pinnedSessionIds', sessionId)) {
        await registry.pinSession(sessionId)
      }
    } else {
      if (typeof controller?.unpinSession === 'function') {
        await controller.unpinSession({ sessionId })
        return
      }
      if (typeof registry?.unpinSession === 'function' && includes(registry, 'pinnedSessionIds', sessionId)) {
        await registry.unpinSession(sessionId)
      }
    }
  } catch {
    // Native pin may decline (e.g. archived session or unmounted controller); Daily meta stays authoritative on disk.
  }
}

/**
 * Read all session metadata entries (`{ sessions: Record<string, SessionMeta> }`).
 * When DSH's `workspaceRegistry` is mounted, native pins are authoritative for
 * `pinned` so unpinning in DSH's sidebar also unpins in Daily.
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
 * Persist the metadata document atomically (temp file + rename).
 * @param {object} ctx
 * @param {Record<string, { pinned: boolean, tags: string[], note: string, updatedAt?: string }>} sessions
 */
async function saveSessionMetaMap(ctx, sessions) {
  const target = sessionMetaPath(ctx)
  const payload = JSON.stringify({ version: 1, sessions }, null, 2)
  await writeAtomicJson(target, payload)
}

/**
 * Update pin, tags, or note for one session, syncing pins with DSH natively.
 * Writes are serialized per metadata file, and an optional `expectedUpdatedAt`
 * guards against overwriting concurrent edits from another device (409).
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
    if (patch?.pinned !== undefined) {
      await syncNativePin(ctx, sessionId, nextPinned)
    }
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
/* Session log reading, persistent content index, and Markdown export  */
/* ------------------------------------------------------------------ */

/**
 * Case-fold text for search while preserving 1-to-1 UTF-16 length for Turkish
 * dotted capital `İ` (`'İ'.toLowerCase()` otherwise expands to `'i\u0307'`).
 * @param {string} text
 * @returns {string}
 */
export function foldForSearch(text) {
  return String(text ?? '').toLowerCase().replace(/\u0307/g, '')
}

/**
 * Scan RFC 8878 zstd frame boundaries in a concatenated multi-frame buffer.
 * DSH appends each batch as an independent zstd frame, and Node's
 * `zlib.zstdDecompress` stops after the first frame (leaving only the session
 * header). A half-written trailing frame is reported as `tornStart` so callers
 * can still decode all complete preceding frames on live sessions.
 * @param {Buffer} buf
 * @returns {{ frames: Array<{ start: number, end: number }>, tornStart: number | null, tornReason: string | null }}
 */
export function scanZstdFrames(buf) {
  /** @type {Array<{ start: number, end: number }>} */
  const frames = []
  let offset = 0
  while (offset < buf.length) {
    if (buf.length - offset < 4) return { frames, tornStart: offset, tornReason: 'magic' }
    const magic = buf.readUInt32LE(offset)
    if (magic >= ZSTD_SKIPPABLE_MIN && magic <= ZSTD_SKIPPABLE_MAX) {
      if (buf.length - offset < 8) return { frames, tornStart: offset, tornReason: 'skippable-header' }
      const skipSize = buf.readUInt32LE(offset + 4)
      const next = offset + 8 + skipSize
      if (next > buf.length) return { frames, tornStart: offset, tornReason: 'skippable-payload' }
      offset = next
      continue
    }
    if (magic !== ZSTD_MAGIC) return { frames, tornStart: offset, tornReason: 'magic' }
    const start = offset
    offset += 4
    if (offset >= buf.length) return { frames, tornStart: start, tornReason: 'descriptor' }

    const descriptor = buf.readUInt8(offset++)
    const fcsFlag = descriptor >>> 6
    const singleSegment = (descriptor & 0x20) !== 0
    const hasChecksum = (descriptor & 0x04) !== 0
    const dictIdFlag = descriptor & 0x03

    const dictIdBytes = dictIdFlag === 3 ? 4 : dictIdFlag
    const fcsBytes = fcsFlag === 0 ? (singleSegment ? 1 : 0) : 1 << fcsFlag
    const windowBytes = singleSegment ? 0 : 1

    const headerRest = windowBytes + dictIdBytes + fcsBytes
    if (buf.length - offset < headerRest) return { frames, tornStart: start, tornReason: 'header' }
    offset += headerRest

    let finished = false
    while (!finished) {
      if (buf.length - offset < 3) return { frames, tornStart: start, tornReason: 'block-header' }
      const blockHeader = buf.readUIntLE(offset, 3)
      offset += 3
      const last = (blockHeader & 1) !== 0
      const type = (blockHeader >>> 1) & 0x03
      const size = blockHeader >>> 3
      if (type === 3) return { frames, tornStart: start, tornReason: 'block-type-reserved' }
      const payload = type === 1 ? 1 : size
      if (buf.length - offset < payload) return { frames, tornStart: start, tornReason: 'block-payload' }
      offset += payload
      if (last) finished = true
    }

    if (hasChecksum) {
      if (buf.length - offset < 4) return { frames, tornStart: start, tornReason: 'checksum' }
      offset += 4
    }
    frames.push({ start, end: offset })
  }
  return { frames, tornStart: null, tornReason: null }
}

/**
 * Pick the preferred log file inside one session directory (highest version
 * compressed `.jsonl.zstd` first, then plain `.jsonl`).
 * @param {string} dir
 * @returns {Promise<string | null>}
 */
async function pickLogFileInDir(dir) {
  let files
  try {
    files = await readdir(dir)
  } catch {
    return null
  }
  const scored = []
  for (const name of files) {
    const match = /^session(?:\.v(\d+))?\.jsonl(\.zstd|\.zst)?$/.exec(name)
    if (match !== null) {
      const version = match[1] ? Number(match[1]) : 0
      const compressed = match[2] ? 1 : 0
      scored.push({ name, score: version * 10 + compressed + 100 })
    } else if (name.endsWith('.jsonl.zstd') || name.endsWith('.jsonl.zst')) {
      scored.push({ name, score: 20 })
    } else if (name.endsWith('.jsonl')) {
      scored.push({ name, score: 10 })
    }
  }
  if (scored.length === 0) return null
  scored.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name))
  return join(dir, scored[0].name)
}

/**
 * Locate the log file (`.jsonl.zstd` or `.jsonl`) for one session id.
 * Tries `persistence.locate(header)` (the real DSH signature), then
 * `persistence.locate(sessionId)`, then `conventionalSessionDir`, then a
 * two-level scan under `sessionsRoot`.
 * @param {object} ctx
 * @param {string} sessionId
 * @param {object} [header]
 * @returns {Promise<string | null>}
 */
async function resolveLogFile(ctx, sessionId, header) {
  const persistence = service(ctx, 'sessionPersistence')
  const root = sessionsRoot(persistence)
  if (typeof persistence?.locate === 'function') {
    const locateArgs = header && typeof header === 'object' ? [header, sessionId] : [sessionId]
    for (const arg of locateArgs) {
      try {
        const located = await persistence.locate(arg)
        const candidate = typeof located === 'string' ? located : located?.path
        if (typeof candidate === 'string' && isInside(root, candidate)) {
          const info = await stat(candidate).catch(() => null)
          if (info?.isFile()) return candidate
          if (info?.isDirectory()) {
            const picked = await pickLogFileInDir(candidate)
            if (picked !== null) return picked
          }
        }
      } catch {
        // Try next candidate or fall through to layout lookup.
      }
    }
  }

  if (header && typeof header === 'object') {
    const conventional = conventionalSessionDir(root, header, sessionId)
    if (isInside(root, conventional)) {
      const picked = await pickLogFileInDir(conventional)
      if (picked !== null) return picked
    }
  }

  // Two-level scan under sessionsRoot: <bucket>/<encodeSegment(sessionId)>/session*.jsonl(.zstd)
  let buckets
  try {
    buckets = await readdir(root, { withFileTypes: true })
  } catch {
    return null
  }
  const encoded = encodeSegment(sessionId)
  for (const bucket of buckets) {
    if (!bucket.isDirectory() || bucket.name.startsWith('.')) continue
    const dir = join(root, bucket.name, encoded)
    if (!isInside(root, dir)) continue
    const picked = await pickLogFileInDir(dir)
    if (picked !== null) return picked
  }
  return null
}

/**
 * Read and decode a session log file (multi-frame `.jsonl.zstd` or plain
 * `.jsonl`) as UTF-8 text, tolerating a truncated trailing zstd frame.
 * @param {string} filePath
 * @returns {Promise<string>}
 */
async function readLogUtf8(filePath) {
  const raw = await readFile(filePath)
  const isCompressed = filePath.endsWith('.zstd') || filePath.endsWith('.zst')
    || (raw.length >= 4 && raw.readUInt32LE(0) === ZSTD_MAGIC)
  if (!isCompressed) {
    if (raw.byteLength > MAX_PLAIN_LOG_BYTES) {
      return raw.subarray(0, MAX_PLAIN_LOG_BYTES).toString('utf8')
    }
    return raw.toString('utf8')
  }
  const scan = scanZstdFrames(raw)
  if (scan.frames.length === 0) {
    const out = await decompressZstd(raw, { maxOutputLength: MAX_SINGLE_FRAME_BYTES })
    return out.toString('utf8')
  }
  const chunks = []
  let totalBytes = 0
  for (const frame of scan.frames) {
    let decoded
    try {
      decoded = zstdDecompressSync(raw.subarray(frame.start, frame.end), { maxOutputLength: MAX_SINGLE_FRAME_BYTES })
    } catch {
      continue
    }
    totalBytes += decoded.byteLength
    chunks.push(decoded)
    if (totalBytes >= MAX_PLAIN_LOG_BYTES) break
  }
  return Buffer.concat(chunks).toString('utf8')
}

/**
 * Parse a JSON string of tool arguments defensively, keeping raw text on failure.
 * @param {unknown} raw
 * @returns {{ raw: unknown, value: unknown }}
 */
function parseToolArguments(raw) {
  if (typeof raw !== 'string') return { raw, value: raw ?? null }
  try {
    return { raw, value: JSON.parse(raw) }
  } catch {
    return { raw, value: raw }
  }
}

/**
 * Short one-line hint for a tool call summary (command, path, query, url, etc.).
 * @param {unknown} args
 * @param {number} [limit]
 * @returns {string}
 */
function toolCallHint(args, limit = 72) {
  if (args === null || typeof args !== 'object') return ''
  const obj = /** @type {Record<string, unknown>} */ (args)
  for (const key of ['description', 'command', 'path', 'file_path', 'pattern', 'query', 'prompt', 'url', 'name']) {
    const val = obj[key]
    if (typeof val === 'string' && val.trim() !== '') {
      const flat = val.replace(/\s+/g, ' ').trim()
      const cps = Array.from(flat)
      return cps.length <= limit ? flat : `${cps.slice(0, limit).join('')}…`
    }
  }
  return ''
}

/**
 * Extract plain readable text and tool call references from a message content field.
 * Skips thinking/reasoning blocks so internal model thought never pollutes search or export.
 * @param {unknown} content
 * @returns {{ text: string, tools: Array<{ name: string, callId?: string, rawArgs?: unknown, args?: unknown }> }}
 */
function extractContentParts(content) {
  if (typeof content === 'string') return { text: content.trim(), tools: [] }
  if (!Array.isArray(content)) return { text: '', tools: [] }
  const texts = []
  /** @type {Array<{ name: string, callId?: string, rawArgs?: unknown, args?: unknown }>} */
  const tools = []
  for (const block of content) {
    if (typeof block === 'string') {
      if (block.trim() !== '') texts.push(block.trim())
      continue
    }
    if (block === null || typeof block !== 'object') continue
    const type = typeof block.type === 'string' ? block.type.toLowerCase() : ''
    if (type === 'thinking' || type === 'reasoning' || type === 'redacted_thinking') continue
    if (type === 'text' || type === 'input_text' || type === 'output_text' || type === '') {
      const value = typeof block.text === 'string' ? block.text : typeof block.content === 'string' ? block.content : ''
      if (value.trim() !== '') texts.push(value.trim())
    } else if (type === 'tool-call' || type === 'tool_use' || type === 'toolcall' || type === 'function_call') {
      const name = typeof block.name === 'string' ? block.name : typeof block.toolName === 'string' ? block.toolName : ''
      const callId = typeof block.callId === 'string' ? block.callId : typeof block.id === 'string' ? block.id : undefined
      const parsedArgs = parseToolArguments(block.arguments ?? block.input ?? null)
      if (name !== '') {
        tools.push({
          name,
          ...(callId ? { callId } : {}),
          rawArgs: parsedArgs.raw,
          args: parsedArgs.value,
        })
      }
    }
  }
  return { text: texts.join('\n\n'), tools }
}

/** Event types that are never user/assistant conversation turns. */
const NON_CHAT_EVENT_PREFIXES = [
  'tool/result',
  'system/',
  'developer/',
  'compaction/',
  'turn/',
  'step/',
  'usage/',
  'agent/',
  'deliverables/',
  'subagent/',
  'surface/',
  'session',
]

/**
 * Create a mutable accumulator for parsing a stream of session JSONL entries.
 * @param {object} [headerOverride]
 * @param {{ includeTools?: boolean }} [options]
 */
function createParseState(headerOverride, options = {}) {
  return {
    includeTools: options.includeTools === true,
    title: typeof headerOverride?.title === 'string' ? headerOverride.title.trim() : '',
    cwd: typeof headerOverride?.cwd === 'string' ? headerOverride.cwd.trim() : '',
    createdAt: typeof headerOverride?.createdAt === 'number' && Number.isFinite(headerOverride.createdAt)
      ? headerOverride.createdAt
      : undefined,
    updatedAt: typeof headerOverride?.updatedAt === 'number' && Number.isFinite(headerOverride.updatedAt)
      ? headerOverride.updatedAt
      : undefined,
    /** @type {Array<{ role: 'user' | 'assistant' | 'checkpoint', text: string, tools: string[], toolDetails: Array<{ callId: string | null, name: string, rawArgs: unknown, args: unknown, result: string | null, isError: boolean, unmatched?: boolean }>, time?: number }>} */
    turns: [],
    /** @type {Map<string, { callId: string | null, name: string, rawArgs: unknown, args: unknown, result: string | null, isError: boolean, unmatched?: boolean }>} */
    byCallId: new Map(),
    corruptLines: 0,
    corruptFrames: 0,
    unmatchedToolResults: 0,
  }
}

/**
 * Append an assistant text/tools chunk, merging consecutive assistant messages
 * into a single chronological assistant turn (matching real DSH multi-step turns).
 * @param {ReturnType<typeof createParseState>} state
 * @param {string} text
 * @param {Array<{ name: string, callId?: string, rawArgs?: unknown, args?: unknown }>} tools
 * @param {number | undefined} time
 */
function pushAssistantChunk(state, text, tools, time) {
  /** @type {Array<{ callId: string | null, name: string, rawArgs: unknown, args: unknown, result: string | null, isError: boolean }>} */
  const newDetails = []
  for (const tool of tools) {
    if (tool.callId && state.byCallId.has(tool.callId)) {
      const existing = state.byCallId.get(tool.callId)
      // Update arguments if the streaming `tool/call` event supplied richer final args.
      if (existing && (existing.args === null || existing.args === undefined) && tool.args !== null && tool.args !== undefined) {
        existing.args = tool.args
        existing.rawArgs = tool.rawArgs
      }
      continue
    }
    const detail = {
      callId: tool.callId ?? null,
      name: tool.name,
      rawArgs: tool.rawArgs ?? null,
      args: tool.args ?? null,
      result: null,
      isError: false,
    }
    if (detail.callId) state.byCallId.set(detail.callId, detail)
    newDetails.push(detail)
  }
  if (text === '' && newDetails.length === 0) return
  const last = state.turns[state.turns.length - 1]
  if (last !== undefined && last.role === 'assistant') {
    if (text !== '') last.text = last.text !== '' ? `${last.text}\n\n${text}` : text
    for (const detail of newDetails) {
      last.tools.push(detail.name)
      last.toolDetails.push(detail)
    }
    return
  }
  state.turns.push({
    role: 'assistant',
    text,
    tools: newDetails.map((d) => d.name),
    toolDetails: newDetails,
    ...(time !== undefined ? { time } : {}),
  })
}

/**
 * Consume one parsed JSONL object (real DSH v4 event or legacy flat message).
 * @param {ReturnType<typeof createParseState>} state
 * @param {any} entry
 */
function consumeSessionEntry(state, entry) {
  if (entry === null || typeof entry !== 'object') return
  const type = typeof entry.type === 'string' ? entry.type : ''
  const data = entry.data && typeof entry.data === 'object' ? entry.data : null

  // Timestamps: real DSH v4 events stamp `time` (epoch ms).
  const eventTime = typeof entry.time === 'number' && Number.isFinite(entry.time)
    ? entry.time
    : typeof entry.timestamp === 'number' && Number.isFinite(entry.timestamp)
      ? entry.timestamp
      : undefined
  if (eventTime !== undefined) {
    if (state.createdAt === undefined) state.createdAt = eventTime
    state.updatedAt = eventTime
  }
  if (typeof entry.createdAt === 'number' && Number.isFinite(entry.createdAt) && state.createdAt === undefined) {
    state.createdAt = entry.createdAt
  }
  if (typeof entry.updatedAt === 'number' && Number.isFinite(entry.updatedAt)) {
    state.updatedAt = entry.updatedAt
  }

  // Header & title metadata
  if (typeof entry.title === 'string' && entry.title.trim() !== '') state.title = entry.title.trim()
  if (typeof entry.displayTitle === 'string' && entry.displayTitle.trim() !== '') state.title = entry.displayTitle.trim()
  if (typeof entry.cwd === 'string' && entry.cwd.trim() !== '' && state.cwd === '') state.cwd = entry.cwd.trim()
  if (entry.header && typeof entry.header === 'object') {
    if (typeof entry.header.title === 'string' && entry.header.title.trim() !== '') state.title = entry.header.title.trim()
    if (typeof entry.header.cwd === 'string' && state.cwd === '') state.cwd = entry.header.cwd
    if (typeof entry.header.createdAt === 'number' && state.createdAt === undefined) state.createdAt = entry.header.createdAt
  }
  if (data !== null && (type === 'session/title' || type === 'title/set' || type === 'title/updated' || type === 'session/renamed')) {
    const nextTitle = typeof data.title === 'string' ? data.title.trim() : ''
    if (nextTitle !== '') state.title = nextTitle
    return
  }

  // Real DSH v4 `user/message`: content lives directly on `entry.data.content`.
  // Only human messages (`source.kind === 'user'` or absent `source`) count as user turns;
  // compaction checkpoints are preserved for export only; injected context is skipped.
  if (type === 'user/message') {
    const sourceKind = typeof data?.source?.kind === 'string' ? data.source.kind : ''
    if (sourceKind === 'compact-checkpoint') {
      if (!state.includeTools) return
      const rawContent = data?.content !== undefined ? data.content : data?.message?.content
      const { text } = extractContentParts(rawContent)
      if (text !== '') {
        state.turns.push({ role: 'checkpoint', text, tools: [], toolDetails: [], ...(eventTime !== undefined ? { time: eventTime } : {}) })
      }
      return
    }
    if (sourceKind !== '' && sourceKind !== 'user') return
    const rawContent = data?.content !== undefined
      ? data.content
      : data?.message?.content !== undefined
        ? data.message.content
        : entry.content
    const { text } = extractContentParts(rawContent)
    if (text !== '') {
      state.turns.push({ role: 'user', text, tools: [], toolDetails: [], ...(eventTime !== undefined ? { time: eventTime } : {}) })
    }
    return
  }

  // Real DSH v4 `assistant/message`: content lives on `entry.data.message.content`.
  if (type === 'assistant/message') {
    const rawContent = data?.message?.content !== undefined
      ? data.message.content
      : data?.content !== undefined
        ? data.content
        : entry.message?.content !== undefined
          ? entry.message.content
          : entry.content
    const { text, tools } = extractContentParts(rawContent)
    pushAssistantChunk(state, text, tools, eventTime)
    return
  }

  // Real DSH v4 `tool/call` event (deduped by `callId` against announced blocks).
  if (type === 'tool/call') {
    const name = typeof data?.name === 'string' ? data.name : ''
    const callId = typeof data?.callId === 'string' ? data.callId : typeof data?.id === 'string' ? data.id : undefined
    const parsedArgs = parseToolArguments(data?.arguments ?? null)
    if (name !== '') {
      pushAssistantChunk(state, '', [{ name, ...(callId ? { callId } : {}), rawArgs: parsedArgs.raw, args: parsedArgs.value }], eventTime)
    }
    return
  }

  // Real DSH v4 `tool/result` event — attached to its matching call for Markdown export only.
  // If no matching call exists (e.g. truncated/compacted log), preserve the output under an unmatched entry.
  if (type === 'tool/result') {
    if (!state.includeTools) return
    const callId = typeof data?.message?.toolCallId === 'string'
      ? data.message.toolCallId
      : typeof data?.callId === 'string'
        ? data.callId
        : null
    const rawContent = data?.message?.content !== undefined ? data.message.content : data?.content
    const { text } = extractContentParts(rawContent)
    const isError = data?.message?.isError === true || data?.isError === true
    const detail = callId !== null ? state.byCallId.get(callId) : undefined
    if (detail) {
      if (text !== '') detail.result = text
      if (isError) detail.isError = true
      return
    }
    if (text === '') return
    const fallbackName = typeof data?.message?.toolName === 'string' && data.message.toolName.trim() !== ''
      ? data.message.toolName.trim()
      : typeof data?.name === 'string' && data.name.trim() !== ''
        ? data.name.trim()
        : 'unknown'
    state.unmatchedToolResults += 1
    const orphan = {
      callId,
      name: fallbackName,
      rawArgs: null,
      args: null,
      result: text,
      isError,
      unmatched: true,
    }
    const last = state.turns[state.turns.length - 1]
    if (last !== undefined && last.role === 'assistant') {
      last.tools.push(orphan.name)
      last.toolDetails.push(orphan)
    } else {
      state.turns.push({
        role: 'assistant',
        text: '',
        tools: [orphan.name],
        toolDetails: [orphan],
        ...(eventTime !== undefined ? { time: eventTime } : {}),
      })
    }
    return
  }

  // Explicitly skip all other namespaced DSH events (system/message, compaction/*, etc.).
  if (type !== '' && (type.includes('/') || NON_CHAT_EVENT_PREFIXES.some((prefix) => type === prefix || type.startsWith(prefix)))) {
    return
  }

  // Legacy / generic flat message format (`{ type: 'message', role, content }` or `{ message: { role, content } }`).
  const msg = entry.message && typeof entry.message === 'object' ? entry.message : entry
  const rawRole = typeof msg.role === 'string' ? msg.role.toLowerCase() : ''
  if (rawRole !== 'user' && rawRole !== 'assistant') return
  const rawContent = msg.content !== undefined ? msg.content : msg.text
  const { text, tools } = extractContentParts(rawContent)
  if (rawRole === 'user') {
    if (text !== '') state.turns.push({ role: 'user', text, tools: [], toolDetails: [], ...(eventTime !== undefined ? { time: eventTime } : {}) })
  } else {
    pushAssistantChunk(state, text, tools, eventTime)
  }
}

/**
 * Fast pre-filter for giant non-chat JSONL lines during search indexing (e.g.
 * multi-megabyte `tool/result` command output or base64 attachments) so we avoid
 * `JSON.parse` overhead on them. Export mode (`includeTools: true`) keeps `tool/result`.
 * @param {string} trimmed
 * @param {boolean} includeTools
 * @returns {boolean}
 */
function shouldSkipHugeLine(trimmed, includeTools) {
  if (trimmed.length < 4096) return false
  const head = trimmed.slice(0, 160)
  if (includeTools) {
    return /"type"\s*:\s*"(?:system\/message|developer\/message|agent\/inbox\/spliced|compaction\/)/.test(head)
  }
  return /"type"\s*:\s*"(?:tool\/result|system\/message|developer\/message|agent\/inbox\/spliced|compaction\/)/.test(head)
}

/**
 * Consume a batch of raw UTF-8 JSONL text into `state`, returning any incomplete
 * trailing line fragment to prepend to the next frame.
 * @param {ReturnType<typeof createParseState>} state
 * @param {string} chunk
 * @param {string} carry
 * @returns {string}
 */
function consumeJsonlChunk(state, chunk, carry) {
  const combined = carry !== '' ? carry + chunk : chunk
  const lines = combined.split(/\r?\n/)
  const nextCarry = lines.pop() ?? ''
  for (const line of lines) {
    const trimmed = line.trim()
    if (trimmed === '' || trimmed[0] !== '{') continue
    if (shouldSkipHugeLine(trimmed, state.includeTools)) continue
    let entry
    try {
      entry = JSON.parse(trimmed)
    } catch {
      state.corruptLines += 1
      continue
    }
    consumeSessionEntry(state, entry)
  }
  return nextCarry
}

/**
 * Finalize a parse state into the public parsed session shape.
 * @param {ReturnType<typeof createParseState>} state
 */
function finalizeParseState(state) {
  return {
    title: state.title,
    cwd: state.cwd,
    createdAt: state.createdAt,
    updatedAt: state.updatedAt,
    turns: state.turns.map(({ role, text, tools, toolDetails, time }) => ({
      role,
      text,
      tools,
      toolDetails,
      ...(time !== undefined ? { time } : {}),
    })),
    stats: {
      corruptLines: state.corruptLines,
      corruptFrames: state.corruptFrames,
      unmatchedToolResults: state.unmatchedToolResults,
    },
  }
}

/**
 * Parse a decoded JSONL log into header metadata and chronological turns.
 * @param {string} utf8
 * @param {{ includeTools?: boolean }} [options]
 */
export function parseSessionJsonl(utf8, options = {}) {
  const state = createParseState(undefined, options)
  const rest = consumeJsonlChunk(state, String(utf8 ?? ''), '')
  const trimmed = rest.trim()
  if (trimmed !== '' && trimmed[0] === '{' && !shouldSkipHugeLine(trimmed, state.includeTools)) {
    try {
      consumeSessionEntry(state, JSON.parse(trimmed))
    } catch {
      state.corruptLines += 1
    }
  }
  return finalizeParseState(state)
}

/**
 * Parse an in-memory DSH event array (from `sessions.get(id).snapshotEvents()`
 * or `sessionPersistence.open(id, 'read')`).
 * @param {readonly any[]} events
 * @param {object} [header]
 * @param {{ includeTools?: boolean }} [options]
 */
export function parseSessionEvents(events, header, options = {}) {
  const state = createParseState(header, options)
  if (Array.isArray(events)) {
    for (const event of events) consumeSessionEntry(state, event)
  }
  return finalizeParseState(state)
}

/**
 * Parse a log file directly frame-by-frame so huge multi-frame `.jsonl.zstd`
 * logs with multi-megabyte tool results never blow memory limits or drop frames.
 * @param {string} filePath
 * @param {object} [header]
 * @param {{ includeTools?: boolean }} [options]
 */
async function parseLogFile(filePath, header, options = {}) {
  const info = await stat(filePath)
  if (info.size > MAX_COMPRESSED_LOG_BYTES) {
    return finalizeParseState(createParseState(header, options))
  }
  const raw = await readFile(filePath)
  const isCompressed = filePath.endsWith('.zstd') || filePath.endsWith('.zst')
    || (raw.length >= 4 && raw.readUInt32LE(0) === ZSTD_MAGIC)
  if (!isCompressed) {
    const slice = raw.byteLength > MAX_PLAIN_LOG_BYTES ? raw.subarray(0, MAX_PLAIN_LOG_BYTES) : raw
    const parsed = parseSessionJsonl(slice.toString('utf8'), options)
    if (parsed.cwd === '' && typeof header?.cwd === 'string') parsed.cwd = header.cwd
    if (parsed.createdAt === undefined && typeof header?.createdAt === 'number') parsed.createdAt = header.createdAt
    return parsed
  }

  const scan = scanZstdFrames(raw)
  if (scan.frames.length === 0) {
    const utf8 = await readLogUtf8(filePath)
    return parseSessionJsonl(utf8, options)
  }

  const state = createParseState(header, options)
  if (scan.tornStart !== null) state.corruptFrames += 1
  let carry = ''
  for (const frame of scan.frames) {
    let decoded
    try {
      decoded = zstdDecompressSync(raw.subarray(frame.start, frame.end), { maxOutputLength: MAX_SINGLE_FRAME_BYTES })
    } catch {
      state.corruptFrames += 1
      continue
    }
    carry = consumeJsonlChunk(state, decoded.toString('utf8'), carry)
  }
  const tail = carry.trim()
  if (tail !== '' && tail[0] === '{' && !shouldSkipHugeLine(tail, state.includeTools)) {
    try {
      consumeSessionEntry(state, JSON.parse(tail))
    } catch {
      state.corruptLines += 1
    }
  }
  return finalizeParseState(state)
}

/**
 * Build clamped searchable plain text from a parsed session (user + assistant message bodies only,
 * excluding session title so "Messages only" search does not match title-only hits).
 * @param {{ title: string, turns: Array<{ role: string, text: string }> }} parsed
 * @returns {string}
 */
function buildSearchableText(parsed) {
  const chunks = []
  for (const turn of parsed.turns) {
    if (turn.role !== 'user' && turn.role !== 'assistant') continue
    if (turn.text !== '') chunks.push(turn.text)
  }
  const joined = chunks.join('\n')
  if (joined.length <= MAX_SEARCHABLE_TEXT_CHARS) return joined
  const tailLen = MAX_SEARCHABLE_TEXT_CHARS - SEARCHABLE_HEAD_CHARS
  return `${joined.slice(0, SEARCHABLE_HEAD_CHARS)}\n…\n${joined.slice(-tailLen)}`
}

/**
 * Read a session's parsed conversation from (1) live memory if loaded,
 * (2) on-disk multi-frame JSONL/zstd log, or (3) `sessionPersistence.open(id, 'read')`.
 * @param {object} ctx
 * @param {string} sessionId
 * @param {object} [header]
 * @param {{ includeTools?: boolean }} [options]
 * @returns {Promise<ReturnType<typeof finalizeParseState> | null>}
 */
async function readParsedSession(ctx, sessionId, header, options = {}) {
  const live = service(ctx, 'sessions')?.get?.(sessionId)
  if (live !== undefined && typeof live.snapshotEvents === 'function') {
    try {
      const events = live.snapshotEvents()
      if (Array.isArray(events) && events.length > 0) {
        return parseSessionEvents(events, live.header ?? header, options)
      }
    } catch {
      // Fall through to disk/persistence read.
    }
  }

  const filePath = await resolveLogFile(ctx, sessionId, header)
  if (filePath !== null) {
    return parseLogFile(filePath, header, options)
  }

  const persistence = service(ctx, 'sessionPersistence')
  if (typeof persistence?.open === 'function') {
    let handle
    try {
      handle = await persistence.open(sessionId, 'read')
      const result = await handle.read()
      return parseSessionEvents(result?.events ?? [], handle.header ?? header, options)
    } catch {
      return null
    } finally {
      await handle?.close?.().catch?.(() => {})
    }
  }
  return null
}

/**
 * Load (once per root) the persistent search index cache from disk, sharing
 * one in-flight opening Promise so concurrent cold-start callers never observe
 * a half-loaded empty map.
 * @param {string} root
 */
async function openSearchIndex(root) {
  let state = searchIndexByRoot.get(root)
  if (state !== undefined) {
    if (state.opening !== null) await state.opening
    return state
  }
  state = {
    entries: new Map(),
    dirty: false,
    lastFlushAt: Date.now(),
    savedAt: null,
    opening: null,
    indexing: null,
  }
  searchIndexByRoot.set(root, state)
  state.opening = (async () => {
    try {
      const raw = await readFile(join(root, SEARCH_INDEX_FILE_NAME), 'utf8')
      const parsed = JSON.parse(raw)
      if (parsed?.version === SEARCH_INDEX_VERSION && parsed.sessions && typeof parsed.sessions === 'object') {
        if (typeof parsed.savedAt === 'number' && Number.isFinite(parsed.savedAt)) {
          state.savedAt = parsed.savedAt
        }
        for (const [id, record] of Object.entries(parsed.sessions)) {
          if (!isValidSessionId(id)) continue
          if (record && typeof record.sig === 'string' && typeof record.text === 'string') {
            state.entries.set(id, { sig: record.sig, text: record.text })
          }
        }
      }
    } catch {
      // Missing or unreadable index is a normal cold start.
    } finally {
      state.opening = null
    }
  })()
  await state.opening
  return state
}

/**
 * Flush the persistent search index to disk atomically (best-effort; never throws).
 * @param {string} root
 * @param {{ entries: Map<string, { sig: string, text: string }>, dirty: boolean, lastFlushAt: number, savedAt: number | null }} state
 * @param {boolean} [force]
 */
async function flushSearchIndex(root, state, force = false) {
  if (!state.dirty && !force) return
  /** @type {Record<string, { sig: string, text: string }>} */
  const sessions = {}
  for (const [id, entry] of state.entries) {
    sessions[id] = { sig: entry.sig, text: entry.text }
  }
  try {
    const savedAt = Date.now()
    const payload = JSON.stringify({ version: SEARCH_INDEX_VERSION, savedAt, sessions })
    await writeAtomicJson(join(root, SEARCH_INDEX_FILE_NAME), payload)
    state.dirty = false
    state.lastFlushAt = savedAt
    state.savedAt = savedAt
  } catch {
    // A derived cache write failure must never break search or purge.
  }
}

/**
 * Drop deleted session ids from the persistent content search index immediately.
 * @param {object} ctx
 * @param {string[]} ids
 */
async function pruneSearchIndex(ctx, ids) {
  if (!Array.isArray(ids) || ids.length === 0) return
  try {
    const root = sessionsRoot(service(ctx, 'sessionPersistence'))
    const state = await openSearchIndex(root)
    let changed = false
    for (const id of ids) {
      if (state.entries.delete(id)) changed = true
    }
    if (changed) {
      state.dirty = true
      await flushSearchIndex(root, state, true)
    }
  } catch {
    // Best-effort derived cache cleanup.
  }
}

/**
 * Best-effort read of the cached display title from DSH's projection cache
 * (`<DSH_HOME>/storages/session_projcache/sessions/<id>.json`).
 * @param {string} sessionId
 * @returns {Promise<string>}
 */
async function readProjCacheTitle(sessionId) {
  try {
    const raw = await readFile(join(dshHome(), ...PROJ_CACHE_DIR, `${sessionId}.json`), 'utf8')
    const parsed = JSON.parse(raw)
    const titleRow = parsed?.rows?.title
    const value = titleRow && typeof titleRow === 'object' && 'val' in titleRow ? titleRow.val : titleRow
    return typeof value === 'string' ? value.trim() : ''
  } catch {
    return ''
  }
}

/**
 * List top-level session candidates sorted newest-first, pruning deleted entries
 * from the in-memory search index.
 * @param {object} ctx
 * @param {{ entries: Map<string, { sig: string, text: string }>, dirty: boolean }} index
 */
async function listIndexCandidates(ctx, index) {
  const persistence = service(ctx, 'sessionPersistence')
  let listed = []
  if (typeof persistence?.list === 'function') {
    try {
      listed = await persistence.list()
    } catch {
      listed = []
    }
  }
  /** @type {Array<{ id: string, header: Record<string, any>, sortAt: number }>} */
  const candidates = []
  const liveIdSet = new Set()
  if (Array.isArray(listed)) {
    for (const item of listed) {
      const header = item?.header ?? item
      if (header === null || typeof header !== 'object' || !isValidSessionId(header.id)) continue
      // Exclude subagents & side conversations (real DSH uses `origin` and `parentSession`).
      if (typeof header.origin === 'string' && header.origin !== '') continue
      if (typeof header.parentSession === 'string' && header.parentSession !== '') continue
      if (typeof header.parentId === 'string' && header.parentId !== '') continue
      const sortAt = Number(item?.updatedAt ?? item?.mtimeMs ?? header.updatedAt ?? header.createdAt ?? 0) || 0
      candidates.push({ id: header.id, header, sortAt })
      liveIdSet.add(header.id)
    }
  }
  candidates.sort((a, b) => b.sortAt - a.sortAt || a.id.localeCompare(b.id))

  for (const id of [...index.entries.keys()]) {
    if (!liveIdSet.has(id)) {
      index.entries.delete(id)
      index.dirty = true
    }
  }
  return candidates
}

/**
 * Collect unindexed or modified disk sessions and live in-memory overrides.
 * @param {object} ctx
 * @param {{ entries: Map<string, { sig: string, text: string }> }} index
 * @param {Array<{ id: string, header: Record<string, any>, sortAt: number }>} candidates
 */
async function collectPendingIndexJobs(ctx, index, candidates) {
  const persistence = service(ctx, 'sessionPersistence')
  const sessionsSvc = service(ctx, 'sessions')
  /** @type {Map<string, string>} */
  const liveTexts = new Map()
  /** @type {Array<{ id: string, header: Record<string, any>, filePath: string | null, sig: string | null }>} */
  const queue = []

  for (const row of candidates) {
    const live = sessionsSvc?.get?.(row.id)
    if (live !== undefined && typeof live.snapshotEvents === 'function') {
      try {
        const events = live.snapshotEvents()
        if (Array.isArray(events) && events.length > 0) {
          liveTexts.set(row.id, buildSearchableText(parseSessionEvents(events, live.header ?? row.header)))
          continue
        }
      } catch {
        // Fall through to disk index.
      }
    }
    const filePath = await resolveLogFile(ctx, row.id, row.header)
    if (filePath !== null) {
      let info
      try {
        info = await stat(filePath)
      } catch {
        continue
      }
      const sig = `${filePath}\u0000${info.size}\u0000${info.mtimeMs}`
      const cached = index.entries.get(row.id)
      if (cached !== undefined && cached.sig === sig) continue
      queue.push({ id: row.id, header: row.header, filePath, sig })
    } else if (typeof persistence?.open === 'function') {
      const sig = `open:${row.id}:${row.sortAt}`
      const cached = index.entries.get(row.id)
      if (cached !== undefined && cached.sig === sig) continue
      queue.push({ id: row.id, header: row.header, filePath: null, sig })
    }
  }
  return { liveTexts, queue }
}

/**
 * Drain one time-budgeted indexing pass, sharing any already in-flight pass
 * for the same root so concurrent searches never parse the same logs twice.
 * @param {object} ctx
 * @param {string} root
 * @param {Awaited<ReturnType<typeof openSearchIndex>>} index
 * @param {Array<{ id: string, header: Record<string, any>, sortAt: number }>} candidates
 * @param {number} budgetMs
 */
async function runSharedIndexPass(ctx, root, index, candidates, budgetMs) {
  while (index.indexing !== null) {
    await index.indexing
  }
  const run = (async () => {
    const { liveTexts, queue } = await collectPendingIndexJobs(ctx, index, candidates)
    const startedAt = Date.now()
    let builtThisPass = 0
    while (queue.length > 0) {
      const job = queue.shift()
      let text = ''
      try {
        if (job.filePath !== null) {
          text = buildSearchableText(await parseLogFile(job.filePath, job.header))
        } else {
          const parsed = await readParsedSession(ctx, job.id, job.header)
          text = parsed === null ? '' : buildSearchableText(parsed)
        }
      } catch {
        text = ''
      }
      if (job.sig !== null) {
        index.entries.set(job.id, { sig: job.sig, text })
        index.dirty = true
      }
      builtThisPass += 1
      if (Date.now() - startedAt >= budgetMs) break
      if (builtThisPass % 4 === 0) await new Promise((resolveImmediate) => setImmediate(resolveImmediate))
    }
    const pending = queue.length
    if (index.dirty && (pending === 0 || Date.now() - index.lastFlushAt >= SEARCH_FLUSH_AFTER_MS)) {
      await flushSearchIndex(root, index)
    }
    return { liveTexts, pending }
  })()
  const token = run.then(() => {}, () => {})
  index.indexing = token
  try {
    return await run
  } finally {
    if (index.indexing === token) index.indexing = null
  }
}

/** @param {string} root @returns {Promise<number>} */
async function searchIndexFileSize(root) {
  try {
    const info = await stat(join(root, SEARCH_INDEX_FILE_NAME))
    return info.size
  } catch {
    return 0
  }
}

/**
 * Inspect current persistent search index progress and disk usage without
 * triggering background parsing.
 * @param {object} ctx
 * @returns {Promise<{ indexed: number, total: number, pending: number, ready: boolean, sizeBytes: number, savedAt: number | null }>}
 */
export async function getSearchIndexStatus(ctx) {
  const root = sessionsRoot(service(ctx, 'sessionPersistence'))
  const index = await openSearchIndex(root)
  const candidates = await listIndexCandidates(ctx, index)
  const { queue } = await collectPendingIndexJobs(ctx, index, candidates)
  const total = candidates.length
  const pending = queue.length
  const indexed = Math.max(0, total - pending)
  const sizeBytes = await searchIndexFileSize(root)
  return {
    indexed,
    total,
    pending,
    ready: pending === 0,
    sizeBytes,
    savedAt: index.savedAt,
  }
}

/**
 * Rebuild (or continue rebuilding) the persistent search index in budgeted passes.
 * @param {object} ctx
 * @param {{ reset?: boolean, budgetMs?: number }} [options]
 * @returns {Promise<{ indexed: number, total: number, pending: number, ready: boolean, sizeBytes: number, savedAt: number | null }>}
 */
export async function rebuildSearchIndex(ctx, options = {}) {
  const budgetMs = typeof options?.budgetMs === 'number' && Number.isFinite(options.budgetMs) && options.budgetMs > 0
    ? options.budgetMs
    : Number.POSITIVE_INFINITY
  const root = sessionsRoot(service(ctx, 'sessionPersistence'))
  const index = await openSearchIndex(root)
  while (index.indexing !== null) await index.indexing
  if (options?.reset === true) {
    index.entries.clear()
    index.dirty = true
  }
  const candidates = await listIndexCandidates(ctx, index)
  const { pending } = await runSharedIndexPass(ctx, root, index, candidates, budgetMs)
  if (pending === 0 && index.dirty) {
    await flushSearchIndex(root, index, true)
  }
  const total = candidates.length
  const indexed = Math.max(0, total - pending)
  const sizeBytes = await searchIndexFileSize(root)
  return {
    indexed,
    total,
    pending,
    ready: pending === 0,
    sizeBytes,
    savedAt: index.savedAt,
  }
}

/**
 * Clear the in-memory and on-disk persistent search index completely.
 * @param {object} ctx
 * @returns {Promise<{ indexed: number, total: number, pending: number, ready: boolean, sizeBytes: number, savedAt: number | null }>}
 */
export async function clearSearchIndex(ctx) {
  const root = sessionsRoot(service(ctx, 'sessionPersistence'))
  const index = await openSearchIndex(root)
  while (index.indexing !== null) await index.indexing
  index.entries.clear()
  index.dirty = false
  index.savedAt = null
  try {
    await rm(join(root, SEARCH_INDEX_FILE_NAME), { force: true })
  } catch {
    // Missing cache file is fine.
  }
  const candidates = await listIndexCandidates(ctx, index)
  const total = candidates.length
  return {
    indexed: 0,
    total,
    pending: total,
    ready: total === 0,
    sizeBytes: 0,
    savedAt: null,
  }
}

/**
 * Full-text search across top-level session logs, backed by a persistent
 * mtime+size disk cache and optional time-budgeted incremental indexing.
 * @param {object} ctx
 * @param {string} query
 * @param {number} [limit]
 * @param {{ budgetMs?: number }} [options]
 * @returns {Promise<{ query: string, matches: Array<{ sessionId: string, snippet: string, matchCount: number }>, ready: boolean, indexed: number, total: number, pending: number }>}
 */
export async function searchSessionsContent(ctx, query, limit = MAX_SEARCH_RESULTS, options = {}) {
  const needle = foldForSearch(query.trim())
  if (needle === '') return { query: '', matches: [], ready: true, indexed: 0, total: 0, pending: 0 }
  const cap = Math.max(1, Math.min(MAX_SEARCH_RESULTS, Number.isFinite(limit) ? Math.floor(limit) : MAX_SEARCH_RESULTS))
  const budgetMs = typeof options?.budgetMs === 'number' && Number.isFinite(options.budgetMs) && options.budgetMs > 0
    ? options.budgetMs
    : Number.POSITIVE_INFINITY
  const persistence = service(ctx, 'sessionPersistence')
  const root = sessionsRoot(persistence)
  const index = await openSearchIndex(root)
  const candidates = await listIndexCandidates(ctx, index)
  const { liveTexts, pending } = await runSharedIndexPass(ctx, root, index, candidates, budgetMs)

  const total = candidates.length
  const indexed = Math.max(0, total - pending)

  /** @type {Array<{ sessionId: string, snippet: string, matchCount: number, sortAt: number }>} */
  const rawMatches = []
  for (const row of candidates) {
    const text = liveTexts.has(row.id) ? liveTexts.get(row.id) : index.entries.get(row.id)?.text
    if (!text) continue
    const folded = foldForSearch(text)
    const firstIndex = folded.indexOf(needle)
    if (firstIndex === -1) continue
    let count = 1
    let pos = firstIndex + needle.length
    while (count < 999) {
      const next = folded.indexOf(needle, pos)
      if (next === -1) break
      count += 1
      pos = next + needle.length
    }
    const start = Math.max(0, firstIndex - 42)
    const end = Math.min(text.length, firstIndex + needle.length + 78)
    const rawSnippet = text.slice(start, end).replace(/\s+/g, ' ').trim()
    const snippet = `${start > 0 ? '…' : ''}${rawSnippet}${end < text.length ? '…' : ''}`
    rawMatches.push({ sessionId: row.id, snippet, matchCount: count, sortAt: row.sortAt })
  }

  rawMatches.sort((a, b) => b.matchCount - a.matchCount || b.sortAt - a.sortAt || a.sessionId.localeCompare(b.sessionId))
  const matches = rawMatches.slice(0, cap).map(({ sessionId, snippet, matchCount }) => ({ sessionId, snippet, matchCount }))

  return {
    query: query.trim(),
    matches,
    ready: pending === 0,
    indexed,
    total,
    pending,
  }
}

/**
 * Format an epoch-ms timestamp cleanly as `YYYY-MM-DD HH:MM UTC`.
 * @param {number | undefined} value
 * @returns {string}
 */
function formatExportStamp(value) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return ''
  return new Date(value).toISOString().replace('T', ' ').slice(0, 16) + ' UTC'
}

/**
 * Export one session's conversation turns as rich, readable Markdown (with
 * summary counters, integrity stats, per-turn timestamps, orphan tool recovery,
 * and collapsible `<details>` tool blocks).
 * @param {object} ctx
 * @param {string} sessionId
 * @param {string} [displayTitle]
 * @returns {Promise<{ sessionId: string, filename: string, markdown: string, turnCount: number, stats: { userCount: number, assistantCount: number, toolCount: number, checkpointCount: number, truncatedToolOutputs: number, unmatchedToolResults: number, unreadableRecords: number } }>}
 */
export async function exportSessionMarkdown(ctx, sessionId, displayTitle) {
  if (!isValidSessionId(sessionId)) {
    throw new SessionPurgeError('INVALID_SESSION_ID', 'Invalid sessionId.', 400)
  }
  let header
  const persistence = service(ctx, 'sessionPersistence')
  if (typeof persistence?.stat === 'function') {
    try {
      const observed = await persistence.stat(sessionId)
      header = observed?.header ?? observed
    } catch {
      header = undefined
    }
  }
  const parsed = await readParsedSession(ctx, sessionId, header, { includeTools: true })
  if (parsed === null) {
    throw new SessionPurgeError('SESSION_NOT_FOUND', `No log file found for "${sessionId}".`, 404)
  }
  const preferredTitle = typeof displayTitle === 'string' && displayTitle.trim() !== ''
    ? displayTitle.trim()
    : ''
  const title = preferredTitle || parsed.title || await readProjCacheTitle(sessionId) || sessionId
  const dateIso = formatExportStamp(parsed.updatedAt ?? parsed.createdAt)

  const userCount = parsed.turns.filter((turn) => turn.role === 'user').length
  const assistantCount = parsed.turns.filter((turn) => turn.role === 'assistant').length
  const checkpointCount = parsed.turns.filter((turn) => turn.role === 'checkpoint').length
  const toolCount = parsed.turns.reduce((sum, turn) => sum + turn.toolDetails.length, 0)
  let truncatedToolOutputs = 0
  for (const turn of parsed.turns) {
    for (const tool of turn.toolDetails) {
      if (typeof tool.result === 'string' && Array.from(tool.result).length > MD_RESULT_LIMIT) {
        truncatedToolOutputs += 1
      }
    }
  }
  const unmatchedToolResults = parsed.stats?.unmatchedToolResults ?? 0
  const unreadableRecords = (parsed.stats?.corruptLines ?? 0) + (parsed.stats?.corruptFrames ?? 0)

  const summaryParts = [
    `${userCount} user`,
    `${assistantCount} assistant`,
    `${toolCount} tool calls`,
  ]
  if (checkpointCount > 0) summaryParts.push(`${checkpointCount} context summaries`)
  if (truncatedToolOutputs > 0) summaryParts.push(`${truncatedToolOutputs} truncated outputs`)
  if (unmatchedToolResults > 0) summaryParts.push(`${unmatchedToolResults} unmatched tool outputs`)
  if (unreadableRecords > 0) summaryParts.push(`${unreadableRecords} unreadable records`)

  const lines = [`# ${title.replace(/\r?\n/g, ' ')}`, '', `- **Session:** \`${sessionId}\``]
  if (dateIso !== '') lines.push(`- **Date:** ${dateIso}`)
  if (parsed.cwd !== '') lines.push(`- **Workspace:** \`${parsed.cwd}\``)
  lines.push(`- **Summary:** ${summaryParts.join(' · ')}`)
  lines.push('', '---', '')

  for (const turn of parsed.turns) {
    const label = turn.role === 'user' ? 'User' : turn.role === 'checkpoint' ? 'Context summary' : 'Assistant'
    const when = formatExportStamp(turn.time)
    lines.push(`## ${label}${when ? ` · ${when}` : ''}`, '')
    if (turn.role === 'checkpoint') {
      lines.push('_(Generated automatically by DSH context compaction)_', '')
    }
    if (turn.text !== '') lines.push(turn.text, '')
    for (const tool of turn.toolDetails) {
      const hint = toolCallHint(tool.args)
      const summaryLabel = tool.unmatched === true
        ? `Tool output (unmatched call) · <code>${tool.name}</code>`
        : `Tool · <code>${tool.name}</code>${hint ? ` — ${hint}` : ''}`
      lines.push(`<details><summary>${summaryLabel}</summary>`, '')
      const shownArgs = tool.args !== null && tool.args !== undefined ? tool.args : tool.rawArgs
      if (shownArgs !== null && shownArgs !== undefined && shownArgs !== '') {
        lines.push('~~~json')
        lines.push(typeof shownArgs === 'string' ? shownArgs : (JSON.stringify(shownArgs, null, 2) ?? 'null'))
        lines.push('~~~', '')
      }
      if (typeof tool.result === 'string' && tool.result !== '') {
        const cps = Array.from(tool.result)
        const cut = cps.length > MD_RESULT_LIMIT
        lines.push(tool.isError ? '**Output (error)**' : '**Output**', '')
        lines.push('~~~')
        lines.push(cut ? cps.slice(0, MD_RESULT_LIMIT).join('') : tool.result)
        lines.push('~~~')
        if (cut) lines.push(`_(Truncated: ${cps.length} chars total)_`)
        lines.push('')
      }
      lines.push('</details>', '')
    }
  }

  const rawSlug = title
    .toLowerCase()
    .replace(/\u0307/g, '')
    .replace(/[^a-z0-9\u00c0-\u024f]+/gi, '-')
    .replace(/^-+|-+$/g, '')
  const slug = Array.from(rawSlug).slice(0, 56).join('').replace(/-+$/, '') || sessionId
  return {
    sessionId,
    filename: `${slug}.md`,
    markdown: lines.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd() + '\n',
    turnCount: parsed.turns.length,
    stats: {
      userCount,
      assistantCount,
      toolCount,
      checkpointCount,
      truncatedToolOutputs,
      unmatchedToolResults,
      unreadableRecords,
    },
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
    const budgetMs = typeof value.budgetMs === 'number' && Number.isFinite(value.budgetMs) && value.budgetMs > 0
      ? Math.min(5000, Math.max(20, value.budgetMs))
      : DEFAULT_SEARCH_BUDGET_MS
    return { action, query, limit, budgetMs }
  }
  if (action === 'index-status') return { action }
  if (action === 'index-rebuild') {
    const budgetMs = typeof value.budgetMs === 'number' && Number.isFinite(value.budgetMs) && value.budgetMs > 0
      ? Math.min(5000, Math.max(20, value.budgetMs))
      : DEFAULT_SEARCH_BUDGET_MS
    return { action, reset: value.reset === true, budgetMs }
  }
  if (action === 'index-clear') return { action }
  if (action === 'export') {
    const sessionId = value.sessionId
    if (!isValidSessionId(sessionId)) {
      throw new SessionPurgeError(
        'INVALID_SESSION_ID',
        'sessionId must be 1-200 characters of letters, digits, dot, underscore or hyphen, and start with a letter or digit.',
        400,
      )
    }
    const title = typeof value.title === 'string' ? value.title.slice(0, 200) : undefined
    return { action, sessionId, title }
  }
  if (action !== 'preview' && action !== 'delete') {
    throw new SessionPurgeError(
      'INVALID_ACTION',
      'action must be "preview", "delete", "get-settings", "set-settings", "get-meta", "set-meta", "search", "index-status", "index-rebuild", "index-clear" or "export".',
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
    includeDescendants: value.includeDescendants !== false,
  }
}

/**
 * Handle one request on the owner-only channel.
 * @param {object} ctx - host context.
 * @param {Request} request - authenticated request.
 * @returns {Promise<Response>}
 */
async function handleRequest(ctx, request) {
  // Measure the body itself. `content-length` is absent on a chunked request,
  // so a header-only check is trivially bypassed; the buffered carrier has
  // already materialized the text by the time this runs.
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
        data: await searchSessionsContent(ctx, envelope.query, envelope.limit, { budgetMs: envelope.budgetMs }),
      })
    }
    if (envelope.action === 'index-status') {
      return json(200, { ok: true, data: await getSearchIndexStatus(ctx) })
    }
    if (envelope.action === 'index-rebuild') {
      return json(200, {
        ok: true,
        data: await rebuildSearchIndex(ctx, { reset: envelope.reset, budgetMs: envelope.budgetMs }),
      })
    }
    if (envelope.action === 'index-clear') {
      return json(200, { ok: true, data: await clearSearchIndex(ctx) })
    }
    if (envelope.action === 'export') {
      return json(200, { ok: true, data: await exportSessionMarkdown(ctx, envelope.sessionId, envelope.title) })
    }
    if (envelope.action === 'preview') {
      const plan = await buildPlan(ctx, envelope.sessionId)
      return json(200, {
        ok: true,
        data: {
          ...plan,
          // What the dialog renders as switches. `resident` is still returned
          // for the warning line; these two name the action each switch takes.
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
    ctx.logger?.error?.(`[session-wipe] unexpected failure: ${error instanceof Error ? error.stack : String(error)}`)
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
    `[session-wipe] ${ROUTE_PATH} route`,
  )
}
