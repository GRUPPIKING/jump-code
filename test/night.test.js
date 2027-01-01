const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path'), { execFileSync } = require('child_process');
const HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'jump-n-'));
process.env.JUMPCODE_HOME = HOME; process.env.JUMPCODE_CLI_CLAUDE = JSON.stringify([process.execPath, path.join(__dirname, 'fake-claude.js')]);
const { Engine } = require('../src/main/engine'), { wrapped } = require('../src/main/wrapped');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (f, what) => { for (let i = 0; i < 300; i++) { const v = f(); if (v) return v; await sleep(40); } throw new Error('timed out: ' + what); };
const eng = new Engine({ seal: x => x, open: x => x }), ui = []; eng.on('ui', (t, d) => ui.push([t, structuredClone(d)]));
const mk = (name, fake) => { const dir = path.join(HOME, 'accounts', name); fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, 'fake.json'), JSON.stringify(fake)); return Object.assign(eng.addAccount({ provider: 'claude', name, dir }), { _dir: dir }); };
const idle = s => until(() => !eng.runs.has(s.id) && s.state !== 'running', 'end of ' + s.title);
const say = (s, o) => eng.send(s.id, { text: 'FILES ' + JSON.stringify(o) }).then(() => idle(s));
const user = (s, n) => eng.list(s).filter(e => e.type === 'user').at(n), texts = s => eng.list(s).map(e => `${e.type}:${e.text || e.reason || ''}`), said = a => fs.readFileSync(path.join(a._dir, 'prompts.txt'), 'utf8').split('\n=====\n');
const folder = (name, files) => { const d = path.join(HOME, 'work', name); for (const [f, v] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(d, f)), { recursive: true }); fs.writeFileSync(path.join(d, f), v); } const at = f => path.join(d, f); return { d, get: f => fs.existsSync(at(f)) ? fs.readFileSync(at(f), 'utf8') : null, put: (f, v) => { fs.mkdirSync(path.dirname(at(f)), { recursive: true }); fs.writeFileSync(at(f), v); }, rm: f => fs.rmSync(at(f)) }; };
const A = mk('One', { email: 'a@x', used: 1 }), B = mk('Two', { email: 'b@x', used: 1 });

