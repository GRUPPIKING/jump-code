'use strict';
// Token counts per account and day. Claude: read from the transcripts on this PC. ChatGPT: official numbers from Codex.
// Everything else: counted by Jump Code. Days already counted are kept, even after Claude Code deletes old transcripts.
const fs = require('fs'), path = require('path');
const store = require('./store'), { lines, dirs, files, appNotes, PROJECTS } = require('./history'), { priceOf } = require('./prices');

const day = ts => { const d = new Date(ts); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
// [input, output, cache read, cache write, USD, tokens without a known price, and with Ponytail active: tokens, output, USD]
const FIELDS = 9, FORMAT = 2;
function parts(u, model, lazy) {
  const p = [u.input_tokens || 0, u.output_tokens || 0, u.cache_read_input_tokens || 0, u.cache_creation_input_tokens || 0], all = p[0] + p[1] + p[2] + p[3], usd = priceOf(model, u);
  return [...p, usd ?? 0, usd === null ? all : 0, ...(lazy && usd !== null ? [all, p[1], usd] : [0, 0, 0])];
}
const add = (to, d, p, sign = 1) => { const x = to[d] ||= Array(FIELDS).fill(0); p.forEach((v, i) => { x[i] += sign * v; }); };
/** Ponytail reports its mode through a hook, which Claude Code keeps in the transcript: true, false or undefined (says nothing about it). */
function ponytail(a) {
  const m = /^hook_/.test(a?.type) && /^PONYTAIL MODE (ACTIVE|CHANGED|OFF)/.exec([a.content].flat()[0] || ''); return m ? m[1] !== 'OFF' : undefined;
}

/** Adds what is new in one transcript. An answer spans several lines that repeat its usage, so the last one wins. */
async function count(file, state) {
  const size = fs.statSync(file).size;
  if (size < (state.offset || 0) || state.v !== FORMAT) Object.assign(state, { v: FORMAT, offset: 0, days: {}, recent: {}, lazy: false });
  if (size === state.offset) return false;
  const recent = new Map(Object.entries(state.recent || {})); state.days ||= {};
  state.offset = await lines(file, m => {
    if (m.type === 'attachment') { state.lazy = ponytail(m.attachment) ?? state.lazy; return; }
    const u = m.type === 'assistant' && m.message?.usage, id = m.message?.id; if (!u || !id) return;
    const d = day(m.timestamp), p = parts(u, m.message.model, state.lazy), old = recent.get(id);
    if (old) { add(state.days, old[0], old[1], -1); recent.delete(id); }
    add(state.days, d, p); recent.set(id, [d, p]);
  }, state.offset || 0);
  state.recent = Object.fromEntries([...recent].slice(-60));
  return true;
}

class Tokens {
  constructor() { this.data = store.load('tokens.json', { files: {}, own: {}, codex: {} }); }
  save() { store.saveSoon('tokens.json', () => this.data); }
  record(acc, tokens) { if (tokens > 0) { const o = this.data.own[acc] ||= {}, d = day(Date.now()); o[d] = (o[d] || 0) + tokens; this.save(); } }

  /** engine gives the accounts; roots are the transcript folders with their owner (null = shared by the Claude app). */
  async scan(accounts) {
    if (this.busy) return this.busy;
    return this.busy = (async () => {
      const notes = appNotes(), byMail = new Map(accounts.filter(a => a.provider === 'claude' && a.email).map(a => [a.email.toLowerCase(), a.id])), std = accounts.find(a => a.provider === 'claude' && !a.dir)?.id;
      const jobs = accounts.filter(a => a.provider === 'claude' && a.dir).map(a => [path.join(a.dir, 'projects'), a.id]); jobs.push([PROJECTS, null]);
      for (const [root, owner] of jobs) for (const d of dirs(root)) {
        const list = files(d).map(f => [f, path.basename(f, '.jsonl')]);
        for (const s of dirs(d)) for (const f of files(path.join(s, 'subagents'))) list.push([f, path.basename(s)]);
        for (const [f, sid] of list) {
          const st = this.data.files[f] ||= {}, mail = notes.get(sid)?.email?.toLowerCase();
          st.acc = owner || byMail.get(mail) || (mail ? '@' + mail : std) || '@other';
          try { if (await count(f, st)) this.save(); } catch {}
        }
      }
    })().finally(() => { this.busy = null; });
  }
  setCodex(id, r) { this.data.codex[id] = { days: Object.fromEntries((r.dailyUsageBuckets || []).map(b => [b.startDate, Number(b.tokens)])), total: Number(r.summary?.lifetimeTokens || 0) }; this.save(); }

  /** → [{ id, name, provider, days: { 'YYYY-MM-DD': total }, split: { day: see parts() }, total }] */
  report(accounts) {
    const out = new Map(), row = id => { if (!out.has(id)) { const a = accounts.find(x => x.id === id); out.set(id, { id, name: a?.name || id.replace(/^@/, ''), provider: a?.provider || 'claude', slot: a?.slot, days: {}, split: null, total: 0 }); } return out.get(id); };
    for (const a of accounts) row(a.id);
    for (const f of Object.values(this.data.files)) { if (!f.acc) continue; const r = row(f.acc); r.split ||= {}; for (const [d, p] of Object.entries(f.days || {})) add(r.split, d, p.length < FIELDS ? [...p, 0, p[0] + p[1] + p[2] + p[3]] : p); }
    for (const r of out.values()) if (r.split) for (const [d, p] of Object.entries(r.split)) r.days[d] = p[0] + p[1] + p[2] + p[3];
    for (const [id, c] of Object.entries(this.data.codex)) if (accounts.some(a => a.id === id)) { const r = row(id); r.days = { ...c.days }; r.total = c.total; r.official = true; }
    for (const [id, o] of Object.entries(this.data.own)) if (accounts.some(a => a.id === id)) { const r = row(id); for (const [d, n] of Object.entries(o)) r.days[d] = (r.days[d] || 0) + n; }
    for (const r of out.values()) r.total = Math.max(r.total, Object.values(r.days).reduce((a, b) => a + b, 0));
    return [...out.values()].filter(r => r.total || accounts.some(a => a.id === r.id));
  }
}
module.exports = { Tokens, count, day };
