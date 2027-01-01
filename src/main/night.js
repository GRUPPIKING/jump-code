'use strict';
// Night shift: a list of tasks that is worked through one after the other. When every account is empty it waits like any other session.
const { randomUUID } = require('crypto');
const store = require('./store'), { t } = require('./i18n');

class Night {
  constructor(engine) { this.e = engine; this.d = { on: false, mode: 'edits', tasks: [], started: null, ended: null, ...store.load('night.json', {}) }; }
  push() { store.saveSoon('night.json', () => this.d); this.e.emit('ui', 'night', this.d); }
  current() { return this.d.tasks.find(x => x.state === 'running'); }
  save(x) {
    const old = this.d.tasks.find(y => y.id === x.id), text = String(x.text || '').trim(); if (!text) return;
    if (old) { if (old.state !== 'running') Object.assign(old, { text, folder: x.folder || null, acc: x.acc || null, state: 'todo', sid: null, report: null }); }
    else this.d.tasks.push({ id: randomUUID().slice(0, 8), text, folder: x.folder || null, acc: x.acc || null, state: 'todo' });
    this.push();
  }
  remove(id) { this.d.tasks = this.d.tasks.filter(x => x.id !== id || x.state === 'running'); this.push(); }
  order(ids) { this.d.tasks.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id)); this.push(); }
  clear() { this.d.tasks = this.d.tasks.filter(x => ['todo', 'running'].includes(x.state)); this.push(); }
  mode(m) { if (!this.d.on && ['edits', 'auto', 'full'].includes(m)) { this.d.mode = m; this.push(); } }
  start() { if (this.d.on || !this.d.tasks.some(x => x.state === 'todo')) return; Object.assign(this.d, { on: true, started: Date.now(), ended: null }); this.push(); return this.next(); }
  stop() { if (!this.d.on) return; Object.assign(this.d, { on: false, ended: Date.now() }); const x = this.current(); this.push(); if (x) this.e.interrupt(x.sid); if (x && this.e.sessions.get(x.sid)?.state !== 'running') this.end(x, 'stopped'); }
  /** After a restart of the app the task in progress goes on. */
  wake() { if (!this.d.on) return; const x = this.current(), s = x && this.e.sessions.get(x.sid); if (!x) return this.next(); if (!s) { this.end(x, 'error'); return this.next(); } if (s.state !== 'waiting') this.e.resume(s.id); }
  async next() {
    if (!this.d.on || this.current()) return;
    const x = this.d.tasks.find(y => y.state === 'todo');
    if (!x) { Object.assign(this.d, { on: false, ended: Date.now() }); this.push(); const run = this.d.tasks.filter(y => y.ended >= this.d.started); return this.e.emit('ui', 'nightDone', { done: run.filter(y => y.state === 'done').length, all: run.length }); }
    Object.assign(x, { state: 'running', begun: Date.now(), ended: null, report: null }); this.push();
    try {
      const s = await this.e.create({ cwd: x.folder, acc: x.acc && this.e.account(x.acc) ? x.acc : undefined, mode: this.d.mode });
      s.night = x.id; x.sid = s.id; this.push(); await this.e.send(s.id, { text: x.text });
    } catch (e) { this.end(x, 'error', e.message); return this.next(); }
  }
  end(x, state, text) {
    const s = this.e.sessions.get(x.sid), ev = s ? this.e.list(s) : [];
    const who = [...new Set(ev.filter(e => e.type === 'turn' || e.type === 'text').map(e => e.acc))].map(id => this.e.account(id)?.name).filter(Boolean);
    Object.assign(x, { state, ended: Date.now(), report: { text: text || (ev.findLast(e => e.type === 'text')?.text || '').slice(0, 1200), files: s?.changed ?? s?.files.length ?? 0, who } }); this.push();
  }
  /** The session of a task was deleted: the list goes on without it. */
  lost(s) { const x = this.d.tasks.find(y => y.sid === s.id && y.state === 'running'); if (x) { this.end(x, 'stopped'); setTimeout(() => this.next(), 300); } }
  /** Called when a session comes to rest. */
  settle(s, state, { stopped, login } = {}) {
    const x = this.d.tasks.find(y => y.id === s.night && y.sid === s.id && y.state === 'running'); if (!x || state === 'waiting') return;
    this.end(x, stopped ? 'stopped' : state === 'idle' ? 'done' : 'error', state === 'error' ? this.e.list(s).findLast(e => e.type === 'notice' || e.type === 'stop')?.[login ? 'text' : 'detail'] : undefined);
    if ((stopped && x.begun >= this.d.started) || login) { if (this.d.on) { Object.assign(this.d, { on: false, ended: Date.now() }); this.push(); } return; } // stopped by the user, or nobody is signed in: the rest waits
    setTimeout(() => this.next(), 300);
  }
  /** Nobody is there to answer. */
  answer(s, req) {
    if (!this.d.on || this.current()?.sid !== s.id) return undefined;
    return req.kind === 'question' ? null : req.kind === 'plan' ? { allow: true, mode: this.d.mode } : { allow: false, text: 'The user is asleep and cannot approve this. Do as much as possible without it and say at the end what is left to do.' };
  }
}
module.exports = { Night };