test('rewind: files go back, own changes stay, and it can be taken back', async () => {
  const w = folder('one', { 'a.txt': 'a1\r\n', 'ü ö.txt': 'x', 'gone.txt': 'g1', 'mine.txt': 'm1', 'both.txt': 'b1', 'Name.txt': 'n', '.gitattributes': '* text=auto eol=lf\n', '.gitignore': 'secret.env\n', 'secret.env': 'KEY', 'node_modules/x.js': '1' });
  const s = await eng.create({ cwd: w.d, acc: A.id });
  await say(s, { edit: { 'a.txt': 'a2', 'new/file.txt': 'n', 'both.txt': 'b2', 'ü ö.txt': 'y' }, shell: { 'gone.txt': null, 'cmd.txt': 'c', '.gitignore': '' } });
  w.put('mine.txt', 'm2'); w.put('both.txt', 'b2 and me'); w.put('own.txt', 'own');
  await say(s, { edit: { 'a.txt': 'a3' } });
  const plan = Object.fromEntries((await eng.rewindPlan(s.id, user(s, 0).id)).map(f => [f.path, f.state + ' ' + f.action]));
  assert.deepEqual(plan, { 'a.txt': 'ai change', 'new/file.txt': 'ai delete', 'ü ö.txt': 'ai change', 'both.txt': 'mine change', 'mine.txt': 'mine change', 'own.txt': 'mine delete', 'gone.txt': 'unsure restore', 'cmd.txt': 'unsure delete', '.gitignore': 'unsure change', 'secret.env': 'mine delete' });
  await eng.rewind(s.id, user(s, 0).id, Object.keys(plan));
  assert.equal(w.get('a.txt'), 'a1\r\n', 'line endings stay'); assert.equal(w.get('new/file.txt'), null); assert.equal(w.get('ü ö.txt'), 'x'); assert.equal(w.get('gone.txt'), 'g1'); assert.equal(w.get('cmd.txt'), null);
  assert.deepEqual([w.get('mine.txt'), w.get('both.txt'), w.get('own.txt'), w.get('secret.env'), w.get('node_modules/x.js')], ['m2', 'b2 and me', 'own', 'KEY', '1'], 'nothing of the user is lost');
  assert.ok(!fs.existsSync(path.join(w.d, '.git')));
  // the AI gets to know it, once
  await eng.send(s.id, { text: 'go on' }); await idle(s); assert.match(said(A).at(-2), /^\[Jump Code\].*a\.txt/); await eng.send(s.id, { text: 'more' }); await idle(s); assert.equal(said(A).at(-2), 'more');
  // taken back, except for what changed since
  const r = eng.list(s).find(e => e.type === 'rewind'); w.put('cmd.txt', 'mine now'); await eng.rewindUndo(s.id, r.id);
  assert.deepEqual([w.get('a.txt'), w.get('new/file.txt'), w.get('gone.txt'), w.get('cmd.txt')], ['a3', 'n', null, 'mine now']); await assert.rejects(eng.rewindUndo(s.id, r.id));
  // rewinding twice in a row: the first rewind does not count as a change of the user
  await eng.rewind(s.id, user(s, 1).id, ['a.txt']); assert.equal(w.get('a.txt'), 'a2'); await eng.rewind(s.id, user(s, 0).id, ['a.txt']); assert.equal(w.get('a.txt'), 'a1\r\n');
});
test('rewind: upper and lower case, a stop in the middle, and a project with its own Git', async () => {
  const w = folder('two', { 'Name.txt': 'old', 'k.txt': '1' }), g = (...a) => execFileSync('git', a, { cwd: w.d, encoding: 'utf8' }); g('init', '-q'); g('add', 'k.txt'); const before = g('status', '--porcelain');
  const s = await eng.create({ cwd: w.d, acc: A.id }); await say(s, { edit: { 'name.txt': 'new' } }); assert.equal(g('status', '--porcelain').toLowerCase(), before.toLowerCase(), 'the index of the project is untouched');
  await eng.rewind(s.id, user(s, 0).id, (await eng.rewindPlan(s.id, user(s, 0).id)).map(f => f.path)); assert.equal(w.get('Name.txt'), 'old');
  await eng.send(s.id, { text: 'FILES {"edit":{"k.txt":"2"},"hang":true}' }); await until(() => w.get('k.txt') === '2' && eng.runs.get(s.id)?.live.size, 'edit');
  await assert.rejects(eng.rewindPlan(s.id, user(s, 1).id), /finished/); eng.interrupt(s.id); await idle(s); await eng.rewind(s.id, user(s, 1).id, ['k.txt']); assert.equal(w.get('k.txt'), '1');
  // turned off, or a plain chat: no copies are made
  eng.config.rewind = false; await say(s, { edit: { 'k.txt': '5' } }); assert.equal(user(s, -1).snaps, undefined); eng.config.rewind = true;
});
test('rewind: when the app was closed in the middle, nothing is selected by itself', async () => {
  const w = folder('three', { 'a.txt': '1' }), s = await eng.create({ cwd: w.d, acc: A.id }); await say(s, { edit: { 'a.txt': '2' } });
  const e = user(s, 0); eng.upsert(s, { id: e.id, type: 'user', snaps: [{ ...e.snaps[0], a: null }] }); w.put('a.txt', 'me');
  assert.deepEqual(await eng.rewindPlan(s.id, e.id), [{ path: 'a.txt', action: 'change', state: 'unsure' }]);
});
test('send now: the AI pauses, reads the message and the rest of the queue follows', async () => {
  const s = await eng.create({ acc: A.id, title: 'T' }); await eng.send(s.id, { text: 'work slowly' }); await until(() => eng.runs.get(s.id)?.live.size, 'start');
  await eng.send(s.id, { text: 'later' }); await eng.send(s.id, { text: 'important', now: true }); await until(() => texts(s).includes('user:later') && !eng.runs.has(s.id), 'all three');
  assert.deepEqual(eng.list(s).filter(e => e.type === 'user').map(e => e.text), ['work slowly', 'important', 'later']); assert.ok(texts(s).includes('stop:now') && !texts(s).includes('stop:user'));
  // from the queue, and even before the AI has begun
  await eng.send(s.id, { text: 'FILES {"hang":true}' }); await eng.send(s.id, { text: 'one' }); await eng.send(s.id, { text: 'two' }); eng.sendNow(s.id, eng.runs.get(s.id).queue[1].qid); await until(() => eng.list(s).filter(e => e.type === 'user').length === 6 && !eng.runs.has(s.id), 'queue');
  assert.deepEqual(eng.list(s).filter(e => e.type === 'user').slice(3).map(e => e.text), ['FILES {"hang":true}', 'two', 'one']);
});
test('battle: both work in copies, the winner reaches the folder, own changes stay', async () => {
  const w = folder('fight', { 'x.txt': '1', 'y.txt': '1' }), task = 'FILES {"edit":{"x.txt":"2","new.txt":"n","y.txt":"ai"}}';
  const { id } = await eng.battle.start({ text: task, cwd: w.d, sides: [{ acc: A.id }, { acc: B.id }] }), [a, b] = eng.battle.pair(id);
  await assert.rejects(async () => eng.battle.pick(a.id), /finished/); await idle(a); await idle(b); assert.equal(w.get('x.txt'), '1', 'the folder is untouched'); assert.notEqual(a.cwd, b.cwd); assert.equal(a.changed, 3);
  w.put('y.txt', 'me'); await eng.battle.pick(b.id);
  assert.deepEqual([w.get('x.txt'), w.get('new.txt'), w.get('y.txt')], ['2', 'n', 'me']); const r = eng.list(b).findLast(e => e.type === 'rewind'); assert.deepEqual(r.kept, ['y.txt']);
  assert.ok(a.archived && !b.archived && b.cwd === w.d && b.battle.won); await say(b, { edit: { 'x.txt': '3' } }); assert.equal(w.get('x.txt'), '3', 'goes on in the real folder');
  await eng.rewind(b.id, user(b, 1).id, ['x.txt']); assert.equal(w.get('x.txt'), '2'); await eng.rewindUndo(b.id, r.id); assert.deepEqual([w.get('x.txt'), w.get('new.txt'), w.get('y.txt')], ['1', null, 'me']);
  const two = await eng.battle.start({ text: 'Hello', sides: [{ acc: A.id }, { acc: B.id }] }), p = eng.battle.pair(two.id); await idle(p[0]); await idle(p[1]); eng.remove(p[0].id); assert.equal(eng.battle.pair(two.id).length, 0, 'an open battle goes as a whole');
});
test('night shift: one after the other, refuses questions, goes on after an error, reports', async () => {
  const n = eng.night; n.save({ text: 'FILES {"edit":{"n.txt":"1"}}' }); n.save({ text: 'needs permission' }); n.save({ text: 'third' }); n.save({ text: '  ' }); assert.equal(n.d.tasks.length, 3);
  ui.length = 0; n.start(); await until(() => !n.d.on, 'morning'); const t = n.d.tasks;
  assert.deepEqual(t.map(x => x.state), ['done', 'done', 'done']); assert.equal(t[0].report.files, 1); assert.deepEqual(t[2].report.who, ['One']); assert.equal(t[1].report.text, 'denied'); assert.ok(t[0].ended <= t[1].begun && t[1].ended <= t[2].begun);
  assert.deepEqual(ui.find(([k]) => k === 'nightDone')[1], { done: 3, all: 3 }); assert.ok(!ui.some(([k]) => k === 'ask'));
  // the user stops it: the task in progress is marked, the rest waits
  n.clear(); n.save({ text: 'work slowly' }); n.save({ text: 'rest' }); n.start(); await until(() => eng.runs.get(n.current()?.sid)?.live.size, 'start'); n.stop(); await until(() => n.d.tasks[0].state === 'stopped', 'stop'); await sleep(400); assert.equal(n.d.tasks[1].state, 'todo'); assert.equal(n.d.on, false);
});
test('night shift and send now: what happens in between', async () => {
  const n = eng.night; n.clear(); for (const x of [...n.d.tasks]) n.remove(x.id); const hang = 'FILES {"hang":true}', on = () => until(() => eng.runs.get(n.current()?.sid)?.live.size, 'start');
  n.save({ text: hang }); n.save({ text: 'next' }); n.start(); await on(); eng.remove(n.current().sid); await until(() => !n.d.on, 'goes on without the deleted chat'); assert.deepEqual(n.d.tasks.map(x => x.state), ['stopped', 'done']);
  n.clear(); n.save({ text: hang }); n.save({ text: 'next' }); n.start(); await on(); n.stop(); n.start(); await until(() => !n.d.on, 'started again at once'); assert.equal(n.d.tasks[1].state, 'done');
  // "Don't wait" ends the night, it must not hang
  const s0 = await eng.create({ acc: A.id }); n.clear(); n.save({ text: 'x' }); Object.assign(n.d, { on: true, started: Date.now() }); Object.assign(n.d.tasks[0], { state: 'running', sid: s0.id, begun: Date.now() }); s0.night = n.d.tasks[0].id; s0.state = 'waiting'; eng.interrupt(s0.id); assert.deepEqual([n.d.on, n.d.tasks[0].state], [false, 'stopped']);
  // a stop right after "send now" wins, and the urgent message comes before older ones that were held back
  const s = await eng.create({ acc: A.id, title: 'T' }); await eng.send(s.id, { text: hang }); await until(() => eng.runs.get(s.id)?.live.size, 'start'); await eng.send(s.id, { text: 'urgent', now: true }); eng.stopAll(); await idle(s); await sleep(200); assert.ok(!eng.list(s).some(e => e.text === 'urgent'));
  await eng.send(s.id, { text: hang }); await until(() => eng.runs.get(s.id)?.live.size, 'start'); s.heldQueue = [{ text: 'held' }]; await eng.send(s.id, { text: 'urgent', now: true }); await until(() => eng.list(s).some(e => e.text === 'held') && !eng.runs.has(s.id), 'all'); assert.deepEqual(eng.list(s).filter(e => e.type === 'user').slice(-2).map(e => e.text), ['urgent', 'held']);
  // in a battle a signed-out side says so, and no other AI steps in
  const b = await eng.battle.start({ text: 'Hi', sides: [{ acc: A.id }, { acc: B.id }] }), [x] = eng.battle.pair(b.id); await idle(x); assert.deepEqual(eng.pool({ ...x, acc: 'gone', battle: { ...x.battle, provider: 'codex' } }), []);
});
test('what is written after a stop is sent, what waited before it is not', async () => {
  const w = folder('stop', { 'a.txt': '1' }), s = await eng.create({ cwd: w.d, acc: A.id }), busy = () => until(() => eng.runs.get(s.id)?.live.size, 'start'); await eng.send(s.id, { text: 'FILES {"hang":true}' }); await busy(); await eng.send(s.id, { text: 'before' }); eng.interrupt(s.id);
  await until(() => texts(s).includes('stop:user'), 'stop'); await eng.send(s.id, { text: 'after' }); await until(() => texts(s).includes('user:after') && !eng.runs.has(s.id), 'after'); assert.ok(!texts(s).includes('user:before')); assert.equal(s.state, 'idle');
});
test('stop everything also stops the night and a battle that is being prepared', async () => {
  const n = eng.night, empty = () => { n.stop(); n.clear(); for (const x of [...n.d.tasks]) n.remove(x.id); }; empty(); n.save({ text: 'first' }); n.save({ text: 'second' }); n.start(); await until(() => n.d.tasks[0].state === 'done', 'first'); eng.stopAll(); await sleep(500); assert.deepEqual([n.d.on, n.d.tasks[1].state], [false, 'todo']); empty();
  const w = folder('halt', { 'a.txt': '1' }), count = eng.sessions.size, b = eng.battle.start({ text: 'x', cwd: w.d, sides: [{ acc: A.id }, { acc: B.id }] }); eng.stopAll(); await assert.rejects(b, /Stopped/); assert.equal(eng.sessions.size, count);
  // a deleted chat that waits does not end the night
  n.save({ text: 'one' }); n.save({ text: 'two' }); const s = await eng.create({ acc: A.id }); Object.assign(n.d, { on: true, started: Date.now() }); Object.assign(n.d.tasks[0], { state: 'running', sid: s.id, begun: Date.now() }); s.night = n.d.tasks[0].id; s.state = 'waiting'; eng.remove(s.id); await until(() => !n.d.on, 'rest'); assert.deepEqual(n.d.tasks.map(x => x.state), ['stopped', 'done']);
  // a plan is accepted without giving up the chosen permissions
  n.d.on = true; n.d.mode = 'full'; n.d.tasks = [{ id: 'p', state: 'running', sid: 'p' }]; assert.equal(n.answer({ id: 'p' }, { kind: 'plan' }).mode, 'full'); Object.assign(n.d, { on: false, mode: 'edits', tasks: [] });
});
test('two rewinds in a row: the AI hears about both', async () => {
  const w = folder('tell', { 'a.txt': '1', 'b.txt': '1' }), s = await eng.create({ cwd: w.d, acc: A.id }); await say(s, { edit: { 'a.txt': '2' } }); await say(s, { edit: { 'b.txt': '2' } }); await eng.rewind(s.id, user(s, 1).id, ['b.txt']); await eng.rewind(s.id, user(s, 0).id, ['a.txt']); assert.deepEqual(s.rewound, ['b.txt', 'a.txt']);
  const gone = await eng.create({ cwd: folder('del', { x: '1' }).d, acc: A.id }); await eng.send(gone.id, { text: 'FILES {"hang":true}' }); await until(() => eng.runs.get(gone.id)?.live.size, 'start'); eng.remove(gone.id); assert.equal(eng.busyIn(w.d), false);
});
test('wrapped: counts days, streaks and the favorite AI of one year', () => {
  const at = (d, h) => new Date(2026, 11, d, h).getTime(), r = wrapped([{ provider: 'claude', days: { '2026-12-30': 5, '2026-12-31': 9, '2027-01-01': 50 } }, { provider: 'codex', days: { '2026-12-28': 1, '2026-12-29': 3 } }], [{ id: 1 }], () => [{ type: 'user', ts: at(30, 22) }, { type: 'user', ts: at(31, 22) }, { type: 'user', ts: new Date(2027, 0, 1).getTime() }, { type: 'switch', ts: at(30, 1) }], '2026');
  assert.deepEqual([r.tokens, r.best, r.streak, r.active, r.messages, r.sessions, r.hour, r.switches, r.ai[0], r.years], [18, { day: '2026-12-31', tokens: 9 }, 4, 4, 2, 1, 22, 1, { provider: 'claude', tokens: 14 }, ['2027', '2026']]);
  assert.equal(wrapped([], [], () => [], null).best, null);
});
test.after(async () => { eng.stop(); await fs.promises.rm(HOME, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }).catch(() => {}); setTimeout(() => process.exit(), 100).unref(); });
