# Better Sessions (v2.1.0 — DSH 0.4+)

Mobile-first DeepSeek Harness session manager (date grouping, pins, tags, notes,
native full-text search, batch archive/delete, and Markdown export) with fast
two-tap permanent deletion through DSH 0.4's native
`ctx.workspaceRegistry.deleteSession()` API.

## What is removed

- The session's stored conversation log and every linked `subagent` and `side`
  descendant (via DSH 0.4 native cascade + cross-process write locking).
- Workspace membership, pin state, and archive state.
- Projection cache records (`<DSH_HOME>/storages/session_projcache/sessions/<id>.json*`).
- Scheduled reminders bound to the deleted session(s).
- Session-scoped spill directories under `<tmpdir>/dsh-spill-*/`.
- Plugin metadata entries (tags and notes in `.dsh-session-meta.json`).

## What is kept

- Files created in your workspace (use Git to revert workspace changes).
- Content-addressed attachments shared across sessions.
- Independent `fork` and `rewind` sessions.

## Safety sequence

1. **Validate** request envelope and session ID(s) on the authenticated
   owner-only `POST /api/better-sessions` route.
2. **Preview** the full deletion scope (`subagent` + `side` descendants, loaded
   status, and running activity) on the first tap before arming the inline
   confirmation row. Batch delete uses `preview-batch` so linked sub-sessions
   and active descendants are reported before confirmation.
3. **Fail-closed refusals** before any mutation:
   - `ACTIVITY_CHECK_FAILED` — if checking running work throws.
   - `SUBAGENT_DELETE_FORBIDDEN` — deleting a subagent while its parent exists.
   - `SESSION_PENDING` — unmaterialized write handle (`memory:` revision).
   - `SESSION_ACTIVE` — active turn/job/subagent unless explicitly confirmed.
   - `SESSION_LOADED` — session still loaded in memory unless `force: true` is sent.
4. **Stop & release**: dispatches DSH 0.4 `workspace/session-stop` (`{ sessionIds }`)
   when confirmed, and releases live in-process holders before calling
   `workspaceRegistry.deleteSession()`.
5. **Native delete & post-delete cleanup**: invokes `deleteSession()` (never
   falling back to manual `rm` on failure), then cleans projection cache,
   schedules, spill files, plugin metadata, and emits `api-session/removed` for
   confirmed deleted IDs (covering upstream `#16727` gaps in DSH 0.4.0-rc.1).

## Native DSH 0.4 integrations

- **Search**: delegates message/full-text search to `ctx.sessionSearch`
  (`Messages only` queries `['prompt', 'response']`; `Quick` searches titles,
  tags, and notes locally even if native search is disabled).
- **Markdown export**: downloads via DSH's native `GET /api/session.markdown?sessionId=...`
  endpoint, using the native Web Share sheet on iOS standalone PWAs.
- **Session status**: subscribes to DSH 0.4's `uiSession:sessionStatus` service.
