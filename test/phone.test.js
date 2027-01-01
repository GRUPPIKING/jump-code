const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path'), zlib = require('zlib'), { EventEmitter } = require('events');
process.env.JUMPCODE_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'jump-phone-'));
const { Phone, seal, unseal, ALLOWED } = require('../src/main/phone');

const calls = [], engine = Object.assign(new EventEmitter(), { crypt: { seal: x => x, open: x => x }, config: { trusted: ['C:\\ok'], hidden: ['a'] }, projects: [{ id: 'p', folder: 'C:\\old' }], tasks: [], sessions: new Map([['a', { id: 'a', cwd: 'C:\\chat', files: ['D:\\made.png'] }]]) });
const api = new Proxy({ state: () => ({ config: engine.config, sessions: [] }), paste: (b, mime) => ({ size: b.length, mime }) }, { get: (o, k) => o[k] || ((...a) => { calls.push([k, ...a]); return k; }) });
const phone = new Phone({ engine, api, notify: () => {}, port: 0, host: '127.0.0.1' });
const post = async (did, body) => { const r = await fetch(`http://127.0.0.1:${phone.port}/${did}`, { method: 'POST', body }); return { status: r.status, text: await r.text() }; };
async function ask(d, m) {
  const box = seal(Buffer.from(d.key, 'base64url'), 'jc1>' + d.id, JSON.stringify(m)), r = await post(d.id, box.toString('base64')); if (r.status !== 200) return r;
  return JSON.parse(zlib.gunzipSync(unseal(Buffer.from(d.key, 'base64url'), 'jc1<' + box.subarray(0, 12).toString('base64'), Buffer.from(r.text, 'base64'))));
}
const scan = text => { const u = new URL(text); return { id: u.searchParams.get('i'), key: u.searchParams.get('k') }; };
let dev, s, q = 0; const call = (m, ...a) => ask(dev, { m, a, s, q: ++q });
test.before(() => phone.start()); test.after(() => phone.stop());

