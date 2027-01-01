import { readSettings, writeSettings } from '../index.js'
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const fail = []
const eq = (name, got, want) => {
  if (JSON.stringify(got) !== JSON.stringify(want)) fail.push(`${name}: got ${JSON.stringify(got)} want ${JSON.stringify(want)}`)
}

const base = await mkdtemp(join(tmpdir(), 'dsh-purge-settings-'))
const prevHome = process.env.DSH_HOME
process.env.DSH_HOME = base

try {
  // 1. Default when no file exists.
  eq('default auto + daily', await readSettings(), { language: 'auto', sidebarMode: 'daily' })

  // 1b. Legacy storages/session_wipe/settings.json is read when new file is absent.
  const legacyDir = join(base, 'storages', 'session_wipe')
  await mkdir(legacyDir, { recursive: true })
  await writeFile(join(legacyDir, 'settings.json'), JSON.stringify({ language: 'tr', sidebarMode: 'native' }), 'utf8')
  eq('legacy settings fallback', await readSettings(), { language: 'tr', sidebarMode: 'native' })

  // 2. Persist Turkish and read it back (writes to new storages/better_sessions/settings.json).
  eq('write tr', await writeSettings({ language: 'tr', sidebarMode: 'daily' }), { language: 'tr', sidebarMode: 'daily' })
  eq('read tr', await readSettings(), { language: 'tr', sidebarMode: 'daily' })

  // 2b. Partial update to sidebarMode preserves language and persists both.
  eq('write native sidebar', await writeSettings({ sidebarMode: 'native' }), { language: 'tr', sidebarMode: 'native' })
  eq('read tr + native', await readSettings(), { language: 'tr', sidebarMode: 'native' })
  eq('switch back to daily', await writeSettings({ sidebarMode: 'daily' }), { language: 'tr', sidebarMode: 'daily' })

  // 3. Reject unsupported language and sidebarMode values.
  for (const bad of ['de', 'en', 'zh']) {
    let code
    try {
      await writeSettings({ language: bad })
    } catch (error) {
      code = error.code
    }
    eq(`reject invalid language (${bad})`, code, 'INVALID_LANGUAGE')
  }
  {
    let code
    try {
      await writeSettings({ sidebarMode: 'floating' })
    } catch (error) {
      code = error.code
    }
    eq('reject invalid sidebarMode', code, 'INVALID_SIDEBAR_MODE')
  }
  eq('previous value preserved', await readSettings(), { language: 'tr', sidebarMode: 'daily' })

  // 4. Corrupt JSON in new path falls back to defaults without throwing.
  const dir = join(base, 'storages', 'better_sessions')
  await mkdir(dir, { recursive: true })
  await writeFile(join(dir, 'settings.json'), '{not-json', 'utf8')
  eq('corrupt fallback', await readSettings(), { language: 'auto', sidebarMode: 'daily' })
} finally {
  if (prevHome === undefined) delete process.env.DSH_HOME
  else process.env.DSH_HOME = prevHome
  await rm(base, { recursive: true, force: true })
}

if (fail.length) { console.error('FAIL'); for (const f of fail) console.error(' - ' + f); process.exit(1) }
console.log('settings assertions passed')
