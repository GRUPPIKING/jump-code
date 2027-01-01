'use strict';
// Connects Jump Code Mobile with this PC. Off by default. There is no server in between: the phone talks to the PC in the
// same network or through the user's own VPN. Every message is sealed with AES-256-GCM. The first key travels in the QR code
// and works once, the phone then gets its own key. Without a known key the server answers nothing but 403.
const http = require('http'), os = require('os'), path = require('path'), zlib = require('zlib'), { randomBytes, createCipheriv, createDecipheriv } = require('crypto');
const store = require('./store'), { t } = require('./i18n');

const PORT = 47600, MAX_BODY = 12e6, MAX_HELD = 4e7, MAX_LOG = 8e6, WAIT_MS = 25000, PAIR_MS = 10 * 60000, IDLE_MS = 2 * 60000;
/** What a phone may do. Accounts, sign-ins, plugins, settings, terminals and dialogs of the PC are deliberately missing. */
const ALLOWED = new Set(['state', 'create', 'send', 'open', 'update', 'remove', 'answer', 'interrupt', 'stopAll', 'resume', 'unqueue', 'sendNow', 'rewindPlan', 'rewind', 'rewindUndo', 'battle', 'battlePick', 'nightSave', 'nightRemove', 'nightOrder', 'nightMode', 'nightClear', 'nightStart', 'nightStop', 'wrapped', 'protocol', 'search', 'refresh', 'tokens', 'skills', 'skillRead', 'saveProject', 'removeProject', 'saveTask', 'removeTask', 'runTask', 'files', 'folderFiles', 'tree', 'read', 'git', 'gitDiff', 'library', 'thumb', 'paste', 'trust']);
/** What must not happen twice if the answer got lost on the way and the phone asks again. */
const ONCE = new Set(['create', 'send', 'answer', 'paste', 'saveProject', 'saveTask', 'runTask', 'rewind', 'rewindUndo', 'battle', 'battlePick', 'nightSave']);
const EVENTS = new Set(['accounts', 'sessions', 'changed', 'projects', 'tasks', 'session', 'removed', 'event', 'delta', 'status', 'commands', 'ask', 'answered', 'finished', 'switched', 'reset', 'toast', 'night', 'nightDone']);

const id = n => randomBytes(n).toString('base64url');
function seal(key, aad, data) {
  const iv = randomBytes(12), c = createCipheriv('aes-256-gcm', key, iv).setAAD(Buffer.from(aad));
  return Buffer.concat([iv, c.update(data), c.final(), c.getAuthTag()]);
}
function unseal(key, aad, box) {
  if (box.length < 29) throw new Error('short');
  const d = createDecipheriv('aes-256-gcm', key, box.subarray(0, 12), { authTagLength: 16 }).setAAD(Buffer.from(aad)).setAuthTag(box.subarray(-16));
  return Buffer.concat([d.update(box.subarray(12, -16)), d.final()]);
}
/** Addresses where the phone can find this PC: home network first, then VPN addresses such as Tailscale, then its name. */
function hosts() {
  const ips = Object.entries(os.networkInterfaces()).filter(([n]) => !/vEthernet|VirtualBox|VMware|WSL|Docker/i.test(n)).flatMap(([, l]) => l).filter(a => a.family === 'IPv4' && !a.internal && !a.address.startsWith('169.254.')).map(a => a.address);
  const vpn = ip => /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(ip), name = os.hostname().toLowerCase();
  return [...ips.sort((a, b) => vpn(a) - vpn(b)), ...(/^[a-z0-9-]+$/.test(name) ? [name + '.local', name] : [])];
}

class Phone {
  /** api: the same functions the window uses. notify: tells the window that the list of phones changed. */
  constructor({ engine, api, notify, port = PORT, host = process.env.JUMPCODE_PHONE_HOST }) { // host: only for tests, normally all networks
    Object.assign(this, { engine, api, notify, port, host, sessions: new Map(), pending: null, error: null, n: Date.now(), log: [], size: 0, waiting: new Set(), last: 0, held: 0, done: new Map() });
    this.devices = store.load('phones.json', []);
    // The numbers of events start at the current time, so they never repeat after a restart.
    engine.on('ui', (type, data) => this.push(type, data));
  }
  save() { store.save('phones.json', this.devices); this.notify(this.info()); }
  key(d) { return Buffer.from(this.engine.crypt.open(d.keyEnc), 'base64url'); }
  info() { return { on: !!this.server, error: this.error, phones: this.devices.map(({ keyEnc, ...d }) => d) }; }

