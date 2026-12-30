const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path');
const HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'jump-h-')); process.env.JUMPCODE_HOME = path.join(HOME, 'jump'); process.env.JUMPCODE_CLAUDE_HOME = path.join(HOME, 'claude');
const history = require('../src/main/history'), { Tokens, count, day } = require('../src/main/tokens'), skills = require('../src/main/skills');
const dir = path.join(HOME, 'claude', 'projects', 'p'), file = path.join(dir, 'abc.jsonl'); fs.mkdirSync(dir, { recursive: true });
const T = '2026-12-24T10:00:00.000Z', J = o => JSON.stringify({ timestamp: T, cwd: 'C:\\work', ...o }) + '\n';
const say = (id, uuid, blocks, usage) => J({ uuid, type: 'assistant', message: { id, model: 'm', content: blocks, usage } }), U = (i, o, r = 0, w = 0) => ({ input_tokens: i, output_tokens: o, cache_read_input_tokens: r, cache_creation_input_tokens: w });
fs.writeFileSync(file, J({ uuid: 'u1', type: 'user', message: { role: 'user', content: 'Build a game<system-reminder>secret</system-reminder>' } }) + '{"type":"api-request-blob","x":"' + 'y'.repeat(5000) + '"}\n'
  + say('m1', 'a1', [{ type: 'text', text: 'On it.' }], U(5, 1, 100)) + say('m1', 'a2', [{ type: 'tool_use', id: 't1', name: 'Write', input: { file_path: 'game.js', content: 'x' } }], U(5, 40, 100))
  + J({ uuid: 'u2', type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't1', content: 'ok' }] } }) + J({ uuid: 'q1', type: 'attachment', attachment: { type: 'queued_command', prompt: 'and sound please', commandMode: 'prompt' } })
  + J({ uuid: 'x', type: 'user', isMeta: true, message: { content: 'hidden' } }) + J({ uuid: 'n', type: 'user', message: { content: '<task-notification>hidden</task-notification>' } }));

test('a Claude transcript becomes a chat', async () => {
  const chats = await history.claudeChats(new Set()); assert.deepEqual(chats.map(c => [c.id, c.title, c.cwd]), [['abc', 'Build a game', 'C:\\work']]);
  const ev = await history.claudeEvents(file); assert.deepEqual(ev.map(e => [e.type, e.text || e.title, e.status]), [['user', 'Build a game', undefined], ['text', 'On it.', undefined], ['tool', 'Writes game.js', 'done'], ['user', 'and sound please', undefined]]);
  assert.deepEqual((await history.claudeChats(new Set(['abc']))).length, 0, 'known chats are skipped');
});
test('tokens: repeated lines count once, new lines are added, deleted chats keep their days', async () => {
  const st = {}; await count(file, st); const d = day(T); assert.deepEqual(st.days[d], [5, 40, 100, 0, 0, 145, 0, 0, 0]); assert.equal(await count(file, st), false);
  fs.appendFileSync(file, say('m1', 'a3', [], U(5, 60, 100)) + say('m2', 'a4', [], U(1, 2, 3, 4)) + '{"type":"assistant","half'); await count(file, st); assert.deepEqual(st.days[d].slice(0, 2), [6, 62]);
  const tok = new Tokens(), acc = [{ id: 'c', provider: 'claude', dir: null, name: 'Claude', slot: 0 }, { id: 'g', provider: 'gemini', name: 'Gemini', slot: 1 }];
  await tok.scan(acc); tok.record('g', 50); fs.unlinkSync(file); await tok.scan(acc); const r = tok.report(acc); assert.deepEqual(r.map(x => [x.name, x.total]), [['Claude', 175], ['Gemini', 50]]);
});
test('prices and Ponytail: dollars per model, only answers after the hook count as with Ponytail', async () => {
  const f = path.join(HOME, 'pt.jsonl'), ask = (id, model, usage) => J({ type: 'assistant', message: { id, model, usage } }), mode = content => J({ type: 'attachment', attachment: { type: 'hook_success', hookEvent: 'SessionStart', content } }), M = 1e6, near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} ${b}`);
  fs.writeFileSync(f, ask('a', 'claude-opus-5-6', { ...U(M, M, M, M), cache_creation: { ephemeral_1h_input_tokens: M / 2 } }) + mode('PONYTAIL MODE ACTIVE — level: full\n\n# Ponytail') + J({ type: 'user', message: { content: 'PONYTAIL MODE OFF' } }) + ask('b', 'claude-haiku-5-5', U(1000, 1000)) + ask('b', 'claude-haiku-5-5', U(1000, 2000)) + ask('c', 'unknown', U(7, 3)) + mode('PONYTAIL MODE OFF') + ask('d', 'claude-haiku-5-5-20261001', U(M, 0)));
  const st = {}; await count(f, st); const x = st.days[day(T)]; near(x[4], 4 + 20 + .2 + 2.5 + 4 + .0011 + .5); assert.equal(x[5], 10); assert.deepEqual(x.slice(6, 8), [3000, 2000]); near(x[8], .0011);
  const old = { offset: 1, days: { x: [1, 2, 3, 4] }, recent: {} }; await count(f, old); assert.deepEqual(old.days, st.days, 'older counts are read again');
  const tok = new Tokens(); tok.data = { files: { gone: { acc: 'c', days: { '2026-01-01': [1, 2, 3, 4] } } }, own: {}, codex: {} }; const [r] = tok.report([{ id: 'c', provider: 'claude', name: 'Claude' }]); assert.equal(r.total, 10); assert.deepEqual(r.split['2026-01-01'].slice(4, 6), [0, 10]);
});
test('own skills can be saved and are found by their slash name', () => {
  assert.equal(skills.save({ name: 'My List', description: 'When "x"', body: 'Do it' }), 'my-skills:my-list'); const s = skills.list(); assert.deepEqual(s.map(x => [x.id, x.description]), [['my-skills:my-list', 'When "x"']]);
  assert.equal(skills.parse('/my-skills:my-list now').rest, 'now'); assert.equal(skills.parse('/plan'), null); assert.throws(() => skills.save({ name: '../..', body: '' }));
});
test('the calendar', async () => {
  const { easter, seasonOf } = await import('../src/ui/calendar.js'); for (const [y, m, d] of [[2026, 4, 5], [2027, 3, 28], [2028, 4, 16], [2030, 4, 21]]) assert.deepEqual([easter(y).getMonth() + 1, easter(y).getDate()], [m, d]);
  for (const [k, v] of Object.entries({ '2026-12-29': 'newyear', '2027-01-02': 'newyear', '2027-01-20': 'winter', '2027-02-14': 'valentine', '2027-03-25': 'easter', '2027-05-01': 'spring', '2027-07-15': 'summer', '2027-10-05': 'autumn', '2027-10-31': 'halloween', '2027-12-06': 'christmas' })) assert.equal(seasonOf(new Date(k + 'T12:00')), v, k);
});
test.after(() => setTimeout(() => { fs.rmSync(HOME, { recursive: true, force: true }); process.exit(); }, 600).unref());
