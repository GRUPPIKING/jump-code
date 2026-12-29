const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path');
const HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'jump-'));
process.env.JUMPCODE_HOME = HOME; process.env.JUMPCODE_CLI_CLAUDE = JSON.stringify([process.execPath, path.join(__dirname, 'fake-claude.js')]);
const { Engine } = require('../src/main/engine');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (f, what) => { for (let i = 0; i < 150; i++) { const v = f(); if (v) return v; await sleep(40); } throw new Error('timed out: ' + what); };
const eng = new Engine({ seal: x => x, open: x => x }), ui = [];
eng.on('ui', (t, d) => ui.push([t, d]));
const mk = (name, fake) => { const dir = path.join(HOME, 'accounts', name); fs.mkdirSync(dir, { recursive: true }); set(dir, fake); const a = eng.addAccount({ provider: 'claude', name, dir }); return Object.assign(a, { _dir: dir }); };
const set = (dir, fake) => fs.writeFileSync(path.join(dir, 'fake.json'), JSON.stringify(fake));
const idle = s => until(() => !eng.runs.has(s.id) && s.state !== 'running', 'end of ' + s.title);
const texts = s => eng.list(s).map(e => `${e.type}:${e.text || e.title || e.reason || ''}`);
let A, B;

test('limit in the middle of work: the next account takes over with the protocol', async () => {
  A = mk('Claude A', { email: 'a@x', used: 40, limitAfter: 'middle' }); B = mk('Claude B', { email: 'b@x', used: 5 });
  await until(() => eng.usage[A.id] && eng.usage[B.id], 'limits');
  const s = await eng.create({}); await eng.send(s.id, { text: 'Build something' }); await idle(s);
  const t = texts(s);
  assert.ok(t.includes('text:Done by b@x'), t.join('\n')); assert.ok(t.includes('text:Now I am testi'), 'unfinished text is kept'); assert.ok(t.includes('stop:limit'));
  assert.equal(eng.list(s).find(e => e.id === 't2').status, 'stopped'); assert.equal(eng.list(s).filter(e => e.type === 'switch')[0].reason, 'limit');
  const got = fs.readFileSync(path.join(B._dir, 'prompts.txt'), 'utf8');
  for (const x of ['Build something', 'I create the file.', 'one.txt', 'Work stopped here', 'Interrupted in the middle of: npm test', 'Now I am testi']) assert.ok(got.includes(x), x);
  assert.equal(s.acc, B.id); assert.ok(eng.usage[A.id].limited.until > Date.now()); assert.ok(ui.some(([k]) => k === 'switched'));
  await sleep(600); assert.match(fs.readFileSync(eng.protocolFile(s), 'utf8'), /Switched: Claude A → Claude B/);
  // second message: B already knows everything and gets no handover
  await eng.send(s.id, { text: 'go on' }); await idle(s);
  assert.equal(fs.readFileSync(path.join(B._dir, 'prompts.txt'), 'utf8').split('=====')[1].trim(), 'go on');
});
test('manual switch: the other account only gets what it does not know yet', async () => {
  set(A._dir, { email: 'a@x', used: 1 }); await eng.refresh(A); eng.updateAccount(A.id, { free: true });
  const s = await eng.create({ acc: B.id }); await eng.send(s.id, { text: 'Hello B' }); await idle(s);
  eng.update(s.id, { acc: A.id }); await eng.send(s.id, { text: 'Hello A' }); await idle(s);
  const last = fs.readFileSync(path.join(A._dir, 'prompts.txt'), 'utf8').split('=====').at(-2);
  assert.ok(last.includes('Hello B') && last.trim().endsWith('Hello A') && last.includes('<handover>'));
  assert.equal(eng.list(s).find(e => e.type === 'switch').reason, 'manual');
});
test('all accounts empty: waits and continues by itself after the reset', async () => {
  const past = Math.floor(Date.now() / 1000) + 4;
  set(A._dir, { email: 'a@x', used: 100, reset: past }); set(B._dir, { email: 'b@x', used: 100, reset: past + 3600 }); await Promise.all([eng.refresh(A), eng.refresh(B)]);
  const s = await eng.create({ acc: A.id }); await eng.send(s.id, { text: 'Continue at night' }); await until(() => s.state === 'waiting', 'waiting');
  assert.ok(Math.abs(s.waitUntil - past * 1000) < 1500); eng.tick(); assert.equal(s.state, 'waiting');
  await sleep(4300); set(A._dir, { email: 'a@x', used: 0 }); ui.length = 0; await eng.refresh(A);
  assert.deepEqual(ui.filter(([k]) => k === 'reset').map(([, d]) => [d.account.name, d.kind]), [['Claude A', '5h']]);
  eng.tick(); await until(() => texts(s).includes('text:Done by a@x'), 'continued'); await idle(s);
});
test('permission, stop and queue', async () => {
  const s = await eng.create({ acc: A.id }); await eng.send(s.id, { text: 'need permission' });
  await until(() => s.state === 'asking', 'question'); const [aid] = eng.runs.get(s.id).asks.keys();
  await eng.send(s.id, { text: 'then this' }); assert.equal(eng.runs.get(s.id).queue.length, 1);
  eng.answer(s.id, aid, { allow: true }); await until(() => texts(s).filter(x => x.startsWith('text:Done')).length === 1, 'queue'); await idle(s);
  assert.ok(texts(s).includes('text:allowed'));
  const z = await eng.create({ acc: A.id }); await eng.send(z.id, { text: 'slowly' }); await until(() => eng.runs.get(z.id)?.live.size, 'running');
  eng.interrupt(z.id); await idle(z); assert.ok(texts(z).includes('stop:user') && texts(z).includes('text:working'));
});
test('ultracode: only with a fitting model, and results from the background are not lost', async () => {
  const s = await eng.create({ acc: A.id, ultra: true }); await eng.send(s.id, { text: 'workflow please' }); await idle(s);
  const t = texts(s); assert.ok(t.some(x => x.startsWith('text:Started.') && x.includes('"ultracode":true')), t.join('\n')); assert.ok(t.includes('text:Both agents are done.'), t.join('\n')); assert.equal(t.filter(x => x.startsWith('turn')).length, 1);
  const e = await eng.create({ acc: A.id }); await eng.send(e.id, { text: 'workflow early' }); await idle(e); assert.ok(texts(e).includes('text:Both agents are done.'), 'finished while the answer was still being written');
  eng.update(s.id, { ultra: false }); await eng.send(s.id, { text: 'workflow again' }); await idle(s); assert.ok(!texts(s).filter(x => x.startsWith('text:Started.')).at(-1).includes('ultracode'));
  const chat = await eng.create({ kind: 'chat', acc: A.id, ultra: true }); assert.equal(eng.ultraFor(chat, A), false);
  const z = await eng.create({ acc: A.id }); await eng.send(z.id, { text: 'workflow forever' }); await until(() => texts(z).some(x => x.startsWith('text:Started.')), 'start'); await sleep(150); assert.ok(eng.runs.has(z.id), 'still running'); eng.interrupt(z.id); await idle(z); assert.ok(texts(z).includes('stop:user'));
});
test('a deleted chat does not come back through the import', async () => {
  const s = await eng.create({}); await eng.send(s.id, { text: 'Hello' }); await idle(s); const ids = Object.values(s.threads).map(x => x.id); assert.ok(ids.length);
  eng.remove(s.id); assert.ok(ids.every(id => eng.config.hidden.includes(id)), 'the transcripts of the deleted chat stay hidden');
});
test('restart: the transcript stays and nothing counts as running', async () => {
  const n = eng.sessions.size, first = [...eng.sessions.values()][0]; eng.stop();
  const e2 = new Engine({ seal: x => x, open: x => x }); assert.equal(e2.sessions.size, n); assert.deepEqual(e2.list(first).length, eng.list(first).length);
  assert.ok(![...e2.sessions.values()].some(s => s.state === 'running')); e2.stop();
});
test.after(async () => { eng.stop(); await fs.promises.rm(HOME, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); setTimeout(() => process.exit(), 100).unref(); });
