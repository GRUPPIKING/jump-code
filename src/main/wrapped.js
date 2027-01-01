'use strict';
// Numbers for the picture "Jump Wrapped". Everything is counted on this PC and nothing leaves it.
const store = require('./store');
const key = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** rows: see Tokens.report(). year: '2026' or null for everything. */
function wrapped(rows, sessions, events, year) {
  const days = {}, ai = {}, hours = Array(24).fill(0), inside = k => !year || k.startsWith(year + '-'), out = { year, messages: 0, sessions: 0, files: 0, switches: 0 };
  for (const r of rows) for (const [d, n] of Object.entries(r.days)) if (inside(d) && n > 0) { days[d] = (days[d] || 0) + n; ai[r.provider] = (ai[r.provider] || 0) + n; }
  for (const s of sessions) {
    let mine = 0; const files = new Set();
    for (const e of events(s)) {
      const d = new Date(e.ts); if (!inside(key(d))) continue;
      if (e.type === 'user') { mine++; hours[d.getHours()]++; } else if (e.type === 'switch') out.switches++;
      else if (e.type === 'tool' && e.kind === 'edit' && e.status === 'done') for (const x of e.diff || []) files.add(x.path);
    }
    out.messages += mine; out.files += files.size; if (mine) out.sessions++;
  }
  const list = Object.keys(days).sort(); let run = 0, last = null; out.streak = 0;
  for (const d of list) { const [y, m, n] = d.split('-').map(Number), next = last && key(new Date(last[0], last[1] - 1, last[2] + 1)) === d; run = next ? run + 1 : 1; out.streak = Math.max(out.streak, run); last = [y, m, n]; }
  const best = list.reduce((a, d) => !a || days[d] > days[a] ? d : a, null);
  return { ...out, tokens: list.reduce((a, d) => a + days[d], 0), ai: Object.entries(ai).map(([provider, tokens]) => ({ provider, tokens })).sort((a, b) => b.tokens - a.tokens), best: best && { day: best, tokens: days[best] }, active: list.length, hour: out.messages ? hours.indexOf(Math.max(...hours)) : null, days, years: [...new Set(rows.flatMap(r => Object.keys(r.days)).map(d => d.slice(0, 4)))].sort().reverse() };
}
module.exports = { wrapped, read: s => store.readEvents(s.id) };