  start() {
    if (this.server) return Promise.resolve();
    this.error = null;
    return new Promise(done => {
      // Short time limits and a limit per address, so a stranger in the same network cannot keep the phone out with silent connections.
      const s = this.server = http.createServer({ headersTimeout: 8000, requestTimeout: 60000, connectionsCheckingInterval: 4000 }, (q, r) => this.handle(q, r).catch(() => r.destroy())), from = new Map(); s.maxConnections = 400;
      s.on('connection', c => { const a = c.remoteAddress, n = (from.get(a) || 0) + 1; from.set(a, n); c.once('close', () => { const k = from.get(a) - 1; k ? from.set(a, k) : from.delete(a); }); if (n > 40) c.destroy(); });
      s.once('error', e => { this.server = null; this.error = e.code === 'EADDRINUSE' ? t`Port ${this.port} is already in use by another program.` : e.message; this.notify(this.info()); done(); });
      s.listen(this.port, this.host, () => { this.port = s.address().port; this.notify(this.info()); done(); });
    });
  }
  stop() { this.pending = null; this.sessions.clear(); this.n++; this.log = []; this.size = 0; /* what happens from now on is a gap */ this.wake(); this.server?.close(); this.server?.closeAllConnections(); this.server = null; this.error = null; this.notify(this.info()); }
  /** Text for the QR code. A new one makes the old one worthless. */
  pair() {
    if (!this.server) throw new Error(this.error || t('Turn on the connection first.'));
    this.pending = { id: id(9), key: randomBytes(32), until: Date.now() + PAIR_MS };
    return `jumpcode://pair?h=${hosts().join(',')}&p=${this.port}&i=${this.pending.id}&k=${this.pending.key.toString('base64url')}`;
  }
  remove(did) { this.devices = this.devices.filter(d => d.id !== did); for (const [k, s] of this.sessions) if (s.device === did) this.sessions.delete(k); this.wake(); this.save(); }

