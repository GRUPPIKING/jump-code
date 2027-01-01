// The phone's side of src/main/phone.js: every message is sealed with the key from pairing (AES-256-GCM).
const enc = new TextEncoder(), native = () => window.Capacitor?.isNativePlatform?.();
const b64 = u8 => { let s = ''; for (let i = 0; i < u8.length; i += 32768) s += String.fromCharCode(...u8.subarray(i, i + 32768)); return btoa(s); };
const un64 = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const sleep = ms => new Promise(r => setTimeout(r, ms));
export const fail = (code, text) => Object.assign(new Error(text || code), { code });

/** The native HTTP client, because a web page may not talk to an address in the home network. */
async function post(host, port, path, data, ms) {
  const url = `http://${host}:${port}/${path}`;
  if (!native()) { const r = await fetch(url, { method: 'POST', body: data, signal: AbortSignal.timeout(ms) }); return { status: r.status, data: await r.text() }; }
  return Capacitor.nativePromise('CapacitorHttp', 'request', { url, method: 'POST', headers: { 'Content-Type': 'text/plain' }, data, responseType: 'text', connectTimeout: 4000, readTimeout: ms });
}

/** Reads the text of the QR code. */
export function parse(text) {
  let u; try { u = new URL(text.trim()); } catch { throw fail('code'); }
  const g = k => u.searchParams.get(k) || '', c = { id: g('i'), key: g('k'), port: Number(g('p')), hosts: g('h').split(',').filter(Boolean) };
  if (u.protocol !== 'jumpcode:' || !c.id || un64(c.key).length !== 32 || !c.port || !c.hosts.length) throw fail('code');
  return c;
}

export class Link {
  /** pc: { id, key, port, hosts, name }. on(type, data) receives everything the PC reports. */
  constructor(pc, { on, saved = () => {} }) { Object.assign(this, { pc, on, saved, session: null, q: 0, next: null, hold: 0, queue: [], snap: {}, opened: new Set(), online: null }); }

  async raw(host, m, ms = 60000) {
    this.key ||= await crypto.subtle.importKey('raw', un64(this.pc.key), 'AES-GCM', false, ['encrypt', 'decrypt']);
    const iv = crypto.getRandomValues(new Uint8Array(12)), { id, port } = this.pc;
    const box = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode('jc1>' + id) }, this.key, enc.encode(JSON.stringify(m))));
    const all = new Uint8Array(12 + box.length); all.set(iv); all.set(box, 12);
    const r = await post(host, port, id, b64(all), ms); if (r.status === 403) throw fail('unknown'); if (r.status !== 200) throw fail('offline');
    const back = un64(r.data), plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: back.subarray(0, 12), additionalData: enc.encode('jc1<' + b64(iv)) }, this.key, back.subarray(12));
    return new Response(new Blob([plain]).stream().pipeThrough(new DecompressionStream('gzip'))).json();
  }
  /** Tries all known addresses at once. The first one that proves it has the key wins. */
  async hello(name) {
    try { const [host, value] = await Promise.any(this.pc.hosts.map(async host => { const r = await this.raw(host, { m: 'hello', a: [{ name }] }, 6000); return [host, r.value]; })); this.host = host; return value; }
    catch (e) { throw e.errors?.some(x => x.code === 'unknown') ? fail('unknown') : fail('offline'); }
  }
  /** Turns the one-time code into a key of this phone. */
  static async pair(code, name, opts) {
    const once = new Link(code, opts), { device } = await once.hello(name), l = new Link({ ...code, ...device, hosts: [once.host, ...code.hosts.filter(h => h !== once.host)] }, opts);
    await l.connect(); return l;
  }
  connect() {
    return this.joining ||= (async () => {
      const h = await this.hello(); this.session = h.session; this.q = 0;
      this.pc = { ...this.pc, name: h.pc, hosts: [...new Set([this.host, ...h.hosts, ...this.pc.hosts])].slice(0, 8) }; this.saved(this.pc); if (this.online === false) this.wake?.(); this.state(true); // listen() may be in its pause
    })().finally(() => { this.joining = null; });
  }
  async ask(m, a = []) {
    const i = b64(crypto.getRandomValues(new Uint8Array(9))); // stays the same when an answer gets lost and the question is asked again, so the PC does it once
    for (let n = 0; ; n++) {
      if (!this.session) await this.connect();
      const s = this.session, drop = () => { if (this.session === s) this.session = null; }; let r;
      try { r = await this.raw(this.host, { m, a, s, i, q: ++this.q }); } catch (e) { drop(); if (e.code !== 'unknown' && !n && m !== 'events') continue; throw ['unknown', 'offline'].includes(e.code) ? e : fail('offline'); }
      if (['session', 'repeat'].includes(r.code) && n < 2) { if (r.code === 'session') drop(); continue; } // session: the PC was restarted. repeat: the network sent the question twice.
      if (r.error) throw new Error(r.error);
      return r;
    }
  }
  async call(m, ...a) { return (await this.ask(m, a)).value; }
  /** An opened chat already contains everything up to its number. What comes later waits until the interface has it. */
  async open(id) { this.hold++; this.opened.add(id); try { const r = await this.ask('open', [id]); this.snap[id] = r.n; return r.value; } finally { setTimeout(() => { this.hold--; this.flush(); }); } }
  flush() { while (!this.hold && this.queue.length) { const [n, type, data] = this.queue.shift(); const sid = type === 'session' ? data.id : data?.sid; if (sid && n <= (this.snap[sid] || 0)) continue; this.on(type, data); } }

  async refresh() {
    const { value: s, n } = await this.ask('state'); this.next = n; this.queue = [];
    for (const k of ['accounts', 'sessions', 'projects', 'tasks', 'night']) if (s[k]) this.on(k, s[k]);
    for (const id of this.opened) this.on('changed', id);
    return s;
  }
  state(on, code) { if (this.online !== on || this.code !== code) { this.online = on; this.code = code; this.on('link', { online: on, code }); } }
  /** Asks the PC for news. It answers as soon as there is something, or after 25 seconds. */
  async listen() {
    let wait = 1000; this.live = true; const woken = () => new Promise(r => { this.wake = r; });
    while (this.live) {
      try {
        if (this.next === null) await this.refresh();
        // After a long sleep the connection may be dead without anybody noticing. wake() then starts a new question.
        const r = await Promise.race([this.call('events', this.next), woken()]); if (!r) continue;
        wait = 1000; this.state(true);
        if (r.gap) { await this.refresh(); continue; }
        r.list.forEach(([type, data], i) => this.queue.push([this.next + i + 1, type, data])); this.next = r.next; this.flush();
      } catch (e) { this.state(false, e.code); await Promise.race([sleep(wait), woken()]); wait = Math.min(wait * 2, 15000); }
    }
  }
  stop() { this.live = false; this.wake?.(); }
}