test('pairing: the code works once, the phone gets its own key', async () => {
  assert.throws(() => new Phone({ engine, api, notify: () => {} }).pair());
  const code = scan(phone.pair()); assert.equal((await ask({ ...code, key: 'A'.repeat(43) }, { m: 'hello' })).status, 403);
  dev = (await ask(code, { m: 'hello', a: [{ name: 'Pixel' }] })).value.device;
  assert.deepEqual((await ask(code, { m: 'hello' })).value.device, dev, 'a lost answer can be repeated');
  assert.match((await ask(code, { m: 'state', s: 'x', q: 1 })).code, /session/, 'the code itself opens nothing'); assert.equal(phone.info().phones.length, 0, 'only listed once it really has its key');
  s = (await ask(dev, { m: 'hello' })).value.session; assert.ok(s);
  assert.equal((await ask(code, { m: 'hello' })).status, 403, 'used up'); assert.equal(phone.info().phones.length, 1); assert.ok(!JSON.stringify(phone.info()).includes(dev.key));
  const old = scan(phone.pair()); phone.pending.until = 0; assert.equal((await ask(old, { m: 'hello' })).status, 403, 'expired');
});
test('strangers, changed messages, repeats and forbidden functions are refused', async () => {
  assert.equal((await post('nobody', 'x')).status, 403); assert.equal((await post(dev.id, 'x')).status, 403); assert.equal((await fetch(`http://127.0.0.1:${phone.port}/${dev.id}`)).status, 403);
  const box = seal(Buffer.from(dev.key, 'base64url'), 'jc1>' + dev.id, JSON.stringify({ m: 'stopAll', a: [], s, q: ++q })); const bad = Buffer.from(box); bad[20] ^= 1;
  assert.equal((await post(dev.id, bad.toString('base64'))).status, 403); calls.length = 0;
  await post(dev.id, box.toString('base64')); await post(dev.id, box.toString('base64')); assert.equal(calls.length, 1, 'a recorded request runs once');
  for (const m of ['config', 'login', 'termOpen', 'updateAccount', 'pluginConfirm', 'phonePair', 'constructor', 'attach', 'skillSave']) { assert.ok(!ALLOWED.has(m)); assert.equal((await call(m)).error, 'Not allowed'); }
  assert.equal(calls.length, 1);
});
test('only trusted folders, and pictures arrive as bytes', async () => {
  assert.ok((await call('create', { cwd: 'C:\\secret' })).error); assert.equal((await call('create', { cwd: 'C:\\ok' })).value, 'create'); assert.equal((await call('create', {})).value, 'create');
  assert.ok((await call('saveTask', { folder: 'C:\\secret' })).error); assert.ok((await call('saveProject', { id: 'p', folder: 'C:\\secret' })).error); assert.equal((await call('saveProject', { id: 'p', folder: 'C:\\old' })).value, 'saveProject');
  assert.deepEqual((await call('paste', Buffer.from('abc').toString('base64'), 'image/png')).value, { size: 3, mime: 'image/png' }); assert.deepEqual((await call('state')).value.config.hidden, []);
});
test('no detour around the folders: __proto__, pictures and attachments from elsewhere', async () => {
  // Written by hand, because JSON.stringify drops the key.
  const box = seal(Buffer.from(dev.key, 'base64url'), 'jc1>' + dev.id, `{"m":"saveProject","s":"${s}","q":${++q},"a":[{"id":"p","folder":"C:\\\\old","__proto__":{"folder":"C:\\\\secret"}}]}`); calls.length = 0; await post(dev.id, box.toString('base64'));
  assert.equal(calls.length, 1); assert.deepEqual(Object.keys(calls[0][1]), ['id', 'folder']);
  for (const f of ['C:\\secret\\a.png', 'C:\\ok\\..\\secret\\a.png', 'C:\\okay\\a.png', '\\\\10.0.0.9\\x\\a.png']) { assert.equal((await call('thumb', f)).error, 'Not allowed'); assert.equal((await call('send', 'a', { text: '', attachments: [{ path: f }] })).error, 'Not allowed'); }
  for (const f of ['c:\\OK\\a.png', 'C:\\chat\\a.png', 'D:\\made.png', path.join(process.env.JUMPCODE_HOME, 'workspaces', 'attachments', 'a.png')]) assert.equal((await call('thumb', f)).value, 'thumb', f);
  assert.equal((await call('send', 'a', { text: 'x' })).value, 'send');
});
test('a recorded hello cannot push the phone out', async () => {
  const box = seal(Buffer.from(dev.key, 'base64url'), 'jc1>' + dev.id, JSON.stringify({ m: 'hello' })).toString('base64');
  for (let i = 0; i < 12; i++) await post(dev.id, box); assert.ok(!(await call('state')).code);
});
test('the same question runs once, an impossible weekday does not hang', async () => {
  calls.length = 0; await ask(dev, { m: 'send', a: ['a', {}], s, i: 'x1', q: ++q }); await ask(dev, { m: 'send', a: ['a', {}], s, i: 'x1', q: ++q }); assert.equal(calls.length, 1);
  await ask(dev, { m: 'send', a: ['a', {}], s, i: 'x2', q: ++q }); assert.equal(calls.length, 2);
  const { Engine } = require('../src/main/engine'); for (const x of [{ day: 7 }, {}, { day: 1, time: 'a:b' }]) Engine.nextRun({ every: 'weekly', ...x }); assert.equal(new Date(Engine.nextRun({ every: 'weekly', day: 3, time: '09:00' })).getDay(), 3);
});
test('silent connections of one address have a limit', async () => {
  const net = require('net'), socks = Array.from({ length: 60 }, () => net.connect(phone.port, '127.0.0.1').on('error', () => {})); await new Promise(r => setTimeout(r, 300));
  assert.ok(socks.filter(x => x.destroyed || x.readyState === 'closed').length >= 15); socks.forEach(x => x.destroy());
});
test('events: waits, delivers in order and reports a gap', async () => {
  const { n } = await call('state'), wait = call('events', n); await new Promise(r => setTimeout(r, 60));
  engine.emit('ui', 'login', { url: 'secret' }); engine.emit('ui', 'delta', { text: 'a' }); engine.emit('ui', 'delta', { text: 'b' });
  const r = (await wait).value; assert.deepEqual(r, { next: n + 2, list: [['delta', { text: 'a' }], ['delta', { text: 'b' }]] });
  assert.equal((await call('events', r.next + 5)).value.gap, true); phone.last = 0; engine.emit('ui', 'toast', {}); assert.equal((await call('events', r.next)).value.gap, true);
});
test('a removed phone is locked out at once', async () => { phone.remove(dev.id); assert.equal((await call('state')).status, 403); assert.equal(phone.sessions.size, 0); });
