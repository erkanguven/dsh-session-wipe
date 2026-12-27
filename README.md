# dsh-session-wipe

DSH 0.4 session manager and permanent session deletion plugin — daily grouping,
pins, tags, notes, native full-text search, Markdown export (including iOS PWA
share sheet), batch selection, and permanent deletion behind a preview and
explicit confirmation.

In **v2.0.0**, core storage primitives delegate directly to DSH `0.4.0-rc.1`
native services (`ctx.workspaceRegistry.deleteSession()`, `ctx.sessionSearch`,
and `GET /api/session.markdown`), cutting ~1,500 lines of custom filesystem,
Zstandard, and indexing code from the host while preserving `.dsh-session-meta.json`
tags, notes, native pins, and post-delete cleanup for upstream `#16727` gaps.

> For DeepSeek Harness `0.2.x` / `0.3.x`, pin tag `v1.1.0-dsh0.3`.

See [`docs/DETAIL.md`](docs/DETAIL.md) for the exact scope, safety sequence,
refusal codes, and limitations.
[Türkçe](docs/DETAIL.tr.md) · [中文](docs/DETAIL.zh.md) · Part of the [`erkanguven/deepseek-harness-docker`](https://github.com/erkanguven/deepseek-harness-docker) ecosystem.

## Compatibility

| Component | Tested / Supported |
| --- | --- |
| **DeepSeek Harness** | `v0.4.0-rc.1+` (`engines.dsh: ^0.4.0-rc.1`) — for `0.3.x` use tag `v1.1.0-dsh0.3` |
| **Node.js** | `^24.22.3 \|\| >=26.13.1` |
| **Platform** | Linux (Docker arm64), Windows, macOS |
| **Dependencies** | Zero runtime npm dependencies |

> Note: While DSH `0.4.0-rc.1` upstream issue `#16727` remains open, `dsh-session-wipe`
> still releases live in-process sessions before invoking `deleteSession()` and
> performs post-delete cleanup for `session_projcache`, schedules, spill files,
> plugin metadata, and `api-session/removed` broadcasts.

## Install

### From GitHub (CLI-managed profile)

```sh
dsh plugin --profile <profile> add github:erkanguven/dsh-session-wipe
```

Pin a commit if you want the installed code to stay fixed:

```sh
dsh plugin --profile <profile> add github:erkanguven/dsh-session-wipe#<sha>
```

### From a local clone (CLI-managed profile)

```sh
dsh plugin --profile <profile> add file:/absolute/path/to/dsh-session-wipe
```

### Electron Desktop app

In an Electron-managed profile use **Settings → Plugins → Add plugin** and
select the cloned repository folder (the CLI refuses to manage a profile owned
by the desktop app). Restart DSH once after enabling the plugin; no further
configuration is needed.

## Use

1. Hover any session row in the sidebar and open `...`.
2. Choose **Delete permanently…**.
3. Review the preview — log path, size on disk, sub-sessions deleted with it,
   running work, and whether DSH still holds the session in memory.
4. Tick *I understand this cannot be undone*, then **Delete permanently**.

Two extra switches appear only when the host needs them:

- **Release it from memory first** — for a session this DSH process still holds.
  Without it the delete is refused with `SESSION_LOADED`. Pre-armed when the
  preview reports the session as loaded.
- **Stop its running work** — for a session with an in-flight turn, subagent, job
  or reminder. Without it the delete is refused with `SESSION_ACTIVE`.

### Display language

Under **Settings → Plugins → Session wipe**, you can choose **Auto (DSH)**
(follows DSH's own UI language: English / Chinese) or **Türkçe** to switch the
plugin summary, delete menu, confirmation dialog, and notifications to Turkish.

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
index.js           Host half: authenticated route, plan, staged delete, settings
client.js          Browser half: sidebar menu item, confirm dialog, config panel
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
