const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path');
const HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'jump-')); process.env.JUMPCODE_HOME = HOME;
process.env.JUMPCODE_CLI_OPENCODE = JSON.stringify([process.execPath, path.join(__dirname, 'fake-acp.js')]);
const { Acp } = require('../src/main/providers/acp');
test('OpenCode: levels are read per model and the chosen one is used', async () => {
  const p = new Acp({ id: 'o', provider: 'opencode', name: 'OpenCode', dir: path.join(HOME, 'oc') }, {});
  const { models } = await p.probe(); assert.deepEqual(models.map(m => [m.id, m.efforts, m.isDefault]), [['plain', [], true], ['smart', ['low', 'high', 'max'], false]]);
  const said = []; const r = await p.run({ session: { id: 'x' }, thread: {}, cwd: HOME, input: 'Hi', model: 'smart', effort: 'max', mode: 'ask', system: '', skillRoots: [] }, { thread() {}, delta() {}, upsert: e => said.push(e.text) });
  assert.ok(r.ok, JSON.stringify(r)); assert.deepEqual(said, ['smart max']); p.dispose();
});
test.after(() => fs.promises.rm(HOME, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
