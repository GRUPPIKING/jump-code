const test = require('node:test'), assert = require('node:assert');
const L = require('../src/main/limits'), H = require('../src/main/handoff');
const now = 1_800_000_000_000, h = 3600e3;
const w = (id, used, resetsAt, x) => ({ id, kind: id.startsWith('week') ? 'week' : '5h', label: id, used, resetsAt, ...x });

test('Claude and Codex limits share one shape', () => {
  const c = L.fromClaude({ subscription_type: 'pro', rate_limits: { five_hour: { utilization: 0, resets_at: null }, seven_day: { utilization: 51, resets_at: '2027-01-03T00:00:00+00:00' }, seven_day_opus: null, model_scoped: [{ display_name: 'Fable', utilization: 100, resets_at: null }] } });
  assert.deepEqual(c.windows.map(x => [x.id, x.used, x.scope]), [['5h', 0, undefined], ['week', 51, undefined], ['week-fable', 100, 'fable']]);
  const x = L.fromCodex({ rateLimits: { planType: 'plus' }, rateLimitsByLimitId: { codex: { limitName: null, primary: { usedPercent: 12, windowDurationMins: 300, resetsAt: 1798591078 }, secondary: { usedPercent: 2, windowDurationMins: 10080, resetsAt: 1799133563 } } } });
  assert.deepEqual(x.windows.map(y => [y.id, y.kind, y.used, y.resetsAt]), [['5h', '5h', 12, 1798591078000], ['week', 'week', 2, 1799133563000]]);
  assert.deepEqual(L.fromClaude({ subscription_type: null, rate_limits: null }).windows, []);
});

test('reset: only when the window really started over', () => {
  const prev = { windows: [w('5h', 80, now - 1000), w('week', 55, now + 48 * h)] };
  assert.deepEqual(L.findResets(prev, { windows: [w('5h', 0, null), w('week', 55, now + 48 * h)] }, now).map(r => r.id), ['5h']);
  assert.deepEqual(L.findResets(prev, { windows: [w('5h', 80, now - 1000)] }, now), [], 'stale data after expiry');
  assert.deepEqual(L.findResets({ windows: [w('5h', 80, now + h)] }, { windows: [w('5h', 82, now + h + 900)] }, now), [], 'jittering timestamp');
  assert.deepEqual(L.findResets({ windows: [w('5h', 0, now - 1)] }, { windows: [w('5h', 0, null)] }, now), [], 'was never used');
  assert.equal(L.findResets({ windows: [w('week', 70, now + 48 * h)] }, { windows: [w('week', 0, now + 160 * h)] }, now)[0].kind, 'week', 'ahead of time');
  assert.deepEqual(L.findResets(null, { windows: [w('5h', 0, null)] }, now), []);
});

test('next account: order, empty, signed-out and excluded accounts', () => {
  const acc = [{ id: 'c1', model: 'opus' }, { id: 'c2', loggedIn: false }, { id: 'c3', enabled: false }, { id: 'x', model: 'gpt' }, { id: 'g' }];
  const usage = { c1: { windows: [w('5h', 100, now + h)] }, x: { windows: [w('5h', 90, now + h)] }, g: { windows: [w('5h', 10, now + h)] } };
  assert.equal(L.nextAccount(acc, usage, { now }).id, 'x');
  assert.equal(L.nextAccount(acc, usage, { now, strategy: 'most-left' }).id, 'g');
  assert.equal(L.nextAccount(acc, usage, { now, exclude: new Set(['x', 'g']) }), null);
  assert.equal(L.nextAccount(acc, usage, { now: now + 2 * h }).id, 'c1', 'free again after expiry');
});

test('a model limit only blocks that model', () => {
  const u = { limited: { until: now + h, scope: 'opus' }, windows: [] };
  assert.equal(L.limitedUntil(u, 'claude-opus-5-6', now), now + h);
  assert.equal(L.limitedUntil(u, 'sonnet', now), 0);
  assert.equal(L.limitedUntil({ limited: { until: now - 1 }, windows: [] }, 'x', now), 0);
});

const ev = [
  { seq: 1, type: 'user', text: 'Build a game', ts: now },
  { seq: 2, type: 'text', text: 'I start with the graphics.', acc: 'c1', ts: now },
  { seq: 3, type: 'tool', kind: 'edit', title: 'Edits game.js', status: 'done', diff: [{ path: 'game.js' }], acc: 'c1', ts: now },
  { seq: 4, type: 'tool', kind: 'run', title: 'npm test', status: 'error', output: '1 failed', acc: 'c1', ts: now },
  { seq: 5, type: 'todo', items: [{ text: 'Graphics', status: 'completed' }, { text: 'Add sound', status: 'in_progress' }] },
  { seq: 6, type: 'tool', kind: 'edit', title: 'Edits sound.js', status: 'stopped', diff: [{ path: 'sound.js' }], acc: 'c1', ts: now },
];
const names = { c1: 'Claude 1' }, stop = { reason: 'limit', name: 'Claude 1', ts: now };
test('protocol: request, every step and the point where work stopped', () => {
  const t = H.compose({ session: { title: 'Game', cwd: 'C:/x', stop }, events: ev, missed: ev, input: ev[0], reason: 'limit', names, file: 'C:/p.md' });
  for (const x of ['Request 1', 'Build a game', 'Claude 1: I start with the graphics.', 'npm test: failed (1 failed)', 'Work stopped here', 'usage limit reached', 'Interrupted in the middle of: Edits sound.js', 'Next step: Add sound', 'C:/p.md', 'already be partly done']) assert.ok(t.includes(x), x);
  assert.ok(!/## Changed files[^#]*sound\.js/.test(t), 'an interrupted change does not count as done');
});
test('without a history the message stays unchanged', () => {
  assert.equal(H.compose({ session: {}, events: [ev[0]], missed: [ev[0]], input: ev[0] }), 'Build a game');
});
test('long protocol: first request and newest steps stay, the file is complete', () => {
  const many = [ev[0], ...Array.from({ length: 500 }, (_, i) => ({ type: 'text', text: 'Step ' + i + ' ' + 'x'.repeat(100), ts: now }))];
  const t = H.protocol({}, many, {}, 3000);
  assert.ok(t.length < 3600 && t.includes('Step 499') && t.includes('Build a game') && !t.includes('Step 0 '));
  const full = H.protocol({}, many, {});
  assert.ok(full.includes('Step 0 ') && full.includes('Step 499'));
});
