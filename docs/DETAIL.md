# Session wipe

Adds the deletion DeepSeek Harness does not ship. Every sidebar session `...`
menu gains **Delete permanently…**; choosing it opens a frame-wide dialog that
first asks the Host what the delete would touch, shows that, and only then lets
you confirm.

## After installing

Restart DSH once after enabling this plugin so the Host route loads. No extra
configuration, API key, or external tool is required.

## What it removes

For the chosen session, and for the subagent sessions it spawned:

| Data | Where |
| --- | --- |
| Conversation log directory, every format generation | `<persistence root>/<project key>/<encoded id>/` |
| Projection-cache document and its `.bak.*` siblings | `<DSH_HOME>/storages/session_projcache/sessions/` |
| Workspace membership, pin mark, archive mark | the durable Workspace registry |
| Scheduled reminders bound to the session | the Schedule catalog |
| Session-scoped spill directory (oversized tool output) | every spill root the backend may have used |
| Search index rows | one corpus reconciliation on the composed search backend |

Subagent descendants cascade. A fork is **not** a descendant — its header points
at the source session but it is an independent top-level session, so it is kept.

## What it deliberately keeps

- Files the session created in your workspace. Deleting a conversation is not a
  file rollback; use Git for that.
- Attachments under `<DSH_HOME>/attachments`. They are content-addressed and may
  be referenced by other sessions.

## How the delete stays safe

1. **Identity** — the session id must match `^[A-Za-z0-9][A-Za-z0-9._-]{0,199}$`
   before any path is built, and every path segment is encoded with the same
   `encodeSegment` / `projectKey` rules the JSONL persistence backend uses.
2. **Path fence** — a directory is removable only when it is exactly
   `<root>/<project>/<encoded id>`, is not a symlink or junction, and still
   resolves inside the real root after `realpath`.
3. **Refusals before writes** — a session DSH still holds in memory is refused
   unless you tick *Release it from memory first*; running work is refused unless
   you tick *Stop its running work*. Nothing is written before those answers.
4. **Quarantine** — each directory is renamed to a hidden sibling first. That
   makes the session disappear atomically and proves the filesystem is writable
   before any metadata changes; a failed rename restores what it already moved.
5. **Metadata, then purge** — accounting, cache, reminders and spill files are
   cleared while the log is still recoverable under its quarantine name, then the
   quarantined directories are removed. A purge that fails reports the leftover
   path instead of claiming success.

## Transport

One route, `POST /api/session-wipe`, registered on the Connection service's
owner-only Fetch channel. It inherits the signed browser cookie, the Host/Origin
fence and the launch-token admission of the normal `/api` transport; there is no
separate port, no custom header, and no unauthenticated path. The request body is
capped at 64 KiB.

## Refusal codes

The route answers with `{ ok: false, error: { code, message, details? } }`. The
dialog translates the known codes; anything else is shown verbatim.

| Code | Status | Meaning |
| --- | --- | --- |
| `INVALID_JSON` / `INVALID_REQUEST` / `INVALID_ACTION` | 400 | The envelope is malformed. |
| `INVALID_SESSION_ID` | 400 | The id is not one addressable path segment. |
| `CONFIRMATION_REQUIRED` | 400 | `delete` without `confirm: true`. |
| `INVALID_LANGUAGE` | 400 | A language other than `auto` / `tr`. |
| `BODY_TOO_LARGE` | 413 | The body exceeds 64 KiB. |
| `SESSION_NOT_FOUND` | 404 | No record, no log, no leftover accounting. |
| `SESSION_PENDING` | 409 | The session still has an unmaterialized write handle. |
| `SESSION_ACTIVE` | 409 | Work is running; retry with `stopActivity`. |
| `SESSION_STILL_ACTIVE` | 409 | Work did not stop in time. |
| `SESSION_LOADED` | 409 | DSH still holds the session; retry with `force`. |
| `SESSION_RELEASE_FAILED` | 409 | The store exposed no way to drop the entry. |
| `DELETE_IN_PROGRESS` | 409 | The same id is already being deleted. |
| `ARTIFACT_BUSY` | 409 | A directory could not be quarantined; nothing changed. |
| `ARTIFACT_SYMLINK` | 409 | The directory is a link; refused rather than followed. |
| `ARTIFACT_OUTSIDE_ROOT` / `ARTIFACT_UNSAFE_PATH` | 409 | The fence refused the path. |
| `ARTIFACT_NOT_RESOLVED` | 409 | A record exists but its log directory does not. |
| `SESSION_LIST_FAILED` / `SESSION_ROOT_UNREADABLE` | 500 | Storage could not be read; nothing changed. |

## Limitations

- **No undo.** The dialog says so and the confirm button stays disabled until the
  acknowledgement box is ticked.
- **Not a privacy eraser.** Copies already exported, uploaded to a model
  provider, mirrored by a third-party sync, or captured by telemetry are outside
  the Host's local store.
- **Third-party ledgers are untouched.** Another plugin's own bookkeeping for the
  session is not cleaned.
- **Releasing a loaded session leaves its Agent object in the process** until the
  next DSH restart. Its turn is cancelled and its session-store entry is dropped,
  so it stays quiet; this is the cost of deleting a session the process still
  holds. The release rides the Session store's own entry detach, which is not a
  documented public API — if a future DSH release renames it, the delete refuses
  with `SESSION_RELEASE_FAILED` and the restart path still works.
- **Cascade depth is bounded at 8 levels.**
