import * as mod from '../index.js'

const fail = []
const eq = (name, got, want) => { if (JSON.stringify(got) !== JSON.stringify(want)) fail.push(`${name}: got ${JSON.stringify(got)} want ${JSON.stringify(want)}`) }
const is = (name, cond) => { if (!cond) fail.push(name) }

// The bundle contract: one route, one host export shape, the services the
// plugin cannot work without, and the pure helpers the tests exercise.
eq('route path', mod.ROUTE_PATH, '/api/session-wipe')
eq('inject', mod.inject, ['connection', 'sessions', 'sessionPersistence', 'workspaceRegistry'])
is('apply is a function', typeof mod.apply === 'function')
is('no default export', !('default' in mod))

for (const name of [
  'SessionPurgeError', 'encodeSegment', 'projectKey', 'isInside', 'dshHome',
  'sessionsRoot', 'conventionalSessionDir', 'collectDescendants',
  'purgeSession', 'releaseResident', 'cleanWorkspaceForTest',
  'readSettings', 'writeSettings',
  'getSearchIndexStatus', 'rebuildSearchIndex', 'clearSearchIndex',
]) is(`exports ${name}`, typeof mod[name] === 'function')

is('SessionPurgeError carries a code', new mod.SessionPurgeError('X', 'm').code === 'X')

if (fail.length) { console.error('FAIL'); for (const f of fail) console.error(' - ' + f); process.exit(1) }
console.log('all export assertions passed')
