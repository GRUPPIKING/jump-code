const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path');
const SRC = path.join(__dirname, '..', 'src');
const files = fs.readdirSync(SRC, { recursive: true }).filter(f => f.endsWith('.js') && !/vendor|locales|i18n/.test(f)).map(f => fs.readFileSync(path.join(SRC, f), 'utf8')).join('\n');
for (const f of fs.readdirSync(path.join(SRC, 'locales'))) test(`${f}: every t() text has a translation`, () => {
  const dict = JSON.parse(fs.readFileSync(path.join(SRC, 'locales', f), 'utf8'));
  const used = [...files.matchAll(/\bt\('((?:[^'\\]|\\.)*)'\)/g)].map(m => m[1].replace(/\\'/g, "'"));
  assert.ok(used.length > 150);
  const same = new Set(['Terminal', 'Minimal', 'Auto', 'Max', 'Ultra', 'skill', 'skills', 'Browser', 'Plan', 'Worktree']);
  assert.deepEqual([...new Set(used)].filter(k => !(k in dict) && !same.has(k)), []);
  for (const [k, v] of Object.entries(dict)) assert.deepEqual((v.match(/\{\d+\}/g) || []).sort(), (k.match(/\{\d+\}/g) || []).sort(), k);
});
