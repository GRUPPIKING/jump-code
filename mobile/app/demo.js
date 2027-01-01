// A made-up PC, so everybody can try the app without one. Nothing here leaves the phone, and no real AI answers.
const H = 3600e3, D = 24 * H, now = Date.now(), sleep = ms => new Promise(r => setTimeout(r, ms)), uid = () => crypto.randomUUID().slice(0, 8), day = t => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const lim = (id, kind, label, used, left) => ({ id, kind, label, used, resetsAt: now + left });
const models = (...n) => n.map(([id, name, ...efforts], i) => ({ id, name, desc: '', isDefault: !i, efforts }));
const E = ['low', 'medium', 'high'];
const accounts = [
  { id: 'c1', provider: 'claude', name: 'Claude', plan: 'max', slot: 0, usage: { windows: [lim('5h', '5h', '5-hour limit', 62, 2.2 * H), lim('week', 'week', 'Weekly · all models', 41, 3 * D)] }, models: models(['opus', 'Opus', ...E], ['sonnet', 'Sonnet', ...E]) },
  { id: 'c2', provider: 'claude', name: 'Claude 2', plan: 'pro', slot: 1, usage: { windows: [lim('5h', '5h', '5-hour limit', 8, 4.1 * H), lim('week', 'week', 'Weekly · all models', 19, 5 * D)] }, models: models(['sonnet', 'Sonnet', ...E]) },
  { id: 'g1', provider: 'codex', name: 'ChatGPT', plan: 'plus', slot: 2, usage: { windows: [lim('5h', '5h', '5-hour limit', 24, 3.4 * H), lim('week', 'week', 'Weekly · all models', 33, 4 * D)] }, models: models(['gpt', 'GPT Codex', ...E]) },
].map(a => ({ enabled: true, loggedIn: true, checked: now, ...a }));

const CSS_OLD = '.menu { display: none; }', CSS_NEW = '.menu { display: flex; gap: 8px; }\n@media (max-width: 700px) {\n  .menu { flex-direction: column; }\n}';
const ses = (id, title, acc, ago, x) => ({ id, kind: 'code', title, named: true, cwd: 'C:\\Projects\\shop', folder: 'C:\\Projects\\shop', project: id[0] === 's' && +id[1] < 4 ? 'p1' : null, acc, models: {}, efforts: {}, mode: 'ask', threads: {}, files: [], created: now - ago, updated: now - ago, state: 'idle', ...x });
const ev = (type, x) => ({ id: uid(), type, ts: Date.now(), seq: 1, ...x }), tool = (kind, title, x) => ev('tool', { kind, title, status: 'done', ...x });

