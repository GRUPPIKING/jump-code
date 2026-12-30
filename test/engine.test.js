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
test('duo mode: plan, build, check, repair, check, with own models and read-only roles', async () => {
  const P = mk('Planner', { email: 'p@x', used: 1, duo: ['The plan. ' + 'x'.repeat(3000) + ' END', 'Bug in line 3.\n\nDUO: FIX', '**DUO: OK**'] }), D = mk('Builder', { email: 'd@x', used: 1, duo: ['build 1', 'build 2'] });
  await until(() => eng.usage[P.id] && eng.usage[D.id], 'limits');
  const team = { on: true, plan: { acc: P.id, model: 'big', effort: 'max' }, check: { acc: P.id, model: 'small', effort: 'low' } }, said = a => fs.readFileSync(path.join(a._dir, 'prompts.txt'), 'utf8').split('\n=====\n').slice(0, -1), args = a => fs.readFileSync(path.join(a._dir, 'args.txt'), 'utf8').trim().split('\n');
  const s = await eng.create({ acc: D.id, model: 'mid', duo: team }); ui.length = 0; await eng.send(s.id, { text: 'Build a game' }); await idle(s);
  assert.deepEqual(eng.list(s).filter(e => e.type === 'duo').map(e => [e.at, e.name, e.model, e.verdict]), [['plan', 'Planner', 'big', undefined], ['build', 'Builder', 'mid', undefined], ['check', 'Planner', 'small', 'fix'], ['build', 'Builder', 'mid', undefined], ['check', 'Planner', 'small', 'ok']]);
  assert.ok(!texts(s).some(x => x.includes('DUO:')), 'the signal is hidden'); assert.ok(!eng.list(s).some(e => e.type === 'switch')); assert.equal(ui.filter(([k]) => k === 'finished').length, 1); assert.equal(s.step, null); assert.equal(s.acc, D.id);
  const p = said(P), d = said(D); assert.match(p[0], /^Build a game\n\n\[Duo mode\].*PLANNER/); assert.ok(d[0].includes(' END') && /BUILDER/.test(d[0]), 'the whole plan arrives'); assert.ok(p[1].includes('game.js') && /CHECKER/.test(p[1])); assert.ok(d[1].includes('Bug in line 3.'));
  assert.ok(args(P).every(x => x.includes('--disallowedTools Edit,Write'))); assert.match(args(P)[0], /--model big --effort max/); assert.match(args(P)[1], /--model small --effort low/); assert.ok(!args(D).some(x => x.includes('disallowedTools')));
  // only a question: the planner answers and nobody else starts
  set(P._dir, { email: 'p@x', used: 1, duo: ['It is 4.\nDUO: DONE'] }); await eng.send(s.id, { text: '2+2?' }); await idle(s); assert.equal(texts(s).filter(x => x === 'text:It is 4.').length, 1); assert.equal(said(D).length, 2);
  // stopped while checking: continues with the check, not from the start
  set(P._dir, { email: 'p@x', used: 1, duo: ['hang'] }); set(D._dir, { email: 'd@x', used: 1, duo: ['build 3'] }); eng.update(s.id, { duo: { ...team, plan: null } }); await eng.send(s.id, { text: 'More' }); await until(() => s.step?.at === 'check' && eng.runs.get(s.id)?.live.size, 'check'); eng.interrupt(s.id); await idle(s);
  const n = eng.list(s).length; set(P._dir, { email: 'p@x', used: 1, duo: ['Fine. DUO: OK'] }); eng.resume(s.id); await idle(s); assert.ok(!eng.list(s).slice(n).some(e => ['duo', 'switch'].includes(e.type)) && texts(s).includes('text:Fine.')); assert.equal(eng.list(s).findLast(e => e.type === 'duo').verdict, 'ok');
  // the checker is empty: another account checks, the builder stays
  set(P._dir, { email: 'p@x', used: 100, duo: ['limit'] }); set(A._dir, { email: 'a@x', used: 0, duo: ['Good. DUO: OK'] }); set(D._dir, { email: 'd@x', used: 1, duo: ['build 4'] }); await eng.refresh(A); await eng.send(s.id, { text: 'Again' }); await idle(s);
  assert.ok(texts(s).includes('text:Good.'), texts(s).slice(-9).join('\n')); assert.equal(s.acc, D.id); assert.match(args(A)[0], /disallowedTools/);
  // without switching: an empty planner waits for its own account, once, and then the step gets its card
  const auto = eng.config.autoSwitch; eng.config.autoSwitch = false; set(P._dir, { email: 'p@x', used: 100 }); set(D._dir, { email: 'd@x', used: 1, duo: ['build 5'] }); delete eng.usage[P.id].limited; await eng.refresh(P); await eng.refresh(D);
  const w = await eng.create({ acc: D.id, duo: { ...team, check: null } }); ui.length = 0; await eng.send(w.id, { text: 'Wait' }); await until(() => w.state === 'waiting' && !eng.runs.has(w.id), 'waiting');
  for (let i = 0; i < 3; i++) { eng.tick(); await sleep(60); } assert.equal(w.state, 'waiting'); assert.equal(ui.filter(([k, d]) => k === 'finished' && d.sid === w.id).length, 1);
  set(P._dir, { email: 'p@x', used: 1, duo: ['Plan at last'] }); await eng.refresh(P); delete eng.usage[P.id].limited; if (!eng.runs.has(w.id)) eng.tick(); await until(() => w.state === 'idle' && !eng.runs.has(w.id), 'after the wait');
  assert.deepEqual(eng.list(w).filter(e => e.type === 'duo').map(e => e.at), ['plan', 'build'], texts(w).join('\n')); eng.config.autoSwitch = auto;
  // a removed account leaves the team: only the builder works
  set(D._dir, { email: 'd@x', used: 1 }); const g = await eng.create({ acc: D.id, duo: { on: true, plan: { acc: 'gone' }, check: { acc: 'gone' } } }); await eng.send(g.id, { text: 'Hi' }); await idle(g); assert.ok(!eng.list(g).some(e => e.type === 'duo') && texts(g).includes('text:Done by d@x'), texts(g).join('\n'));
  // steps on one thread: a step without its own choice asks for the default, not for the choice of the step before
  const X = { id: 'x', provider: 'codex', models: [{ id: 'std', isDefault: true, efforts: ['low', 'medium'], effort: 'medium' }, { id: 'big', efforts: ['high'] }] }, j = eng.job({ ...g, step: { at: 'build', round: 0 }, models: {}, efforts: {} }, X, ''); assert.deepEqual([j.model, j.effort], ['std', 'medium']);
  eng.updateAccount(P.id, { enabled: false }); eng.updateAccount(D.id, { enabled: false });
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
