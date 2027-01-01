'use strict';
const fs = require('fs'), path = require('path'), { randomUUID } = require('crypto'), { EventEmitter } = require('events');
const store = require('./store'), limits = require('./limits'), handoff = require('./handoff'), duo = require('./duo'), rewind = require('./rewind'), plugins = require('./plugins'), git = require('./git');
const history = require('./history'), skills = require('./skills'), { Tokens } = require('./tokens');
const { Battle } = require('./battle'), { Night } = require('./night'), wrapped = require('./wrapped');
const { PROVIDERS } = require('./cli'), { t, setLanguage } = require('./i18n');
const { Claude } = require('./providers/claude'), { Codex } = require('./providers/codex'), { Acp } = require('./providers/acp');

const POLL_MS = 5 * 60000, TICK_MS = Number(process.env.JUMPCODE_TICK) || 15000;
const DEFAULTS = { language: 'en', name: '', theme: 'dark', confetti: true, animations: true, sound: true, notify: true, autoSwitch: true, autoResume: true, strategy: 'order', noteAt: 92, mode: 'ask', acc: null, pc: true, trusted: [], sidebar: true, season: 'auto', imports: true, hidden: [], duo: null, phone: false, rewind: true };
const LOOKING = ['read', 'search', 'web', 'ask', 'skill', 'plan'];
const PUBLIC = a => { const { secretEnc, secret, count, ...r } = a; return { ...r, hasKey: !!secretEnc }; };

class Engine extends EventEmitter {
  /** crypt = { seal, open }: encrypts keys with the user's Windows account */
  constructor(crypt) {
    super(); this.crypt = crypt;
    this.config = { ...DEFAULTS, ...store.load('config.json', {}) };
    setLanguage(this.config.language);
    this.accounts = store.load('accounts.json', []);
    this.usage = store.load('usage.json', {});
    this.sessions = new Map(store.load('sessions.json', []).map(s => [s.id, s]));
    this.projects = store.load('projects.json', []);
    this.tasks = store.load('tasks.json', []);
    this.events = new Map(); this.runs = new Map(); this.providers = new Map(); this.probing = new Map(); this.commands = new Map();
    this.tokens = new Tokens(); this.battle = new Battle(this); this.night = new Night(this);
    this.accounts.forEach(a => { this.arm(a); this.slot(a); });
    for (const s of this.sessions.values()) if (['running', 'asking'].includes(s.state)) this.recover(s);
  }
  save(what) {
    const get = { config: () => this.config, accounts: () => this.accounts.map(({ secret, ...a }) => a), usage: () => this.usage, sessions: () => [...this.sessions.values()], projects: () => this.projects, tasks: () => this.tasks }[what];
    store.saveSoon(what + '.json', get);
  }
  start() {
    if (process.env.JUMPCODE_NO_POLL) return; // screenshots with made-up accounts
    for (const a of this.accounts) a.checked = 0; // read every limit once at start
    this.timer = setInterval(() => this.tick(), TICK_MS); this.tick(); this.night.wake(); setTimeout(() => rewind.tidy(new Set([...this.sessions.values()].filter(s => s.battle && !s.battle.picked && s.folder).map(s => rewind.idOf(s.folder)))), 60000).unref();
  }
  stop() { clearInterval(this.timer); for (const s of this.sessions.values()) if (this.runs.has(s.id)) { this.recover(s); this.writeProtocol(s); } for (const p of this.providers.values()) p.dispose(); store.flush(); }

