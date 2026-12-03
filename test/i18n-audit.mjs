/**
 * Ad-hoc i18n audit for the browser half: every literal translate() key exists
 * in all three dictionaries, and no dictionary has keys the others lack.
 *
 * Run with `node test/i18n-audit.mjs`; it is a check, not part of the suite.
 */

import { readFileSync } from 'node:fs'

const source = readFileSync(new URL('../client.js', import.meta.url), 'utf8')

const table = source.match(/const MESSAGES = \{[\s\S]*?\r?\n    \}\r?\n/)
if (table === null) throw new Error('MESSAGES table not found')
const MESSAGES = eval(`(${table[0].trim().replace(/^const MESSAGES = /, '').replace(/;$/, '')})`)

const problems = []

// 1. Key parity.
const enKeys = Object.keys(MESSAGES.en).sort()
for (const locale of ['zh', 'tr']) {
  const keys = Object.keys(MESSAGES[locale]).sort()
  for (const key of enKeys) if (!keys.includes(key)) problems.push(`${locale}: missing key "${key}"`)
  for (const key of keys) if (!enKeys.includes(key)) problems.push(`${locale}: extra key "${key}"`)
}

// 2. Placeholders agree per key.
const placeholders = (text) => (String(text).match(/\{(\w+)\}/g) ?? []).sort().join(',')
for (const key of enKeys) {
  const expected = placeholders(MESSAGES.en[key])
  for (const locale of ['zh', 'tr']) {
    const actual = placeholders(MESSAGES[locale][key])
    if (actual !== expected) problems.push(`${locale}: placeholder mismatch on "${key}" (${expected} vs ${actual})`)
  }
}

// 3. Every literal key the code asks for exists.
const used = new Set()
for (const match of source.matchAll(/translate\(\s*[\w.]+\s*,\s*'([^']+)'/g)) used.add(match[1])
for (const match of source.matchAll(/translate\(\s*[\w.]+\s*,\s*`([^`$]+)`/g)) used.add(match[1])
for (const key of used) {
  if (MESSAGES.en[key] === undefined) problems.push(`code uses unknown key "${key}"`)
}

// 4. Dynamic keys: the `error.${code}` and `settings.error.${code}` families.
for (const match of source.matchAll(/`(error|settings\.error)\.\$\{code\}`/g)) {
  const prefix = `${match[1]}.`
  const known = Object.keys(MESSAGES.en).filter((key) => key.startsWith(prefix))
  if (known.length === 0) problems.push(`dynamic family "${match[1]}.${code}" has no keys`)
}

// 5. No zero-width or BOM characters.
for (const [locale, dict] of Object.entries(MESSAGES)) {
  for (const [key, value] of Object.entries(dict)) {
    if (/[\u200B\uFEFF]/.test(String(value))) problems.push(`${locale}: "${key}" contains a zero-width or BOM character`)
  }
}

if (problems.length > 0) {
  console.error(`i18n audit: ${problems.length} problem(s)`)
  for (const problem of problems) console.error(` - ${problem}`)
  process.exitCode = 1
} else {
  console.log(`i18n audit clean: ${enKeys.length} keys × ${Object.keys(MESSAGES).length} locales, ${used.size} literal keys referenced`)
}