export function demo(emit) {
  const sessions = [
    ses('s1', 'Dark mode for the shop', 'g1', .1 * H, { context: { used: 74000, max: 200000 } }), ses('s2', 'Fix the failing tests', 'c1', .4 * H, { state: 'asking', runningSince: now - 95000 }),
    ses('s3', 'Mobile menu does not open', 'c2', 5 * H), ses('s4', 'Names for a coffee shop', 'g1', 26 * H, { kind: 'chat', folder: null }), ses('s5', 'Weekly report script', 'c1', 2 * D, { folder: 'C:\\Projects\\tools', pinned: true }),
  ];
  const log = {
    s1: [ev('user', { text: 'Add a dark mode to the shop. It should follow the system setting.' }), tool('read', 'theme.css'), tool('edit', 'theme.css', { diff: [{ path: 'theme.css', old: ':root { --bg: #fff; --text: #222; }', new: ':root { --bg: #fff; --text: #222; }\n@media (prefers-color-scheme: dark) {\n  :root { --bg: #16181d; --text: #eceef2; }\n}' }] }), ev('switch', { fromName: 'Claude', toName: 'ChatGPT', fromProvider: 'claude', toProvider: 'codex', reason: 'limit' }), tool('run', 'npm test', { input: { command: 'npm test' }, output: '42 passing' }), ev('text', { text: 'Dark mode is in and follows the system setting.\n\n- All colors now come from **two sets of variables**\n- Product photos get a soft edge, so they do not glow\n- All **42 tests** pass' }), ev('turn', { ms: 164000 })],
    s2: [ev('user', { text: 'Two tests are red. Find out why and fix them.' }), tool('run', 'npm test', { input: { command: 'npm test' }, output: '40 passing\n2 failing: cart total, voucher' }), tool('read', 'cart.js'), ev('text', { text: 'The voucher is subtracted **after** rounding, so the total is one cent off. I would change one line in `cart.js`.' })],
    s3: [ev('user', { text: 'The menu does not open on phones.' }), tool('edit', 'menu.css', { diff: [{ path: 'menu.css', old: CSS_OLD, new: CSS_NEW }] }), ev('text', { text: 'The menu was hidden for every screen size. It opens again, and the entries stack on small screens.' }), ev('turn', { ms: 48000 })],
    s4: [ev('user', { text: 'Five names for a small coffee shop near a train station?' }), ev('text', { text: '1. Platform Nine Beans\n2. The Early Train\n3. Departure Roast\n4. Slow Track\n5. Last Call Coffee' }), ev('turn', { ms: 6000 })],
    s5: [ev('user', { text: 'Write a script that puts last week’s orders into one table.' }), tool('edit', 'report.py', { diff: [{ path: 'report.py', old: '', new: 'import csv, datetime\n\nlast_week = datetime.date.today() - datetime.timedelta(days=7)' }] }), ev('text', { text: 'Done. Run `python report.py`, the table lands in `report.csv`.' }), ev('turn', { ms: 71000 })],
  };
  const asks = { s2: [{ id: 'a1', kind: 'permission', tool: 'edit', title: 'Change files: cart.js', always: true, diff: [{ path: 'cart.js', old: 'return round(sum) - voucher;', new: 'return round(sum - voucher);' }] }] }, waiting = {}, stopped = new Set();
  let tasks = [{ id: 't1', name: 'Morning check', prompt: 'Run all tests and sum up what changed yesterday.', every: 'weekdays', time: '07:30', acc: null, mode: 'edits', enabled: true, next: now + 14 * H }], projects = [{ id: 'p1', name: 'Shop', folder: 'C:\\Projects\\shop', instructions: 'Use plain CSS, no frameworks. Explain every change in one sentence.' }];
  const get = id => { const s = sessions.find(x => x.id === id); if (!s) throw new Error('Session not found'); return s; }, touch = (s, p) => { Object.assign(s, p); emit('session', { ...s, queue: [] }); };
  const add = (s, e) => { const l = log[s.id], i = l.findIndex(x => x.id === e.id); i < 0 ? l.push(e) : l[i] = e; emit('event', { sid: s.id, ev: { ...e } }); return e; };
  const ask = (s, a) => new Promise(done => { a.id = uid(); (asks[s.id] ||= []).push(a); waiting[a.id] = done; touch(s, { state: 'asking' }); emit('ask', { sid: s.id, title: s.title, ask: a }); });
  async function say(s, text) { const id = uid(); for (const w of text.match(/\S+\s*/g)) { if (stopped.has(s.id)) return; emit('delta', { sid: s.id, id, kind: 'text', text: w }); await sleep(45); } add(s, ev('text', { id, text })); }
  const end = (s, from) => { if (stopped.delete(s.id)) add(s, ev('stop', { reason: 'user' })); else { add(s, ev('turn', { ms: Date.now() - from })); emit('finished', { sid: s.id, title: s.title, state: 'idle' }); } touch(s, { state: 'idle', updated: Date.now(), runningSince: null, stop: { reason: 'done', ts: Date.now() } }); };
  async function step(s, kind, title, x) { if (stopped.has(s.id)) return; const e = add(s, tool(kind, title, { ...x, status: 'running' })); await sleep(1100); add(s, { ...e, status: 'done' }); }
  async function work(s, text) {
    const from = Date.now(); touch(s, { state: 'running', runningSince: from }); await sleep(700);
    if (s.kind === 'chat') { await say(s, 'This is the demo, so no real AI is answering. Connected to your PC, your own Claude, ChatGPT or Gemini replies here.'); return end(s, from); }
    await step(s, 'read', 'index.html'); let ok = true;
    if (s.mode === 'ask' && !stopped.has(s.id)) { const a = await ask(s, { kind: 'permission', tool: 'edit', title: 'Change files: index.html', always: true, diff: [{ path: 'index.html', old: '<h1>Shop</h1>', new: '<h1>Shop</h1>\n<p>Fresh from the demo</p>' }] }); ok = !!a?.allow; if (!stopped.has(s.id)) touch(s, { state: 'running' }); }
    if (ok) await step(s, 'edit', 'index.html', { diff: [{ path: 'index.html', old: '<h1>Shop</h1>', new: '<h1>Shop</h1>\n<p>Fresh from the demo</p>' }] });
    await say(s, ok ? 'Done, one line changed. **This is the demo:** connected to your PC, your own AI would now have worked on “' + text.slice(0, 60).trim() + '”.' : 'All right, I leave the file as it is. **This is the demo**, nothing was changed.'); end(s, from);
  }
  const days = (a, b) => Object.fromEntries([...Array(120)].map((_, i) => [day(now - i * D), Math.round(a * (1 + Math.sin(i * b)) * 1e5 + (i % 7 ? 2e6 : 3e5))]));
  const api = {
    state: () => ({ config: { name: 'friend', acc: 'c1', mode: 'ask', season: 'auto', animations: true, confetti: true, sound: false, notify: true, autoResume: true, autoSwitch: true, trusted: ['C:\\Projects\\shop'], hidden: [] }, accounts, sessions, projects, tasks, version: 'demo', user: 'friend' }),
    create(o) { const s = ses(uid(), 'New session', o.acc || 'c1', 0, { project: o.project || null, kind: o.kind || 'code', named: false, folder: o.cwd || null, mode: o.mode || 'ask', duo: o.duo }); if (o.model) s.models[s.acc] = o.model; sessions.push(s); log[s.id] = []; touch(s, {}); return s; },
    open: id => ({ session: { ...get(id), queue: [] }, events: [...log[id]], live: [], asks: [...asks[id] || []], commands: [] }),
    send(id, m) { const s = get(id); if (s.state !== 'idle') throw new Error('The demo does one thing at a time.'); if (!s.named) Object.assign(s, { named: true, title: m.text.split('\n')[0].slice(0, 60) }); add(s, ev('user', { text: m.text })); work(s, m.text); },
    update(id, p) { const s = get(id); for (const k of ['title', 'pinned', 'archived', 'unread', 'mode', 'acc', 'project', 'duo']) if (k in p) s[k] = p[k]; if (p.model) s.models[p.acc || s.acc] = p.model; if (p.effort) s.efforts[p.acc || s.acc] = p.effort; touch(s, {}); },
    remove(id) { sessions.splice(sessions.indexOf(get(id)), 1); emit('removed', id); },
    answer(id, aid, a) { const s = get(id), one = asks[id]?.find(x => x.id === aid); if (!one) return; asks[id] = asks[id].filter(x => x !== one); emit('answered', { sid: id, id: aid }); if (waiting[aid]) return waiting[aid](a);
      touch(s, { state: 'running' }); (async () => { if (a?.allow) { await step(s, 'edit', 'cart.js', { diff: one.diff }); await step(s, 'run', 'npm test', { input: { command: 'npm test' }, output: '42 passing' }); await say(s, 'Fixed. The voucher now counts before rounding, and all **42 tests** pass.'); } else await say(s, 'All right, I leave `cart.js` as it is.'); end(s, s.runningSince || Date.now()); })(); },
    interrupt(id) { const s = get(id); if (s.state === 'idle') return; stopped.add(id); for (const a of asks[id] || []) api.answer(id, a.id, null); }, stopAll: () => sessions.filter(s => s.state !== 'idle').forEach(s => api.interrupt(s.id)), resume: () => {}, unqueue: () => {},
    protocol: id => `# ${get(id).title}\n\n` + log[id].map(e => e.type === 'user' ? `**You:** ${e.text}` : e.type === 'tool' ? `- ${e.title}: ok` : e.type === 'switch' ? `- Switched: ${e.fromName} → ${e.toName}` : e.type === 'text' ? e.text : '').filter(Boolean).join('\n\n'),
    search: q => sessions.filter(s => s.title.toLowerCase().includes(q.trim().toLowerCase())).map(s => ({ id: s.id, title: s.title })), refresh: () => sleep(600),
    tokens: () => accounts.map((a, i) => { const d = days(9 - i * 2, .5 + i * .3); return { id: a.id, name: a.name, provider: a.provider, slot: a.slot, days: d, split: null, total: Object.values(d).reduce((x, y) => x + y, 0) }; }),
    skills: () => [['bug-hunter', 'Finds the real cause of a bug and fixes it once.'], ['write-tests', 'Adds useful tests to existing code.'], ['explain-simply', 'Explains code or a topic so that a beginner understands it.']].map(([skill, description]) => ({ id: 'jump-skills:' + skill, skill, description, plugin: 'jump-skills', pluginId: 'jump-skills' })),
    skillRead: id => ({ ...api.skills().find(s => s.id === id), body: 'The full instructions are shown here once a PC is connected.' }),
    saveProject(p) { const o = projects.find(x => x.id === p.id); o ? Object.assign(o, p) : projects.push({ ...p, id: uid() }); emit('projects', projects); }, removeProject(id) { projects = projects.filter(p => p.id !== id); emit('projects', projects); },
    saveTask(x) { const o = tasks.find(y => y.id === x.id); o ? Object.assign(o, x) : tasks.push({ ...x, id: uid(), next: now + D }); emit('tasks', tasks); }, removeTask(id) { tasks = tasks.filter(x => x.id !== id); emit('tasks', tasks); },
    runTask(id) { const x = tasks.find(y => y.id === id), s = api.create({ mode: 'edits' }); api.send(s.id, { text: x.prompt }); return s.id; },
    files: () => ['index.html', 'theme.css', 'cart.js', 'menu.css'], folderFiles: () => ['index.html', 'theme.css', 'cart.js', 'menu.css'], tree: (_id, p) => p ? [] : ['cart.js', 'index.html', 'menu.css', 'theme.css'].map(name => ({ name, dir: false })),
    read: (_id, f) => ({ text: f === 'cart.js' ? 'export function total(items, voucher) {\n  const sum = items.reduce((a, x) => a + x.price, 0);\n  return round(sum - voucher);\n}' : f === 'menu.css' ? CSS_NEW : '/* ' + f + ' */' }),
    git: () => ({ repo: false, files: [] }), gitDiff: () => '', thumb: () => null, trust: f => f, paste: () => ({ name: 'image.jpg', path: 'image.jpg', mime: 'image/jpeg' }),
    library: () => [['theme.css', 's1'], ['menu.css', 's3'], ['report.py', 's5']].map(([name, sid]) => ({ path: name, name, sid, title: get(sid).title, size: 1800, time: get(sid).updated })),
  };
  return { call: async (m, ...a) => { if (!api[m]) throw new Error('Not part of the demo'); const v = await api[m](...a); return v === undefined ? v : structuredClone(v); } };
}
