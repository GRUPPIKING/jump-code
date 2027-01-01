// The phone's side (mobile/app/link.js) and the PC's side together, over a network that loses things.
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path'), { EventEmitter } = require('events');
process.env.JUMPCODE_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'jump-link-'));
const { Phone } = require('../src/main/phone'), wait = ms => new Promise(r => setTimeout(r, ms)), until = async f => { for (let i = 0; i < 100 && !f(); i++) await wait(50); assert.ok(f()); };
globalThis.window = globalThis;

const engine = Object.assign(new EventEmitter(), { crypt: { seal: x => x, open: x => x }, config: { trusted: [] }, projects: [], tasks: [], sessions: new Map() }), sent = [];
const api = { state: () => ({ config: engine.config, accounts: [], sessions: [], projects: [], tasks: [] }), send: (id, m) => { sent.push(m.text); return 'ok'; }, open: id => ({ session: { id } }) };
const phone = new Phone({ engine, api, notify: () => {}, port: 0, host: '127.0.0.1' }), got = [], links = () => got.filter(x => x[0] === 'link').map(x => x[1].online), real = globalThis.fetch;
let l; test.after(() => { l?.stop(); phone.stop(); globalThis.fetch = real; });

test('pairing, an address that does not answer, a lost and a doubled question', async () => {
  const { Link, parse } = await import('../mobile/app/link.js'); await phone.start();
  l = await Link.pair(parse(phone.pair().replace(/h=[^&]*/, 'h=127.0.0.2,127.0.0.1')), 'Pixel', { on: (...x) => got.push(x) }); assert.equal(phone.info().phones[0].name, 'Pixel');
  l.pc.hosts = ['127.0.0.1']; l.host = '127.0.0.1'; l.listen(); await until(() => got.some(x => x[0] === 'sessions'));
  let lose = 1; globalThis.fetch = async (...a) => { const r = await real(...a); if (lose-- > 0) throw new TypeError('lost'); return r; };
  assert.equal(await l.call('send', 'a', { text: 'one' }), 'ok'); assert.deepEqual(sent, ['one'], 'asked twice, done once');
  let twice = 1; globalThis.fetch = async (...a) => { if (twice-- > 0) await real(...a); return real(...a); };
  assert.equal(await l.call('send', 'a', { text: 'two' }), 'ok'); assert.deepEqual(sent, ['one', 'two']); globalThis.fetch = real;
});
test('what happened while the connection was off arrives later, and old news does not cover a fresh chat', async () => {
  phone.stop(); await until(() => links().at(-1) === false); got.length = 0; engine.emit('ui', 'session', { id: 'a', state: 'idle' });
  await phone.start(); l.wake(); await until(() => links().at(-1) === true && got.some(x => x[0] === 'sessions'));
  engine.emit('ui', 'session', { id: 'a', state: 'idle' }); l.queue.push([phone.n, 'session', { id: 'a', state: 'idle' }]); got.length = 0; await l.open('a'); await wait(20); assert.ok(!got.some(x => x[0] === 'session'));
  phone.remove(phone.info().phones[0].id); await until(() => got.some(x => x[0] === 'link' && x[1].code === 'unknown'));
});
