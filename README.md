# dsh-better-sessions

Mobile-first session manager for DeepSeek Harness (`DSH 0.4+`) — daily grouping,
pins, tags, notes, native full-text search, Markdown export (including iOS PWA
share sheet), batch archive/delete, and fast two-tap inline permanent deletion.

In **v2.1.0**, the plugin was renamed from `dsh-session-wipe` to
`dsh-better-sessions` (preserving existing `.dsh-session-meta.json` tags/notes
and legacy settings seamlessly) and single-session deletion was simplified into
a unified two-tap inline confirmation inside the row action menu. Core storage
primitives delegate directly to DSH `0.4.0-rc.1` native services
(`ctx.workspaceRegistry.deleteSession()`, `ctx.sessionSearch`, and
`GET /api/session.markdown`), while preserving post-delete cleanup for upstream
`#16727` gaps.

See [`docs/DETAIL.md`](docs/DETAIL.md) for the exact scope, safety sequence,
refusal codes, and limitations.
[Türkçe](docs/DETAIL.tr.md) · [中文](docs/DETAIL.zh.md) · Part of the [`erkanguven/deepseek-harness-docker`](https://github.com/erkanguven/deepseek-harness-docker) ecosystem.

## Compatibility

| Component | Tested / Supported |
| --- | --- |
| **DeepSeek Harness** | `v0.4.0-rc.1+` (`engines.dsh: ^0.4.0-rc.1`) |
| **Node.js** | `^24.22.3 \|\| >=26.13.1` |
| **Platform** | Linux (Docker arm64), Windows, macOS |
| **Dependencies** | Zero runtime npm dependencies |

> Note: While DSH `0.4.0-rc.1` upstream issue `#16727` remains open, `dsh-better-sessions`
> still releases live in-process sessions before invoking `deleteSession()` and
> performs post-delete cleanup for `session_projcache`, schedules, spill files,
> plugin metadata, and `api-session/removed` broadcasts.

## Install

### From GitHub (CLI-managed profile)

```sh
dsh plugin --profile <profile> add github:erkanguven/dsh-better-sessions
```

Pin a commit if you want the installed code to stay fixed:

```sh
dsh plugin --profile <profile> add github:erkanguven/dsh-better-sessions#<sha>
```

### From a local clone (CLI-managed profile)

```sh
dsh plugin --profile <profile> add file:/absolute/path/to/dsh-better-sessions
```

### Electron Desktop app

In an Electron-managed profile use **Settings → Plugins → Add plugin** and
select the cloned repository folder (the CLI refuses to manage a profile owned
by the desktop app). Restart DSH once after enabling the plugin; no further
configuration is needed.

## Use

1. Open any session's `...` menu in the sidebar.
2. Tap **Delete** once — the row checks the host preview in place and arms into
   **Tap again to delete** (or **Stop & delete** with a slightly longer safety
   cooldown if the session has active work, plus a compact sub-session count if
   any linked sub-sessions will be removed with it).
3. Tap again to permanently delete, or tap `✕` / wait a few seconds to cancel.
4. For multi-session cleanup, tap **Select** in the Sessions header to batch
   archive (with Undo) or permanently delete behind a preview sheet.

### Display language

Under **Settings → Plugins → Better Sessions**, you can choose **Auto (DSH)**
(follows DSH's own UI language: English / Chinese) or **Türkçe**, and switch the
left sidebar between **Daily view** and **Native (DSH default)**.

## What it does not do

- It does not roll back files the session created in your workspace. Use Git.
- It does not touch content-addressed attachments, which other sessions may share.
- It does not clean another plugin's own bookkeeping for the session.
- It is not a privacy eraser: exports, model-provider uploads, third-party sync
  copies and telemetry are outside the local store.

## Development & Tests

```sh
npm test           # syntax check + every test file + i18n audit
npm run pack:check # what a published tarball would contain
```

No install step, no test framework, no fixtures: each test builds its own
temporary tree.

## Layout

```text
index.js           Host half: authenticated route, plan, staged delete, search, settings
client.js          Browser half: Daily Sessions panel, inline 2-tap delete, batch sheets, settings
cordis.patch.yml   Bundle patch inserting the Host row
locale/*.json      Plugin-manager title, description and detail link
docs/DETAIL.md     Detailed scope, safety sequence and limitations
docs/DETAIL.tr.md  Turkish detail document
docs/DETAIL.zh.md  Chinese detail document
test/*.test.mjs    Unit, integration and manifest tests
icon.svg           Plugin icon
```

## License

[MIT](LICENSE) © erkanguven
