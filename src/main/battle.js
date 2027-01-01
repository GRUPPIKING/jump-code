'use strict';
// Battle: two AIs get the same task, each in its own copy of the folder. The better result is taken over.
const fs = require('fs'), path = require('path'), { randomUUID } = require('crypto');
const store = require('./store'), rewind = require('./rewind'), { t } = require('./i18n');

class Battle {
  constructor(engine) { this.e = engine; }
  pair(id) { return [...this.e.sessions.values()].filter(s => s.battle?.id === id); }
  /** o = { text, attachments, cwd, mode, sides: [{ acc, model, effort }, { … }] } */
  async start(o) {
    const id = randomUUID().slice(0, 8), dir = k => store.p('battles', id, k), folder = o.cwd || null, repo = folder && rewind.idOf(folder), halts = this.e.halts; let base = null;
    if (o.sides?.length !== 2 || o.sides.some(x => !this.e.account(x.acc))) throw new Error(t('A battle needs two AIs.'));
    try {
      for (const k of ['a', 'b']) fs.mkdirSync(dir(k), { recursive: true });
      if (folder) { base = await rewind.snapshot(repo, folder); for (const k of ['a', 'b']) await rewind.copy(repo, folder, base, dir(k)); }
    } catch (e) { this.wipe(id); throw e.code === 'BIG' ? e : new Error(t('The folder could not be copied for the battle.') + ' ' + e.message); }
    if (this.e.halts !== halts) { this.wipe(id); throw new Error(t('Stopped.')); } // "Stop everything" while the folder was copied
    for (const [i, x] of o.sides.entries()) {
      const s = await this.e.create({ cwd: dir('ab'[i]), acc: x.acc, model: x.model, effort: x.effort, mode: o.mode });
      this.e.touch(s, { folder, battle: { id, side: 'ab'[i], base, provider: this.e.account(x.acc)?.provider } });
    }
    for (const s of this.pair(id)) if (this.e.halts === halts) await this.e.send(s.id, { text: o.text, attachments: o.attachments });
    return { id };
  }
  /** The winner. With a folder its changes go there and the chat goes on there. The other one moves to the archive. */
  async pick(sid) {
    const s = this.e.get(sid), b = s.battle; if (!b || b.picked) return sid;
    if (this.picking) throw new Error(t('One moment please.')); this.picking = true;
    try {
      const other = this.pair(b.id).find(x => x !== s);
      if (this.e.runs.has(sid)) throw new Error(t('Wait until this AI is finished.'));
      if (s.folder && this.e.busyIn(s.folder)) throw new Error(t('Another AI is working in this folder right now.'));
      if (other) this.e.interrupt(other.id);
      if (s.folder) {
        const repo = rewind.idOf(s.folder), r = await rewind.merge(repo, s.folder, b.base, s.cwd, 'index-' + b.id);
        for (const p of this.e.providers.values()) p.close(sid);
        // The programs tie their chats to a folder, so the winner starts a new one there and reads the protocol.
        this.e.hide(...Object.values(s.threads).map(x => x.id)); const home = s.cwd; Object.assign(s, { threads: {}, cwd: s.folder, files: s.files.map(f => f.startsWith(home + path.sep) ? path.join(s.folder, path.relative(home, f)) : f) });
        this.e.upsert(s, { type: 'rewind', what: 'battle', repo, paths: r.moved, kept: [...r.kept, ...r.failed], before: r.before, after: r.after }); s.rewindFrom = s.seq;
      }
      this.e.touch(s, { battle: { ...b, picked: true, won: true } }); if (other) this.e.touch(other, { battle: { ...b, side: other.battle.side, picked: true }, archived: true });
      return sid;
    } finally { this.picking = false; }
  }
  wipe(id) { for (const k of ['a', 'b']) rewind.drop(rewind.idOf(store.p('battles', id, k))); store.wipe(store.p('battles', id)); }
  /** After one side was deleted. The folders go with the last one. */
  removed(s) {
    const rest = this.pair(s.battle.id);
    if (rest.length && !s.battle.picked) for (const x of rest) this.e.remove(x.id); else if (!rest.length) setTimeout(() => this.wipe(s.battle.id), 1500).unref(); // running programs release the folder first
  }
}
module.exports = { Battle };
