import { join } from 'node:path'
import { platform } from 'node:process'
import { encodeSegment, projectKey, isInside, collectDescendants, conventionalSessionDir, sessionsRoot } from '../index.js'

const fail = []
const eq = (name, got, want) => { if (got !== want) fail.push(`${name}: got ${JSON.stringify(got)} want ${JSON.stringify(want)}`) }

eq('encode plain', encodeSegment('session-40fafea7-84f0-4d78-9c7d-3ac0ce49ff39'), 'session-40fafea7-84f0-4d78-9c7d-3ac0ce49ff39')
eq('encode dot', encodeSegment('.'), '~002E')
eq('encode dotdot', encodeSegment('..'), '~002E~002E')
eq('encode slash', encodeSegment('../../x'), '..~002F..~002Fx')
eq('encode colon', encodeSegment('C:'), 'C~003A')

eq('projectKey real', projectKey('C:\\Users\\alice\\Documents\\deepseek-harness\\default-workspace'), '--C-Users-alice-Documents-deepseek-harness-default-workspace--')
eq('projectKey posix', projectKey('/home/a/b'), '--home-a-b--')

const root = platform === 'win32' ? 'C:\\Users\\alice\\.dsh\\sessions' : '/home/alice/.dsh/sessions'
eq('inside ok', isInside(root, join(root, '--proj--', 'session-1')), true)
eq('inside self', isInside(root, root), false)
eq('inside escape', isInside(root, join(root, '..', 'evil')), false)

eq('conventional', conventionalSessionDir(root, { cwd: 'C:\\Users\\alice\\Documents\\deepseek-harness\\default-workspace' }, 'session-1'),
   join(root, '--C-Users-alice-Documents-deepseek-harness-default-workspace--', 'session-1'))
eq('conventional nocwd', conventionalSessionDir(root, {}, 'session-1'), join(root, '_no-cwd', 'session-1'))

const rows = [
  { header: { id: 'a' } },
  { header: { id: 'b', origin: 'subagent', parentSession: 'a' } },
  { header: { id: 'c', origin: 'subagent', parentSession: 'b' } },
  { header: { id: 'd', origin: 'subagent', parentSession: 'a' } },
  { header: { id: 'f', parentSession: 'a' } },
]
eq('cascade', JSON.stringify(collectDescendants(rows, 'a')), JSON.stringify(['b', 'd', 'c']))

const rooted = sessionsRoot({ root })
eq('root from service', rooted, root)

if (fail.length) { console.error('FAIL'); for (const f of fail) console.error(' - ' + f); process.exit(1) }
console.log('all host path assertions passed')


