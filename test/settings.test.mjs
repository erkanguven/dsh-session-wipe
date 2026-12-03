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
  eq('default auto', await readSettings(), { language: 'auto' })

  // 2. Persist Turkish and read it back.
  eq('write tr', await writeSettings({ language: 'tr' }), { language: 'tr' })
  eq('read tr', await readSettings(), { language: 'tr' })

  // 3. Reject unsupported language codes (including en/zh, which follow 'auto').
  for (const bad of ['de', 'en', 'zh']) {
    let code
    try {
      await writeSettings({ language: bad })
    } catch (error) {
      code = error.code
    }
    eq(`reject invalid language (${bad})`, code, 'INVALID_LANGUAGE')
  }
  eq('previous value preserved', await readSettings(), { language: 'tr' })

  // 4. Corrupt JSON falls back to auto without throwing.
  const dir = join(base, 'storages', 'session_wipe')
  await mkdir(dir, { recursive: true })
  await writeFile(join(dir, 'settings.json'), '{not-json', 'utf8')
  eq('corrupt fallback', await readSettings(), { language: 'auto' })
} finally {
  if (prevHome === undefined) delete process.env.DSH_HOME
  else process.env.DSH_HOME = prevHome
  await rm(base, { recursive: true, force: true })
}

if (fail.length) { console.error('FAIL'); for (const f of fail) console.error(' - ' + f); process.exit(1) }
console.log('settings assertions passed')