  // ---------- Accounts ----------
  arm(a) { if (a.secretEnc) Object.defineProperty(a, 'secret', { value: () => this.crypt.open(a.secretEnc), enumerable: false, configurable: true }); return a; }
  /** Fixed chart color per account, never reused while the account exists. */
  slot(a) { if (a.slot === undefined) { let n = 0; while (this.accounts.some(x => x.slot === n)) n++; a.slot = n; } }
  account(id) { return this.accounts.find(a => a.id === id); }
  publicAccounts() { return this.accounts.map(a => ({ ...PUBLIC(a), usage: this.usage[a.id] || null, limitedUntil: limits.limitedUntil(this.usage[a.id], a.model) })); }
  pushAccounts() { this.save('accounts'); this.emit('ui', 'accounts', this.publicAccounts()); }
  provider(a) {
    if (!this.providers.has(a.id)) {
      const hooks = { usage: u => this.setUsage(a, u), request: () => { const day = new Date().toDateString(); a.count = a.count?.day === day ? { day, n: a.count.n + 1 } : { day, n: 1 }; this.save('accounts'); } };
      this.providers.set(a.id, new ({ claude: Claude, codex: Codex }[a.provider] || Acp)(a, hooks));
    }
    return this.providers.get(a.id);
  }
  dropProvider(id) { this.providers.get(id)?.dispose(); this.providers.delete(id); }
  addAccount(d) {
    const base = PROVIDERS[d.provider].name, n = this.accounts.filter(a => a.provider === d.provider).length;
    const a = { id: d.id || randomUUID().slice(0, 8), provider: d.provider, name: d.name || (n ? `${base} ${n + 1}` : base), email: d.email || null, plan: d.plan || null, dir: d.dir === undefined ? null : d.dir, enabled: true, loggedIn: d.loggedIn ?? true, model: d.model || null, effort: d.effort || null, tier: d.tier, command: d.command, args: d.args };
    if (d.key) a.secretEnc = this.crypt.seal(d.key);
    this.arm(a);
    // New accounts go behind the last one of the same provider, so Claude → Claude → ChatGPT is the natural order.
    const last = this.accounts.map(x => x.provider).lastIndexOf(a.provider), order = ['claude', 'codex', 'gemini', 'opencode', 'acp'];
    const at = last >= 0 ? last + 1 : this.accounts.filter(x => order.indexOf(x.provider) < order.indexOf(a.provider)).length;
    this.slot(a); this.accounts.splice(at, 0, a);
    if (!this.config.acc) { this.config.acc = a.id; this.save('config'); }
    this.pushAccounts(); this.refresh(a).catch(() => {});
    return a;
  }
  updateAccount(id, patch) {
    const a = this.account(id); if (!a) return;
    for (const k of ['name', 'enabled', 'model', 'effort', 'tier']) if (k in patch) a[k] = patch[k];
    if (patch.key) { a.secretEnc = this.crypt.seal(patch.key); this.arm(a); this.dropProvider(id); this.refresh(a).catch(() => {}); }
    if (patch.free) { delete this.usage[id]?.limited; this.save('usage'); }
    this.pushAccounts();
  }
  orderAccounts(ids) { this.accounts.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id)); this.pushAccounts(); }
  removeAccount(id) {
    const a = this.account(id); if (!a) return;
    if (a.provider === 'gemini') this.provider(a).linkSkills([]); // drop the links so only the profile is deleted
    this.dropProvider(id); this.accounts = this.accounts.filter(x => x !== a); delete this.usage[id]; this.save('usage');
    if (this.config.acc === id) { this.config.acc = this.accounts[0]?.id || null; this.save('config'); }
    // Only delete this account's own folder, never ~/.claude or ~/.codex.
    if (a.dir && path.dirname(a.dir) === store.p('accounts')) store.wipe(a.dir);
    this.pushAccounts();
  }

  refresh(a) {
    if (this.probing.has(a.id)) return this.probing.get(a.id);
    const job = this.provider(a).probe().then(r => {
      if (!this.account(a.id)) return;
      a.loggedIn = r.loggedIn; a.error = r.error ? String(r.error).slice(0, 300) : null; a.checked = Date.now();
      if (r.email) a.email = r.email; if (r.plan) a.plan = r.plan;
      if (r.models?.length) a.models = r.models;
      if (r.usage) this.setUsage(a, r.usage); else this.pushAccounts();
      return r;
    }).catch(e => { a.checked = Date.now(); a.error = String(e.message).slice(0, 300); a.missing = e.code === 'NOCLI'; this.pushAccounts(); throw e; })
      .finally(() => this.probing.delete(a.id));
    this.probing.set(a.id, job); return job;
  }
  setUsage(a, u) {
    const prev = this.usage[a.id], windows = (prev?.windows || []).filter(w => u.partial && !u.windows.some(x => x.id === w.id)).concat(u.windows);
    windows.sort((x, y) => ['5h', 'day', 'week', 'month'].indexOf(x.kind) - ['5h', 'day', 'week', 'month'].indexOf(y.kind));
    const next = { windows, at: Date.now(), limited: prev?.limited };
    const resets = limits.findResets(prev, next).filter(r => !windows.find(w => w.id === r.id)?.soft);
    if (next.limited && (next.limited.until < Date.now() || resets.length)) delete next.limited;
    this.usage[a.id] = next; this.save('usage'); this.pushAccounts();
    for (const r of resets) this.emit('ui', 'reset', { account: PUBLIC(a), ...r });
  }

  // ---------- Sessions ----------
  get(id) { const s = this.sessions.get(id); if (!s) throw new Error('Session not found'); return s; }
  list(s) { if (!this.events.has(s.id)) this.events.set(s.id, store.readEvents(s.id)); return this.events.get(s.id); }
  touch(s, patch) { Object.assign(s, patch); this.save('sessions'); this.emit('ui', 'session', { ...s, queue: this.runs.get(s.id)?.queue || [] }); }
  async create(o) {
    const id = randomUUID().slice(0, 13), project = this.projects.find(p => p.id === o.project);
    let cwd = o.cwd || project?.folder || null;
    const s = { id, kind: o.kind || 'code', title: o.title || t('New session'), named: !!o.title, cwd, folder: cwd, project: project?.id || null, acc: o.acc || this.config.acc, models: {}, efforts: {}, mode: o.mode || this.config.mode, ultra: !!o.ultra, duo: o.duo || null, threads: {}, files: [], seq: 0, created: Date.now(), updated: Date.now(), state: 'idle' };
    if (!cwd) { cwd = s.cwd = store.p('workspaces', id, 'files'); s.folder = null; fs.mkdirSync(cwd, { recursive: true }); }
    if (o.model !== undefined && o.model !== null) s.models[s.acc] = o.model; if (o.effort) s.efforts[s.acc] = o.effort;
    if (o.worktree && s.folder) { const w = await git.worktree(s.folder, id); s.cwd = w.dir; s.branch = w.branch; }
    this.sessions.set(id, s); this.events.set(id, []); this.touch(s, {}); return s;
  }
  update(id, p) {
    const s = this.get(id), patch = {};
    for (const k of ['title', 'pinned', 'archived', 'unread', 'mode', 'acc', 'project', 'ultra', 'duo']) if (k in p) patch[k] = p[k];
    if ('title' in p) patch.named = true;
    if (p.model !== undefined) s.models[p.acc || s.acc] = p.model;
    if (p.effort !== undefined) s.efforts[p.acc || s.acc] = p.effort;
    if (p.mode && this.runs.has(id) && !this.role(s)) this.provider(this.account(this.runs.get(id).acc))?.setMode(id, p.mode);
    this.touch(s, patch);
  }
  remove(id) {
    const s = this.sessions.get(id); if (!s) return;
    if (s.night) this.night.lost(s); this.interrupt(id); for (const p of this.providers.values()) p.close(id);
    this.hide(s.src?.id, ...Object.values(s.threads || {}).map(x => x.id)); // the original files are never touched
    this.sessions.delete(id); this.events.delete(id); store.deleteSession(id); setTimeout(() => { if (!s.folder && !s.battle && s.cwd) rewind.drop(rewind.idOf(s.cwd)); store.wipe(store.p('workspaces', id)); }, 1500).unref(); // running programs release the folder first
    this.save('sessions'); this.emit('ui', 'removed', id); if (s.battle) this.battle.removed(s);
  }
  // ---------- Chats from other apps ----------
  /** Transcripts that must not be imported (again). */
  hide(...ids) { ids = ids.filter(id => id && !this.config.hidden.includes(id)); if (ids.length) { this.config.hidden.push(...ids); this.save('config'); } }
  /** Keeps the list in step with Claude Code, the Claude app and Codex. A chat is only copied once the user continues it here. */
  async syncChats() {
    if (!this.config.imports || this.syncing) return 0;
    this.syncing = true; let added = 0;
    try {
      const known = new Set([...this.sessions.values()].flatMap(s => Object.values(s.threads || {}).map(x => x.id)).concat(this.config.hidden)), codex = this.accounts.find(a => a.provider === 'codex' && !a.dir && a.loggedIn !== false);
      const found = [...await history.claudeChats(known).catch(() => []), ...(codex ? await this.provider(codex).chats().catch(() => []) : []).filter(c => !known.has(c.id) && c.title && !history.own(c.cwd))];
      for (const c of found) {
        const id = (c.kind === 'claude' ? 'cl-' : 'cx-') + c.id, old = this.sessions.get(id);
        const acc = c.kind === 'codex' ? codex.id : (this.accounts.find(a => a.provider === 'claude' && c.email && a.email?.toLowerCase() === c.email.toLowerCase()) || this.accounts.find(a => a.provider === 'claude' && !a.dir) || this.accounts[0])?.id || null;
        const src = { kind: c.kind, id: c.id, file: c.file, stamp: c.stamp };
        if (!old) {
          const own = /[\\/](scratch-workspaces|Documents[\\/]Codex)[\\/]/i.test(c.cwd); // folders the other apps made up themselves
          this.sessions.set(id, { id, kind: 'code', title: c.title, named: true, cwd: c.cwd, folder: own ? null : c.cwd, project: null, acc, models: {}, efforts: {}, mode: this.config.mode, threads: {}, files: [], seq: 0, created: c.created, updated: c.updated, archived: c.archived, state: 'idle', src }); added++;
        } else if (!old.src || old.src.copied) continue;
        else if (old.src.stamp !== c.stamp) { Object.assign(old, { src, updated: c.updated, title: c.title }); this.events.delete(id); this.touch(old, {}); this.emit('ui', 'changed', id); }
      }
      if (added) { this.save('sessions'); this.emit('ui', 'sessions', [...this.sessions.values()]); }
    } finally { this.syncing = false; }
    return added;
  }
  async load(s) {
    if (!s.src || s.src.copied || this.events.has(s.id)) return this.list(s);
    const codex = this.accounts.find(a => a.provider === 'codex' && !a.dir);
    const ev = s.src.kind === 'claude' ? await history.claudeEvents(s.src.file) : codex ? await this.provider(codex).chatEvents(s.src.id) : [];
    this.events.set(s.id, ev); s.seq = ev.length; return ev;
  }
  /** From here on the chat lives in Jump Code. The original stays as it is. */
  async adopt(s) {
    if (!s.src || s.src.copied) return;
    const ev = await this.load(s); for (const e of ev) { e.acc ||= s.acc; store.appendEvent(s.id, e); }
    s.src.copied = true; s.lastAcc = s.acc;
    if (!fs.existsSync(s.cwd)) { s.cwd = store.p('workspaces', s.id, 'files'); fs.mkdirSync(s.cwd, { recursive: true }); }
    this.save('sessions');
  }

  async open(id) {
    const s = this.get(id), run = this.runs.get(id); await this.load(s);
    if (s.unread) this.touch(s, { unread: false });
    return { session: { ...s, queue: run?.queue || [] }, events: this.list(s), live: run ? [...run.live].map(([lid, l]) => ({ id: lid, ...l })) : [], asks: run ? [...run.asks].map(([aid, a]) => ({ id: aid, ...a.req })) : [], status: run?.status, commands: this.commands.get(id) || [] };
  }
  names() { return Object.fromEntries(this.accounts.map(a => [a.id, a.name])); }
  upsert(s, ev) {
    const all = this.list(s), i = all.findIndex(e => e.id === ev.id), old = all[i];
    const e = { ...old, ...ev, id: ev.id || randomUUID(), seq: old && ev.type !== 'todo' ? old.seq : ++s.seq, ts: old?.ts || Date.now() };
    if (i >= 0) all[i] = e; else all.push(e);
    store.appendEvent(s.id, e);
    if (e.type === 'tool' && e.kind === 'edit' && e.status === 'done') for (const d of e.diff || []) { const f = path.resolve(s.cwd, d.path); if (!s.files.includes(f)) s.files.push(f); }
    this.emit('ui', 'event', { sid: s.id, ev: e }); this.protocolSoon(s);
    return e;
  }
  protocolFile(s) { return store.p('workspaces', s.id, 'PROTOCOL.md'); }
  protocolSoon(s) { if (s._pt) return; Object.defineProperty(s, '_pt', { value: setTimeout(() => { delete s._pt; this.writeProtocol(s); }, 500), enumerable: false, configurable: true }); }
  async protocol(id) { const s = this.get(id); await this.load(s); return handoff.protocol(s, this.list(s), this.names()); }
  writeProtocol(s) { if (!this.sessions.has(s.id)) return; try { fs.mkdirSync(path.dirname(this.protocolFile(s)), { recursive: true }); fs.writeFileSync(this.protocolFile(s), handoff.protocol(s, this.list(s), this.names())); } catch {} }
  recover(s) {
    s.stop = { reason: 'crash', ts: Date.now(), name: this.account(s.acc)?.name }; s.state = 'idle'; this.closeTools(s); this.save('sessions');
  }
  closeTools(s) { for (const e of this.list(s)) if (e.type === 'tool' && e.status === 'running') this.upsert(s, { id: e.id, type: 'tool', status: 'stopped' }); }

  // ---------- Messages ----------
  async send(id, m) {
    const s = this.get(id); await this.adopt(s); const run = this.runs.get(id);
    if (run) { const q = { qid: randomUUID(), text: m.text, attachments: m.attachments || [] }; run.queue.push(q); this.touch(s, {}); return m.now ? this.sendNow(id, q.qid) : undefined; }
    if (!s.named && !this.list(s).length) s.title = m.text.trim().split('\n')[0].slice(0, 60) || t('New session');
    if (s.state === 'waiting') this.touch(s, { state: 'idle', waitUntil: null, pending: null });
    const ev = this.upsert(s, { type: 'user', text: m.text, attachments: m.attachments?.length ? m.attachments : undefined });
    this.turn(s, ev).catch(e => this.fail(s, e));
  }
  /** The AI pauses, reads this message and goes on with it. The rest of the queue stays behind it. */
  sendNow(id, qid) {
    const run = this.runs.get(id), q = run?.queue.find(x => x.qid === qid); if (!q) return;
    run.queue = [q, ...run.queue.filter(x => x !== q)]; this.touch(this.get(id), {}); this.interrupt(id, true);
  }
  unqueue(id, qid) { const r = this.runs.get(id); if (r) { r.queue = r.queue.filter(q => q.qid !== qid); this.touch(this.get(id), {}); } }
  /** Continue after a stop, a crash or a wait. */
  resume(id) { const s = this.get(id); if (this.runs.has(id)) return; const input = [...this.list(s)].reverse().find(e => e.type === 'user'); this.turn(s, input, 'resume').catch(e => this.fail(s, e)); }
  fail(s, e) { this.runs.delete(s.id); this.upsert(s, { type: 'notice', level: 'error', text: e.message }); this.touch(s, { state: 'error', updated: Date.now() }); this.night.settle(s, 'error'); }

  async turn(s, input, why = null) {
    const run = { asks: new Map(), live: new Map(), queue: [], started: Date.now(), stopped: false };
    this.runs.set(s.id, run);
    this.touch(s, { state: 'running', updated: Date.now(), waitUntil: null, pending: null, runningSince: run.started });
    // Changes to the team apply from the next message on. A new message starts from the first step, everything else continues where it stopped.
    run.duo = s.duo?.on && s.kind !== 'chat' ? structuredClone(s.duo) : null; run.stepAt = run.started;
    if (run.duo) { for (const k of ['plan', 'check']) if (!this.account(run.duo[k]?.acc)) run.duo[k] = null; if (!run.duo.plan && !run.duo.check) run.duo = null; } // removed accounts leave the team, as the interface shows it
    if (!run.duo) s.step = null; else if (!why || !s.step || (s.step.at !== 'build' && !run.duo[s.step.at])) s.step = duo.first(run.duo);
    run.fresh = !!s.step && !s.step.shown; // a step that had to wait before it began still needs its card
    const tried = new Set(), lost = new Set(), step = await this.before(s, input, run);
    let end = null, lastError = '', resumed = why === 'resume'; if (resumed) why = null;
    while (!end) {
      const role = this.role(s);
      let acc = this.account(role ? run.as ||= role.acc : s.acc);
      if (run.stopped) { s.stop = { reason: run.now ? 'now' : 'user', ts: Date.now(), name: acc?.name, acc: acc?.id }; this.upsert(s, { type: 'stop', reason: s.stop.reason, acc: acc?.id }); end = 'idle'; break; } // stopped before the AI began
      const blocked = !acc || acc.enabled === false || acc.loggedIn === false || tried.has(acc.id) || limits.limitedUntil(this.usage[acc.id], this.modelFor(s, acc));
      if (blocked) {
        const next = this.config.autoSwitch || !acc ? limits.nextAccount(this.pool(s), this.usage, { exclude: tried, strategy: this.config.strategy }) : null;
        if (!next) { end = this.pool(s).some(a => a.enabled !== false && a.loggedIn !== false) ? 'waiting' : 'nologin'; break; }
        why = acc?.loggedIn === false ? 'auth' : 'limit';
        if (role) run.as = next.id; else s.acc = next.id; acc = next;
      }
      if (run.fresh) { run.fresh = false; run.first = true; this.upsert(s, { type: 'duo', ...s.step, acc: acc.id, name: acc.name, provider: acc.provider, model: this.modelFor(s, acc) }); s.step.shown = true; }
      else if (s.lastAcc && s.lastAcc !== acc.id) {
        const from = this.account(s.lastAcc);
        this.upsert(s, { type: 'switch', from: s.lastAcc, to: acc.id, fromName: from?.name || 'AI', toName: acc.name, fromProvider: from?.provider, toProvider: acc.provider, reason: why || 'manual' });
        if (why) this.emit('ui', 'switched', { sid: s.id, title: s.title, from: from && PUBLIC(from), to: PUBLIC(acc), reason: why });
      }
      s.lastAcc = acc.id; run.acc = acc.id; this.touch(s, {});
      const r = await this.attempt(s, run, acc, input, why, resumed).catch(e => ({ error: e.message, missing: e.code === 'NOCLI' }));
      for (const [id, l] of run.live) if (l.kind === 'text' && l.text.trim()) this.upsert(s, { id, type: 'text', text: l.text, partial: true, acc: acc.id });
      run.live.clear(); run.first = false; this.closeTools(s); if (!r.limit && !r.lostThread && !r.auth && !r.missing) s.rewound = null;
      const mark = reason => { s.stop = { reason, ts: Date.now(), name: acc.name, acc: acc.id }; if (reason !== 'done') this.upsert(s, { type: 'stop', reason, acc: acc.id, detail: reason === 'error' ? r.error : undefined }); };
      if (run.stopped || r.interrupted) { mark(run.now ? 'now' : 'user'); end = 'idle'; if (run.now && s.threads[acc.id]) s.threads[acc.id].seq = s.seq; } // it knows its own half answer
      else if (r.lostThread && !lost.has(acc.id)) { lost.add(acc.id); this.hide(s.threads[acc.id]?.id); delete s.threads[acc.id]; }
      else if (r.limit) {
        mark('limit'); tried.add(acc.id); why = 'limit';
        await this.refresh(acc).catch(() => {});
        const u = this.usage[acc.id] ||= { windows: [] }, known = limits.limitedUntil({ windows: u.windows }, this.modelFor(s, acc));
        u.limited = { until: r.limit.until || known || Date.now() + 30 * 60000, scope: r.limit.scope || null };
        this.save('usage'); this.pushAccounts();
      } else if (r.auth || r.missing) { mark(r.missing ? 'error' : 'auth'); tried.add(acc.id); why = 'auth'; lastError = `${acc.name}: ${r.error || ''}`; if (r.auth) acc.loggedIn = false; acc.error = r.error; this.pushAccounts(); }
      else if (r.error) { mark('error'); end = 'error'; }
      else {
        s.stop = { reason: 'done', ts: Date.now(), name: acc.name, acc: acc.id }; end = 'idle';
        this.upsert(s, { type: 'turn', ms: Date.now() - run.stepAt, tokens: r.tokens, acc: acc.id });
        if (!['claude', 'codex'].includes(acc.provider)) this.tokens.record(acc.id, r.tokens);
        if (s.threads[acc.id]) s.threads[acc.id].seq = s.seq;
        if (run.duo) {
          const done = s.step, card = this.list(s).findLast(e => e.type === 'duo');
          if (done.at === 'check' && run.mark) this.upsert(s, { id: card.id, type: 'duo', verdict: run.mark === 'FIX' ? 'fix' : 'ok' });
          s.step = duo.next(run.duo, done, run.mark, this.list(s).some(e => e.seq > card.seq && e.type === 'tool' && !LOOKING.includes(e.kind)));
          if (s.step) { end = null; why = null; resumed = false; tried.clear(); Object.assign(run, { fresh: true, as: null, mark: null, stepAt: Date.now() }); }
          else s.lastAcc = s.acc;
        }
        const fresh = this.refresh(acc).catch(() => {}); run.note = () => fresh.then(() => this.maybeNote(s, acc));
      }
    }
    run.ending = true; await this.after(s, input, step);
    if (end === 'waiting' && run.stopped && !run.now) { end = 'idle'; s.stop = { ...s.stop, reason: 'user' }; }
    const queue = run.queue, halted = end === 'idle' && s.stop?.reason === 'user'; this.runs.delete(s.id);
    if (!this.sessions.has(s.id)) return;
    const patch = { state: end, updated: Date.now(), unread: true, runningSince: null };
    if (end === 'waiting') {
      const free = this.pool(s).filter(a => a.enabled !== false && a.loggedIn !== false).map(a => limits.limitedUntil(this.usage[a.id], a.model)).filter(Boolean);
      Object.assign(patch, { waitUntil: free.length ? Math.min(...free) : Date.now() + 15 * 60000, pending: input?.id || true, heldQueue: [...(s.heldQueue || []), ...queue] });
    } else if (end === 'nologin') { patch.state = 'error'; this.upsert(s, { type: 'notice', level: 'error', text: t('No signed-in account available. Please connect one in the settings.') + (lastError ? '\n' + lastError.slice(0, 500) : '') }); }
    this.touch(s, patch); this.writeProtocol(s);
    const held = s.heldQueue || [], next = end === 'waiting' ? [] : run.now ? [...queue.slice(0, 1), ...held, ...queue.slice(1)] : [...held, ...queue];
    if (patch.state !== 'idle' || (s.stop?.reason === 'done' && !next.length && !run.stopped)) {
      this.emit('ui', 'finished', { sid: s.id, title: s.title, state: patch.state, waitUntil: patch.waitUntil });
    }
    if (end !== 'waiting') s.heldQueue = null;
    if (!next.length || patch.state !== 'idle' || halted) this.night.settle(s, patch.state, { stopped: halted, login: end === 'nologin' });
    if (next.length && end === 'idle') { await this.send(s.id, next[0]); const r2 = this.runs.get(s.id); if (r2) { r2.queue.push(...next.slice(1).map(q => ({ qid: randomUUID(), ...q }))); this.touch(s, {}); } }
    run.note?.();
  }
  /** In a battle a limit must not bring the other AI in, only another account of the same one. */
  pool(s) { const p = s.battle && !s.battle.picked && s.battle.provider; return p ? this.accounts.filter(a => a.provider === p) : this.accounts; }

  // ---------- Rewind ----------
  /** Is an AI at work in this folder, above it or below it? */
  busyIn(dir) { const x = path.resolve(dir).toLowerCase() + path.sep; return [...this.runs.keys()].some(id => { const s = this.sessions.get(id); if (!s) return false; const y = path.resolve(s.cwd).toLowerCase() + path.sep; return x.startsWith(y) || y.startsWith(x); }); }
  /** Notes the state of the files before an AI starts, and after() the state it leaves. */
  async before(s, input, run) {
    if (!input || !this.config.rewind || s.kind === 'chat' || s.noRewind) return null;
    const slow = setTimeout(() => { run.status = t('Noting the state of your files'); this.emit('ui', 'status', { sid: s.id, text: run.status }); }, 1200);
    try { const step = { t: Date.now(), b: await Promise.race([rewind.snapshot(rewind.idOf(s.cwd), s.cwd), new Promise(r => { run.halt = r; })]), a: null }; if (!step.b) return null; this.steps(s, input, step); return step; }
    catch (e) { if (e.code === 'BIG') s.noRewind = true; return null; } finally { clearTimeout(slow); run.halt = null; if (run.status) { run.status = null; this.emit('ui', 'status', { sid: s.id, text: null }); } }
  }
  async after(s, input, step) { if (!step || !this.sessions.has(s.id)) return; const repo = rewind.idOf(s.cwd); step.a = await rewind.snapshot(repo, s.cwd).catch(() => null); if (step.a) { const first = this.list(s).find(e => e.type === 'user' && e.snaps?.length && e.seq > (s.rewindFrom || 0))?.snaps[0]?.b || step.b; s.changed = await rewind.changed(repo, s.cwd, first, step.a).catch(() => undefined); } if (this.sessions.has(s.id)) this.steps(s, input, step); }
  steps(s, input, step) { const e = this.list(s).find(x => x.id === input.id); if (e) this.upsert(s, { id: e.id, type: 'user', snaps: [...(e.snaps || []).filter(x => x.t !== step.t), { ...step }] }); }
  rewindSteps(s, id) {
    const repo = rewind.idOf(s.cwd), ev = this.list(s), from = ev.find(e => e.id === id); if (!from?.snaps?.length || from.seq <= (s.rewindFrom || 0) || !rewind.has(repo)) throw new Error(t('The earlier state of these files is no longer there.'));
    const own = ev.filter(e => e.type === 'rewind' && e.repo === repo && e.seq > (s.rewindFrom || 0)), steps = [...ev.filter(e => e.type === 'user' && e.seq >= from.seq).flatMap(e => e.snaps || []), ...own.flatMap(e => [{ t: e.ts, b: e.before, a: e.after }, ...(e.undos || [])])].filter(x => x.t >= from.snaps[0].t).sort((x, y) => x.t - y.t);
    const rel = p => path.relative(s.cwd, path.resolve(s.cwd, p)).replace(/\\/g, '/').toLowerCase(), edited = new Set([...ev.filter(e => e.seq > from.seq && e.type === 'tool' && e.kind === 'edit' && e.status === 'done').flatMap(e => (e.diff || []).map(d => rel(d.path))), ...own.flatMap(e => e.paths.map(p => p.toLowerCase()))]);
    return { steps, edited };
  }
  free(s) { if (this.busyIn(s.cwd)) throw new Error(t('Wait until the AI is finished.')); }
  async rewindPlan(sid, id) { const s = this.get(sid); this.free(s); const { steps, edited } = this.rewindSteps(s, id); return (await rewind.plan(rewind.idOf(s.cwd), s.cwd, steps, edited)).files; }
  async rewind(sid, id, paths) {
    const s = this.get(sid), ok = new Set((await this.rewindPlan(sid, id)).filter(f => f.state !== 'mine').map(f => f.path)); this.free(s);
    const repo = rewind.idOf(s.cwd), r = await rewind.go(repo, s.cwd, this.rewindSteps(s, id).steps[0].b, paths.filter(p => ok.has(p)));
    this.upsert(s, { type: 'rewind', what: 'files', repo, paths: r.moved, kept: r.failed, before: r.before, after: r.after }); this.tell(s, r.moved); this.touch(s, { updated: Date.now() });
  }
  async rewindUndo(sid, id) {
    const s = this.get(sid), e = this.list(s).find(x => x.id === id); this.free(s); if (!e || e.undone || !rewind.has(e.repo)) throw new Error(t('The earlier state of these files is no longer there.'));
    const t0 = Date.now(), r = await rewind.undo(e.repo, s.cwd, e);
    if (!r.moved.length && r.failed.length) throw new Error(t('These files could not be changed. Another program may have them open.'));
    this.upsert(s, { id, type: 'rewind', undone: !r.failed.length, undos: [...(e.undos || []), { t: t0, b: r.before, a: r.after }], kept: [...r.kept, ...r.failed] }); this.tell(s, r.moved); this.touch(s, {});
  }
  /** The next message tells the AI which files were put back. */
  tell(s, paths) { s.rewound = [...new Set([...(s.rewound || []), ...paths])]; }
  async wrapped(year) { return wrapped.wrapped(await this.tokenReport(), [...this.sessions.values()].filter(s => !s.src || s.src.copied), s => this.events.get(s.id) || wrapped.read(s), year); }

  /** Duo mode: account, model and level of the running step, unless it is the builder, who uses the normal choice of the session. */
  role(s) { const team = this.runs.get(s.id)?.duo; return team && s.step && s.step.at !== 'build' ? team[s.step.at] : null; }
  modelFor(s, a) { const r = this.role(s); return (r?.acc === a.id ? r.model : s.models[a.id]) ?? a.model ?? null; }
  modelInfo(s, a) { const id = this.modelFor(s, a) || a.models?.find(m => m.isDefault)?.id || 'default'; return a.models?.find(x => x.id === id); }
  /** Ultracode is a switch of Claude Code and needs a model with the level xhigh. */
  ultraFor(s, a) { return !!s.ultra && !this.role(s) && s.kind !== 'chat' && a.provider === 'claude' && !!this.modelInfo(s, a)?.efforts?.includes('xhigh'); }
  effortFor(s, a) {
    const r = this.role(s), want = (r?.acc === a.id ? r.effort : s.efforts[a.id]) ?? a.effort ?? null, m = this.modelInfo(s, a);
    return want && (!m || m.efforts?.includes(want)) ? want : null;
  }
  system(s) {
    const project = this.projects.find(p => p.id === s.project);
    return handoff.WRITE_ALONG + (project?.instructions ? '\n\nInstructions for this project:\n' + project.instructions : '');
  }
  pcServer(s) {
    if (!this.config.pc || s.kind === 'chat') return null;
    return { command: process.execPath, args: [path.join(__dirname, '..', 'pc', 'server.js').replace('app.asar' + path.sep, 'app.asar.unpacked' + path.sep)], env: { ELECTRON_RUN_AS_NODE: '1' } };
  }
  job(s, acc, input, attachments) {
    const own = plugins.forAccount(acc), look = !!this.role(s); // planner and checker only look
    const std = s.duo && acc.provider !== 'claude' ? this.modelInfo(s, acc) : null; // steps can share a thread that remembers the model and effort of the step before
    return { look, session: s, thread: s.threads[acc.id] || {}, cwd: s.cwd, input, attachments, model: this.modelFor(s, acc) ?? std?.id ?? null, effort: this.effortFor(s, acc) ?? std?.effort ?? null, ultra: this.ultraFor(s, acc), mode: s.kind === 'chat' && !['claude', 'codex'].includes(acc.provider) ? 'plan' : s.kind === 'chat' ? 'ask' : look ? (acc.provider !== 'claude' ? 'plan' : s.mode === 'plan' ? 'ask' : s.mode) : s.mode, system: this.system(s), plugins: s.kind === 'chat' ? [] : own.dirs, skillRoots: own.skillRoots, addDir: store.p('workspaces', s.id), pc: this.pcServer(s) };
  }
  /** "/plugin:skill text": Claude and Codex understand skills themselves, the others are pointed to the file. */
  useSkill(acc, text) {
    const x = skills.parse(text); if (!x) return { text };
    if (acc.provider === 'claude') return { text: x.skill.pluginId === 'my-skills' && !acc.dir ? text.replace('/my-skills:', '/') : text };
    if (acc.provider === 'codex') return { text: x.rest || `Use the skill ${x.skill.skill}.`, skill: x.skill };
    return { text: `Use the skill "${x.skill.skill}": read ${x.skill.file} and follow it.\n\n${x.rest}`.trim() };
  }
  async attempt(s, run, acc, input, why, resumed) {
    const all = this.list(s), th = s.threads[acc.id], { text: asked, skill } = input && s.step?.at === 'check' ? { text: input.text } : input ? this.useSkill(acc, input.text) : {};
    if (input) input = { ...input, text: asked };
    const known = th?.seq || 0;
    const unseen = all.some(e => e.seq > known && !['stop', 'notice', 'turn', 'duo', 'rewind'].includes(e.type));
    let text;
    if (th && known >= (input?.seq || 0) && !unseen) text = run.first && input ? 'The request was:\n\n' + input.text : 'Please continue exactly where you stopped.';
    else text = handoff.compose({ session: s, events: all, missed: all.filter(e => e.seq > known), input, reason: why || (resumed ? 'limit' : null), returning: !!known, names: this.names(), file: this.protocolFile(s) });
    if (run.duo) { const name = id => this.account(id)?.name || 'Another AI'; text += '\n\n' + duo.brief(run.duo, s.step, { plan: name(run.duo.plan?.acc), build: name(s.acc), check: name(run.duo.check?.acc) }); }
    if (s.rewound?.length) text = `[Jump Code] Since your last answer the user put these files back to an earlier state: ${s.rewound.slice(0, 40).join(', ')}. Read them again before you rely on them.\n\n` + text;
    const files = (input?.attachments || []).filter(a => !/^image\/(png|jpeg|gif|webp)$/.test(a.mime));
    if (files.length) text += '\n\nAttached files:\n' + files.map(a => '- ' + a.path).join('\n');
    this.writeProtocol(s); fs.mkdirSync(store.p('workspaces', s.id), { recursive: true });
    const cb = {
      thread: id => { if (s.threads[acc.id]?.id !== id) this.hide(s.threads[acc.id]?.id); s.threads[acc.id] = { id, seq: s.threads[acc.id]?.seq || 0 }; this.save('sessions'); },
      upsert: ev => {
        run.live.delete(ev.id); run.status = null;
        if (ev.type === 'text' && this.role(s)) { const x = duo.read(ev.text); if (x.mark) { run.mark = x.mark; ev = { ...ev, text: x.text.trim() ? x.text : t('Nothing to fix.') }; } }
        const e = this.upsert(s, { acc: acc.id, ...ev }); if (s.threads[acc.id]) s.threads[acc.id].seq = s.seq; return e; },
      delta: (id, kind, text) => { const l = run.live.get(id) || { kind, text: '', acc: acc.id }; l.text += text; run.live.set(id, l); this.emit('ui', 'delta', { sid: s.id, id, kind, text, acc: acc.id }); },
      status: text => { run.status = text; this.emit('ui', 'status', { sid: s.id, text }); },
      context: c => this.touch(s, { context: c }),
      model: m => { if (s.model !== m) this.touch(s, { model: m }); },
      mode: m => { if (!this.role(s)) this.touch(s, { mode: m }); },
      commands: c => { this.commands.set(s.id, c); acc.commands = c.slice(0, 400); this.emit('ui', 'commands', { sid: s.id, commands: c }); },
      windows: w => { if (!w) return; const x = (k, id, kind, label) => w[k] && { id, kind, label, used: Math.round(w[k].utilization * 100), resetsAt: w[k].resetsAt * 1000 }; this.setUsage(acc, { partial: true, windows: [x('five_hour', '5h', '5h', '5-hour limit'), x('seven_day', 'week', 'week', 'Weekly · all models')].filter(Boolean) }); },
      ask: req => run.stopped ? null : this.night.answer(s, req) !== undefined ? this.night.answer(s, req) : new Promise(resolve => {
        const id = randomUUID(); run.asks.set(id, { req, resolve });
        this.touch(s, { state: 'asking' }); this.emit('ui', 'ask', { sid: s.id, title: s.title, ask: { id, ...req } });
      }),
    };
    return this.provider(acc).run({ ...this.job(s, acc, text, input?.attachments), skill }, cb);
  }
  answer(sid, aid, a) {
    const s = this.get(sid), run = this.runs.get(sid), q = run?.asks.get(aid); if (!q) return;
    run.asks.delete(aid); this.emit('ui', 'answered', { sid, id: aid });
    if (!run.asks.size) this.touch(s, { state: 'running' });
    q.resolve(a);
  }
  /** now: only a pause, the next message follows at once. */
  interrupt(sid, now = false) {
    const s = this.sessions.get(sid), run = this.runs.get(sid);
    if (s?.state === 'waiting') { this.touch(s, { state: 'idle', waitUntil: null, pending: null }); return this.night.settle(s, 'idle', { stopped: true }); }
    if (!run) return;
    if (!now) { run.queue = []; s.heldQueue = null; this.touch(s, {}); } // what is sent from now on is meant for afterwards
    run.stopped = true; run.now = now; run.halt?.();
    for (const id of [...run.asks.keys()]) this.answer(sid, id, null);
    if (run.acc && !run.ending) this.provider(this.account(run.acc)).interrupt(sid);
  }
  stopAll() { this.halts = (this.halts || 0) + 1; this.night.stop(); for (const [id, r] of [...this.runs]) if (!r.stopped || r.now) this.interrupt(id); }

  /** Shortly before its limit the account writes a note itself. The protocol always exists regardless. */
  async maybeNote(s, acc) {
    const worst = Math.max(0, ...(this.usage[acc.id]?.windows || []).filter(w => !w.soft && !w.scope).map(w => w.used));
    if (!this.config.autoSwitch || worst < this.config.noteAt || worst >= 100 || this.accounts.length < 2) return;
    if (this.runs.has(s.id) || !this.sessions.has(s.id) || Date.now() - (s.aiNote?.ts || 0) < 10 * 60000) return;
    const run = { asks: new Map(), live: new Map(), queue: [], started: Date.now(), acc: acc.id, status: t('Writing a handover note') };
    this.runs.set(s.id, run); this.touch(s, { state: 'running' });
    let text = '';
    try {
      const nothing = () => {};
      await this.provider(acc).run(this.job(s, acc, handoff.NOTE_PROMPT), { thread: nothing, delta: nothing, status: nothing, context: nothing, mode: nothing, ask: async () => null, upsert: e => { if (e.type === 'text') text += e.text + '\n'; } });
    } catch {}
    this.runs.delete(s.id);
    if (text.trim()) { s.aiNote = { text: text.trim(), ts: Date.now(), acc: acc.id }; this.upsert(s, { type: 'notice', level: 'note', text: text.trim(), acc: acc.id }); if (s.threads[acc.id]) s.threads[acc.id].seq = s.seq; }
    this.touch(s, { state: 'idle' });
    for (const q of run.queue) await this.send(s.id, q);
  }

  // ---------- Clockwork ----------
  /** Fresh numbers for the usage page. */
  async tokenReport() {
    await Promise.all([this.tokens.scan(this.accounts), ...this.accounts.filter(a => a.provider === 'codex' && a.loggedIn !== false).map(a => this.provider(a).tokenUsage().then(r => this.tokens.setCodex(a.id, r), () => {}))]);
    return this.tokens.report(this.accounts);
  }
  tick() {
    const now = Date.now();
    if (now - (this.synced || 0) > 120000) { this.synced = now; this.syncChats().catch(() => {}); }
    for (const a of this.accounts) {
      if (a.enabled === false && a.checked) continue;
      const u = this.usage[a.id], due = (u?.windows || []).some(w => w.used > 0 && w.resetsAt && w.resetsAt + 4000 < now && (a.checked || 0) < now - 20000);
      if (due || now - (a.checked || 0) > POLL_MS) this.refresh(a).catch(() => {});
    }
    for (const s of this.sessions.values()) {
      if (s.state !== 'waiting' || this.runs.has(s.id) || !(this.config.autoResume || (this.night.d.on && this.night.current()?.sid === s.id))) continue;
      const r = s.duo?.on && s.step && s.duo[s.step.at], a = r && this.account(r.acc);
      if (a && !this.config.autoSwitch && (a.enabled === false || a.loggedIn === false || limits.limitedUntil(this.usage[a.id], r.model ?? a.model))) continue; // without switching, this step has to wait for its own account
      const next = limits.nextAccount(this.pool(s), this.usage, { strategy: this.config.strategy });
      if (next) { if (limits.limitedUntil(this.usage[s.acc], this.modelFor(s, this.account(s.acc) || next))) s.acc = next.id; this.turn(s, this.list(s).find(e => e.id === s.pending), 'limit').catch(e => this.fail(s, e)); }
    }
    for (const x of this.tasks) if (x.enabled && x.next && x.next <= now) this.runTask(x).catch(e => this.emit('ui', 'toast', { level: 'error', text: `${x.name}: ${e.message}` }));
  }

  // ---------- Scheduled tasks ----------
  static nextRun(t, now = Date.now()) {
    const [h, m] = (t.time || '09:00').split(':').map(Number), d = new Date(now);
    if (t.every === 'hourly') { d.setMinutes(m, 0, 0); if (+d <= now) d.setHours(d.getHours() + 1); return +d; }
    if (t.every === 'once') { const o = Date.parse(`${t.date}T${t.time}`); return o > now ? o : null; }
    d.setHours(h, m, 0, 0); if (+d <= now) d.setDate(d.getDate() + 1);
    if (t.every === 'weekdays') while ([0, 6].includes(d.getDay())) d.setDate(d.getDate() + 1);
    if (t.every === 'weekly') for (let i = 0; i < 6 && d.getDay() !== Number(t.day); i++) d.setDate(d.getDate() + 1);
    return +d;
  }
  saveTask(t) {
    const old = this.tasks.find(x => x.id === t.id), n = { ...old, ...t, id: old?.id || randomUUID().slice(0, 8) };
    n.next = n.enabled ? Engine.nextRun(n) : null; if (n.every === 'once' && !n.next) n.enabled = false;
    if (old) Object.assign(old, n); else this.tasks.push(n);
    this.save('tasks'); this.emit('ui', 'tasks', this.tasks);
  }
  removeTask(id) { this.tasks = this.tasks.filter(t => t.id !== id); this.save('tasks'); this.emit('ui', 'tasks', this.tasks); }
  async runTask(t) {
    t.last = Date.now(); t.next = t.every === 'once' ? null : Engine.nextRun(t); if (!t.next) t.enabled = false;
    this.save('tasks'); this.emit('ui', 'tasks', this.tasks);
    const s = await this.create({ cwd: t.folder || null, title: t.name, acc: t.acc || undefined, mode: t.mode || 'edits' });
    s.named = true; await this.send(s.id, { text: t.prompt }); return s.id;
  }
  saveProject(p) { const old = this.projects.find(x => x.id === p.id); if (old) Object.assign(old, p); else this.projects.push({ ...p, id: randomUUID().slice(0, 8), created: Date.now() }); this.save('projects'); this.emit('ui', 'projects', this.projects); }
  removeProject(id) { this.projects = this.projects.filter(p => p.id !== id); for (const s of this.sessions.values()) if (s.project === id) s.project = null; this.save('projects'); this.save('sessions'); this.emit('ui', 'projects', this.projects); }

  search(q) {
    q = q.trim().toLowerCase(); const out = [];
    for (const s of [...this.sessions.values()].sort((a, b) => b.updated - a.updated)) {
      if (!q || s.title.toLowerCase().includes(q)) { out.push({ id: s.id, title: s.title }); }
      else { const e = (this.events.get(s.id) || store.readEvents(s.id)).find(x => (x.type === 'text' || x.type === 'user') && x.text?.toLowerCase().includes(q)); if (e) { const i = e.text.toLowerCase().indexOf(q); out.push({ id: s.id, title: s.title, hit: e.text.slice(Math.max(0, i - 40), i + 90).replace(/\s+/g, ' ') }); } }
      if (out.length >= 40) break;
    }
    return out;
  }
}
module.exports = { Engine };
