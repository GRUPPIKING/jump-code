'use strict';
// Pure functions: normalize limits, detect resets, pick the next account.
const ms = v => v == null ? null : typeof v === 'number' ? (v < 1e12 ? v * 1000 : v) : Date.parse(v) || null;
const win = (id, kind, label, used, resetsAt, extra) => ({ id, kind, label, used: Math.max(0, Math.min(100, used ?? 0)), resetsAt: ms(resetsAt), ...extra });

function fromClaude(r) {
  if (!r?.rate_limits) return { plan: r?.subscription_type || null, windows: [] };
  const l = r.rate_limits, out = [];
  const add = (key, id, kind, label, scope) => { const w = l[key]; if (w) out.push(win(id, kind, label, w.utilization, w.resets_at, scope && { scope })); };
  add('five_hour', '5h', '5h', '5-hour limit');
  add('seven_day', 'week', 'week', 'Weekly · all models');
  add('seven_day_opus', 'week-opus', 'week', 'Weekly · Opus', 'opus');
  add('seven_day_sonnet', 'week-sonnet', 'week', 'Weekly · Sonnet', 'sonnet');
  for (const m of l.model_scoped || []) out.push(win('week-' + m.display_name.toLowerCase(), 'week', 'Weekly · ' + m.display_name, m.utilization, m.resets_at, { scope: m.display_name.toLowerCase() }));
  return { plan: r.subscription_type, windows: out };
}

function fromCodex(r) {
  const out = [], buckets = r?.rateLimitsByLimitId ? Object.values(r.rateLimitsByLimitId) : r?.rateLimits ? [r.rateLimits] : [];
  for (const b of buckets) {
    const main = !b.limitName;
    for (const w of [b.primary, b.secondary]) {
      if (!w) continue;
      const mins = w.windowDurationMins || 0;
      const kind = mins >= 40000 ? 'month' : mins >= 8000 ? 'week' : '5h';
      const label = kind === 'month' ? 'Monthly' : kind === 'week' ? 'Weekly' : `${Math.round(mins / 60)}-hour limit`;
      out.push(win((main ? '' : b.limitId + '-') + (kind === '5h' ? '5h' : kind), kind, label + (main ? kind === 'week' ? ' · all models' : '' : ' · ' + b.limitName), w.usedPercent, w.resetsAt, main ? null : { scope: (b.normalModelSlug || b.limitName).toLowerCase() }));
    }
  }
  return { plan: r?.rateLimits?.planType || null, windows: out };
}

function fromOpencodeGo(r) {
  const u = r?.usage || {}, out = [];
  if (u.rolling) out.push(win('5h', '5h', '5-hour limit', u.rolling.percent, u.rolling.percent ? u.rolling.resetsAt : null));
  if (u.weekly) out.push(win('week', 'week', 'Weekly · all models', u.weekly.percent, u.weekly.resetsAt));
  if (u.monthly) out.push(win('month', 'month', 'Monthly', u.monthly.percent, u.monthly.resetsAt));
  return { plan: 'Go', windows: out };
}

// Windows that started over between two readings. Timestamps jitter by seconds, hence the 60 s tolerance.
function findResets(prev, next, now = Date.now()) {
  const out = [];
  for (const a of prev?.windows || []) {
    const b = next?.windows?.find(w => w.id === a.id);
    if (!b || !(a.used > 0)) continue;
    const expired = a.resetsAt && now >= a.resetsAt && (!b.resetsAt || b.resetsAt > a.resetsAt + 60000);
    const early = a.used >= 5 && b.used <= 1; // the provider reset it ahead of time
    if (expired || early) out.push({ id: a.id, kind: a.kind, label: a.label, was: a.used });
  }
  return out;
}

const applies = (scope, model) => !scope || !model || String(model).toLowerCase().includes(scope);

// Returns the time until which an account is empty, otherwise 0.
function limitedUntil(usage, model, now = Date.now()) {
  if (!usage) return 0;
  let until = 0;
  const l = usage.limited;
  if (l && l.until > now && applies(l.scope, model)) until = l.until;
  for (const w of usage.windows || []) {
    if (w.used < 100 || w.soft || !applies(w.scope, model)) continue;
    if (!w.resetsAt) until = Math.max(until, now + 15 * 60000);
    else if (w.resetsAt > now) until = Math.max(until, w.resetsAt);
  }
  return until;
}

// First usable account in the user's order.
function nextAccount(accounts, usage, { now = Date.now(), exclude = new Set(), strategy = 'order' } = {}) {
  const ok = accounts.filter(a => a.enabled !== false && a.loggedIn !== false && !exclude.has(a.id) && !limitedUntil(usage[a.id], a.model, now));
  if (strategy !== 'most-left') return ok[0] || null;
  const worst = a => Math.max(0, ...(usage[a.id]?.windows || []).filter(w => applies(w.scope, a.model)).map(w => w.used));
  return ok.sort((x, y) => worst(x) - worst(y))[0] || null;
}

module.exports = { fromClaude, fromCodex, fromOpencodeGo, findResets, limitedUntil, nextAccount };
