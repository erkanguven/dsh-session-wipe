/**
 * Manifest and packaging checks.
 *
 * Everything here is a fact an open-source consumer relies on before the plugin
 * ever runs: the declared entry points exist, the `files` list ships every
 * runtime artifact, the locale resources parse and describe this plugin, and the
 * icon is a real SVG. A missing `files` entry is invisible in a linked checkout
 * and only breaks a packed or published install, so it is asserted here.
 */

import { readFile, stat } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { dirname, join, resolve } from 'node:path'

const fail = []
const is = (name, cond) => { if (!cond) fail.push(name) }
const eq = (name, got, want) => { if (JSON.stringify(got) !== JSON.stringify(want)) fail.push(`${name}: got ${JSON.stringify(got)} want ${JSON.stringify(want)}`) }

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const read = (path) => readFile(join(root, path), 'utf8')
const exists = async (path) => {
  try {
    await stat(join(root, path))
    return true
  } catch {
    return false
  }
}

const pkg = JSON.parse(await read('package.json'))

/* Identity ---------------------------------------------------------- */

eq('name', pkg.name, 'dsh-better-sessions')
is('version is semver', /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(pkg.version))
eq('license', pkg.license, 'MIT')
eq('type', pkg.type, 'module')
is('not private', pkg.private !== true)
is('has repository', typeof pkg.repository?.url === 'string')
is('has bugs url', typeof pkg.bugs?.url === 'string')
is('has homepage', typeof pkg.homepage === 'string')
is('node engine', typeof pkg.engines?.node === 'string')
is('dsh engine', typeof pkg.engines?.dsh === 'string')
is('has keywords', Array.isArray(pkg.keywords) && pkg.keywords.length > 0)

/* Bundle contract --------------------------------------------------- */

eq('bundle patch declared', pkg.dsh?.bundle?.patch, './cordis.patch.yml')
eq('client platform', pkg.dsh?.client?.platform, 'web')
is('client is immediate', pkg.dsh.client.immediately === true)
is('client injects the sidebar owner', pkg.dsh.client.inject.includes('@deepseek-ai/dsh-client-ui-workspace'))
is('client injects the session controller', pkg.dsh.client.inject.includes('@deepseek-ai/dsh-api-session-controller'))
is('client injects the locale service', pkg.dsh.client.inject.includes('@deepseek-ai/dsh-client-locale'))

const patch = await read(pkg.dsh.bundle.patch.replace(/^\.\//, ''))
is('patch inserts the package row', patch.includes('name: dsh-better-sessions'))
is('patch row id is better-sessions', /id: better-sessions/.test(patch))

/* Entry points ------------------------------------------------------ */

eq('main', pkg.main, 'index.js')
eq('root export', pkg.exports['.'], './index.js')
eq('client export', pkg.exports['./client'], './client.js')
eq('locale export', pkg.exports['./locale/*.json'], './locale/*.json')
eq('icon export', pkg.exports['./icon'], './icon.svg')
eq('top-level icon', pkg.icon, './icon.svg')

for (const entry of Object.values(pkg.exports)) {
  if (entry.includes('*')) continue
  is(`export target exists: ${entry}`, await exists(entry.replace(/^\.\//, '')))
}

/* Packed file list -------------------------------------------------- */

const required = [
  'index.js', 'client.js', 'cordis.patch.yml', 'icon.svg',
  'locale/en.json', 'locale/tr.json', 'locale/zh.json',
  'docs/DETAIL.md', 'docs/DETAIL.tr.md', 'docs/DETAIL.zh.md',
  'LICENSE', 'README.md',
]

/** Whether a `files` entry ships one specific package-relative path. */
const ships = (path) => pkg.files.some((entry) => {
  if (entry === path) return true
  if (!entry.includes('*')) return path.startsWith(`${entry}/`)
  const pattern = new RegExp(`^${entry.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[^/]*')}$`)
  return pattern.test(path)
})

for (const path of required) is(`ships ${path}`, ships(path))
for (const path of required) is(`file exists: ${path}`, await exists(path))

/* Locale resources -------------------------------------------------- */

const locales = ['en', 'tr', 'zh']
const details = []
for (const locale of locales) {
  let parsed
  try {
    parsed = JSON.parse(await read(`locale/${locale}.json`))
  } catch (error) {
    fail.push(`locale/${locale}.json does not parse: ${error.message}`)
    continue
  }
  is(`${locale}: meta.title`, typeof parsed.meta?.title === 'string' && parsed.meta.title.trim() !== '')
  is(`${locale}: meta.description`, typeof parsed.meta?.description === 'string' && parsed.meta.description.trim() !== '')
  // Every locale declares a document, so no language silently falls back to
  // English prose a reader cannot use.
  is(`${locale}: meta.detail is a markdown path`, /^docs\/.+\.md$/.test(parsed.meta?.detail ?? ''))
  is(`${locale}: detail document exists`, await exists(parsed.meta.detail))
  details.push(parsed.meta.detail)
}

eq('each locale has its own document', new Set(details).size, locales.length)

// DSH reads the plugin's title and description from `locale/en.json` (`metaOf`)
// and falls back to `package.json`. Both must therefore describe this plugin.
const en = JSON.parse(await read('locale/en.json'))
is('en title names the plugin', en.meta.title.toLowerCase().includes('better sessions'))
is('en description is specific', en.meta.description.toLowerCase().includes('session'))
is('manifest description is specific', pkg.description.toLowerCase().includes('session'))

/* Detail documents -------------------------------------------------- */

for (const path of details) {
  const document = await read(path)
  is(`${path}: documents the removal scope`, /remove/i.test(document) || /删除/.test(document) || /siler/i.test(document))
  is(`${path}: documents the safety sequence`, /deleteSession/i.test(document))
  is(`${path}: documents the refusal codes`, /SESSION_LOADED/.test(document))
}

/* Icon -------------------------------------------------------------- */

const icon = await read('icon.svg')
is('icon is svg', icon.trimStart().startsWith('<svg'))
is('icon has a viewBox', /viewBox="[^"]+"/.test(icon))
is('icon has no script', !/<script/i.test(icon))
// The XML namespace declaration is required; what must not appear is a fetched
// resource, which would leave the icon blank offline.
is('icon fetches nothing', !/(?:href|src)\s*=\s*"(?!#)/i.test(icon) && !/url\(\s*['"]?(?:https?:)?\/\//i.test(icon))

/* Docs -------------------------------------------------------------- */

const readme = await read('README.md')
is('README links the detail document', readme.includes('docs/DETAIL.md'))
is('README documents the install command', /dsh plugin .* add /.test(readme))
is('README names the license', /MIT/.test(readme))

const detail = await read('docs/DETAIL.md')
is('detail document is not empty', detail.trim().length > 400)
is('detail document lists the refusal codes', /SESSION_LOADED/.test(detail))

if (fail.length) { console.error('FAIL'); for (const f of fail) console.error(' - ' + f); process.exit(1) }
console.log('all metadata assertions passed')