  // ---------- Requests ----------
  async handle(q, r) {
    const no = () => { r.writeHead(403, { connection: 'close' }).end(); q.destroySoon?.(); };
    const did = q.url.slice(1), p = this.pending?.until > Date.now() ? this.pending : null, dev = this.devices.find(d => d.id === did) || (p?.made?.id === did ? p.made : null), pend = !dev && p?.id === did ? p : null;
    if (q.method !== 'POST' || (!dev && !pend) || Number(q.headers['content-length']) > MAX_BODY) return no();
    const parts = []; let size = 0; // everything that waits for its end together must not fill the memory either
    try { for await (const c of q) { size += c.length; this.held += c.length; if (size > MAX_BODY || this.held > MAX_HELD) return no(); parts.push(c); } } finally { this.held -= size; }
    const key = dev ? this.key(dev) : pend.key; let box, m;
    try { box = Buffer.from(Buffer.concat(parts).toString('latin1'), 'base64'); m = JSON.parse(unseal(key, 'jc1>' + did, box), (k, v) => k === '__proto__' ? undefined : v); } catch { return no(); }
    let out; try { out = { value: await this.run(m, dev, pend) }; } catch (e) { out = { error: e.message || String(e), code: e.code }; }
    if (r.destroyed) return;
    // The answer is tied to the question, so nobody in the network can swap answers.
    const body = seal(key, 'jc1<' + box.subarray(0, 12).toString('base64'), zlib.gzipSync(JSON.stringify({ ...out, n: this.n }), { level: 4 }));
    r.writeHead(200, { 'content-type': 'text/plain' }).end(body.toString('base64'));
  }
  async run(m, dev, pend) {
    if (m.m === 'hello') return this.hello(m.a?.[0] || {}, dev, pend);
    const s = this.sessions.get(m.s);
    if (!dev || !s || s.device !== dev.id) throw Object.assign(new Error('New session needed'), { code: 'session' });
    // Every number counts once, so a recorded request cannot be sent again.
    if (!Number.isSafeInteger(m.q) || m.q <= s.floor || s.seen.has(m.q)) throw Object.assign(new Error('Repeated request'), { code: 'repeat' });
    s.seen.add(m.q); if (s.seen.size > 2000) { s.floor = Math.max(...s.seen) - 1000; for (const x of s.seen) if (x <= s.floor) s.seen.delete(x); }
    this.last = Date.now(); if (this.last - dev.seen > 60000) { dev.seen = this.last; this.save(); }
    const a = Array.isArray(m.a) ? m.a : [];
    if (m.m === 'events') return this.events(a[0], m.s);
    if (!ALLOWED.has(m.m)) throw new Error('Not allowed');
    if (!ONCE.has(m.m) || !m.i) return this.guard(m.m, a);
    const k = dev.id + m.i; if (this.done.has(k)) return this.done.get(k);
    const job = (async () => this.guard(m.m, a))(); this.done.set(k, job); if (this.done.size > 200) this.done.delete(this.done.keys().next().value);
    return job;
  }
  hello(h, dev, pend) {
    if (pend) {
      // Until the new key is used, the same code gives the same key, so a lost answer does not break pairing.
      const d = pend.made ||= { id: id(9), name: String(h.name || 'Phone').slice(0, 40), keyEnc: this.engine.crypt.seal(randomBytes(32).toString('base64url')), created: Date.now(), seen: Date.now() };
      return { device: { id: d.id, key: this.engine.crypt.open(d.keyEnc) } };
    }
    if (this.pending?.made === dev) { this.pending = null; this.devices.push(dev); this.save(); }
    // A recorded hello can be sent again, but its session stays unused. So unused ones go first and never push out the real phone.
    const mine = [...this.sessions].filter(([, s]) => s.device === dev.id); if (mine.length > 7) this.sessions.delete((mine.find(([, s]) => !s.seen.size) || mine[0])[0]);
    const sid = id(16); this.sessions.set(sid, { device: dev.id, floor: 0, seen: new Set() }); this.last = Date.now();
    return { session: sid, hosts: hosts(), pc: os.hostname() };
  }
  /** Pictures and attachments: only from trusted folders, from chats, and what the app itself has stored. */
  file(f) {
    const p = path.resolve(String(f)).toLowerCase(), all = [...this.engine.sessions.values()];
    if (![store.p('workspaces'), store.p('worktrees'), ...this.engine.config.trusted, ...all.map(s => s.cwd)].some(r => r && p.startsWith(path.resolve(r).toLowerCase().replace(/\\?$/, '\\'))) && !all.some(s => s.files?.includes(f))) throw new Error('Not allowed');
  }
  /** New work can only start in folders that were trusted on the PC. Chats that are already on the PC can be continued where they are. */
  guard(m, a) {
    const known = f => !f || this.engine.config.trusted.includes(f), folder = f => { if (!known(f)) throw new Error(t('Open this folder once on your PC first.')); return f; };
    if (m === 'trust') return folder(a[0]);
    if (m === 'create' || m === 'battle') folder(a[0]?.cwd);
    if (m === 'nightSave') { if (this.engine.night.d.tasks.find(x => x.id === a[0]?.id)?.folder !== a[0]?.folder) folder(a[0]?.folder); }
    if (m === 'battle') for (const x of [a[0]?.attachments || []].flat()) this.file(x?.path);
    if (m === 'saveProject' && this.engine.projects.find(p => p.id === a[0]?.id)?.folder !== a[0]?.folder) folder(a[0]?.folder);
    if (m === 'saveTask' && 'folder' in (a[0] || {}) && this.engine.tasks.find(x => x.id === a[0].id)?.folder !== a[0].folder) folder(a[0].folder);
    if (m === 'thumb') this.file(a[0]);
    if (m === 'send') for (const x of [a[1]?.attachments || []].flat()) this.file(x?.path);
    if (m === 'paste') return this.api.paste(Buffer.from(String(a[0]), 'base64'), a[1]);
    if (m === 'state') { const s = this.api.state(); return { ...s, config: { ...s.config, hidden: [] } }; }
    return this.api[m](...a);
  }

  // ---------- Events ----------
  push(type, data) {
    if (!this.server || !EVENTS.has(type)) return;
    this.n++;
    if (Date.now() - this.last > IDLE_MS) { this.log = []; this.size = 0; return; } // nobody listens
    const line = JSON.stringify([type, data]); this.log.push(line); this.size += line.length;
    while (this.size > MAX_LOG) this.size -= this.log.shift().length;
    this.timer ||= setTimeout(() => this.wake(), 40); // several letters travel together
  }
  wake() { clearTimeout(this.timer); this.timer = null; for (const f of this.waiting) f(); }
  async events(since, sid) {
    const first = () => this.n - this.log.length, gap = () => !(since >= first() && since <= this.n);
    if (since === this.n) await new Promise(done => { const end = () => { clearTimeout(to); this.waiting.delete(end); done(); }, to = setTimeout(end, WAIT_MS); this.waiting.add(end); });
    if (!this.sessions.has(sid)) throw Object.assign(new Error('New session needed'), { code: 'session' });
    this.last = Date.now();
    return gap() ? { gap: true, next: this.n } : { next: this.n, list: this.log.slice(since - first()).map(x => JSON.parse(x)) };
  }
}
module.exports = { Phone, seal, unseal, hosts, ALLOWED };
