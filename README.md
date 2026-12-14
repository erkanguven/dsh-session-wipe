# dsh-session-wipe

Permanently delete a DeepSeek Harness session — the log directory, projection
cache, workspace accounting, pin/archive state, scheduled reminders, spill files
and subagent descendants — directly from the sidebar, behind a preview and an
explicit confirmation.

DeepSeek Harness ships archive, but not delete. A session you archived still
occupies disk, still appears in search, still holds its pin slot and its
scheduled reminders, and its subagent logs stay behind. This plugin adds the
missing operation, and refuses to run halfway: either the whole tree goes, or
nothing is touched.

See [`docs/DETAIL.md`](docs/DETAIL.md) for the exact scope, the staged safety
sequence, the refusal codes, and the limitations.
[Türkçe](docs/DETAIL.tr.md) · [中文](docs/DETAIL.zh.md) · Part of the [`erkanguven/deepseek-harness-docker`](https://github.com/erkanguven/deepseek-harness-docker) ecosystem.

## Compatibility

| Component | Tested / Supported |
| --- | --- |
| **DeepSeek Harness** | Tested on `v0.2.2-rc.5` & `v0.3.0-rc.2` (`engines.dsh >=0.2.1-rc.3 <0.4.0-0`) |
| **Node.js** | `>=22` (tested on `v24.24.0`) |
| **Platform** | Linux (Docker arm64), Windows, macOS |
| **Dependencies** | Zero runtime npm dependencies |

> Note: Releasing a session that is still loaded in memory relies on the Host's
> internal session-store detach capability. If a future DSH release changes that
> internal API, the delete safely refuses with `SESSION_RELEASE_FAILED` without
> modifying anything, and restarting DSH still allows deleting the session.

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
