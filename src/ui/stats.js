import { S, call, html, t, useState, useEffect, useMemo, useRef, Icon, Logo, acc, toast } from './lib.js';
import { locale } from './i18n.js';
import { calm } from './fx.js';

// Tokens per account, day and month. Colors are fixed per account (see engine.slot) and checked for color blindness.
const key = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`, date = k => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d || 1); };
const shortN = new Intl.NumberFormat(locale === 'en-GB' ? 'en-US' : locale, { notation: 'compact', maximumFractionDigits: 1 }), fullN = new Intl.NumberFormat(locale);
export const compact = n => shortN.format(n);
const fmt = (d, o) => d.toLocaleDateString(locale, o);

function Count({ v }) {
  const [n, setN] = useState(calm() ? v : 0), from = useRef(0);
  useEffect(() => { if (calm()) return setN(v); const a = from.current, t0 = performance.now(); let raf; (function f(now) { const k = Math.min(1, (now - t0) / 750), e = 1 - (1 - k) ** 4; from.current = a + (v - a) * e; setN(from.current); if (k < 1) raf = requestAnimationFrame(f); })(t0); return () => cancelAnimationFrame(raf); }, [v]);
  return html`<span title=${fullN.format(v)}>${compact(Math.round(n))}</span>`;
}
const nice = m => { if (m <= 0) return 1; const p = 10 ** Math.floor(Math.log10(m)), x = m / p; return (x <= 1 ? 1 : x <= 2 ? 2 : x <= 2.5 ? 2.5 : x <= 5 ? 5 : 10) * p; };
const Tip = ({ b, rows }) => html`<div class="tip" role="tooltip"><b>${b.title}</b><strong>${fullN.format(b.total)}</strong>${b.parts.filter(p => p.v).map(p => html`<span><i class=${'key s' + rows.find(r => r.id === p.id)?.slot}></i><em>${fullN.format(p.v)}</em>${rows.find(r => r.id === p.id)?.name}</span>`)}</div>`;

function Bars({ data, rows, sel, onPick, every }) {
  const [hov, setHov] = useState(null), top = nice(Math.max(1, ...data.map(d => d.total))), best = data.reduce((a, b, i) => b.total > data[a].total ? i : a, 0), ticks = [1, .5, 0];
  return html`<div class="chart" onPointerLeave=${() => setHov(null)}><div class="axis">${ticks.map(k => html`<span style=${`bottom:${k * 100}%`}>${k ? compact(top * k) : '0'}</span>`)}</div>
    <div class="plot">${ticks.map(k => html`<i class="grid" style=${`bottom:${k * 100}%`}></i>`)}${data.map((b, i) => html`<button key=${b.key} class=${'band' + (b.key === sel ? ' sel' : '') + (hov === i ? ' hov' : '')} aria-label=${`${b.title}: ${fullN.format(b.total)}`} onPointerEnter=${() => setHov(i)} onFocus=${() => setHov(i)} onBlur=${() => setHov(null)} onClick=${() => onPick?.(b.key)}>
      ${b.total > 0 && i === best && html`<span class="cap" style=${`bottom:calc(${b.total / top * 100}% + 4px)`}>${compact(b.total)}</span>`}
      <span class="bar-s" style=${`height:${b.total / top * 100}%;animation-delay:${i * 14}ms`}>${b.parts.filter(p => p.v).reverse().map(p => html`<i class=${'s' + rows.find(r => r.id === p.id)?.slot} style=${`flex:${p.v}`}></i>`)}</span>
      ${hov === i && html`<${Tip} b=${b} rows=${rows} />`}<small>${i % every === 0 || i === data.length - 1 && every < 3 ? b.label : ''}</small></button>`)}</div></div>`;
}
function Heat({ days, onPick }) {
  const end = new Date(), start = new Date(end); start.setDate(end.getDate() - 7 * 26 + 1); start.setDate(start.getDate() - (start.getDay() + 6) % 7);
  const cells = []; for (const d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) cells.push(key(d)); const max = Math.max(1, ...cells.map(k => days[k] || 0)), level = v => v ? Math.max(1, Math.ceil(Math.sqrt(v / max) * 5)) : 0;
  return html`<div class="heat"><div class="heat-g">${cells.map((k, i) => html`<button key=${k} class=${'h' + level(days[k])} style=${`animation-delay:${i * 3}ms`} title=${`${fmt(date(k), { weekday: 'short', day: 'numeric', month: 'long' })}: ${fullN.format(days[k] || 0)}`} aria-label=${`${k}: ${days[k] || 0}`} onClick=${() => onPick(k)}></button>`)}</div><div class="heat-l"><span>${fmt(start, { month: 'short', year: 'numeric' })}</span><span class="grow"></span><span>Less</span>${[0, 1, 2, 3, 4, 5].map(l => html`<i class=${'h' + l}></i>`)}<span>More tokens</span></div></div>`;
}

// Published benchmark of Ponytail 5 (39 coding tasks, Claude Opus 5.5, 5 runs each, 95% intervals): share of the usage without it.
// Only cost and written tokens were measured there. Nobody can measure what your own work would have cost, so this stays an estimate.
const SHARE = { usd: [.74, .64, .84], out: [.55, .46, .65] };
const usd = new Intl.NumberFormat(locale, { style: 'currency', currency: 'USD', currencyDisplay: 'narrowSymbol' });
function Ponytail({ split }) {
  const [, , , , all, unknown, tokens, out, cost] = split; if (!all && !unknown) return null;
  const row = (name, real, [mid, low, high], f) => ({ name, real, without: real / mid, low: real / high, high: real / low, f }), rows = [row(t('API value'), cost, SHARE.usd, v => usd.format(v)), row(t('Written tokens'), out, SHARE.out, v => compact(Math.round(v)))];
  return html`<div class="tok-c pt"><div class="pt-h"><b>${usd.format(all)}</b><span class="mute">is what these Claude tokens would cost through the API. Your subscription does not charge this.</span></div>
    ${tokens ? html`<div class="pt-g">${rows.map(r => html`<section key=${r.name}><h4>${r.name}</h4>
      <div class="pt-r on"><span>With Ponytail</span><i><u style=${`width:${r.real / r.without * 100}%`}></u></i><b>${r.f(r.real)}</b></div>
      <div class="pt-r"><span>Without, estimated</span><i><u style="width:100%"></u></i><b title=${`${r.f(r.low)} – ${r.f(r.high)}`}>≈ ${r.f(r.without)}</b></div>
      <p>${t`About ${r.f(r.without - r.real)} saved, likely between ${r.f(r.low - r.real)} and ${r.f(r.high - r.real)}`}</p></section>`)}</div>
      <p class="mute note">${t`Ponytail was active for ${compact(tokens)} of these tokens. “With” is counted from your chats, “without” is an estimate from Ponytail’s published benchmark of 39 coding tasks. Your own work can differ.`}</p>` : html`<p class="mute note">Ponytail was not active in this period. With the plugin turned on, this shows the usage with and without it.</p>`}
    ${unknown > 0 && html`<p class="mute note">${t`${compact(unknown)} tokens have no known price and are not included in the dollars.`}</p>`}</div>`;
}

export function TokenStats() {
  const [rows, setRows] = useState(S.tokens || null), [range, setRange] = useState('day'), [only, setOnly] = useState(null), [cur, setCur] = useState(key(new Date())), [table, setTable] = useState(false), [busy, setBusy] = useState(false);
  const load = async () => { setBusy(true); try { S.tokens = await call('tokens'); setRows(S.tokens); } catch (e) { toast(e.message, 'error'); } setBusy(false); };
  useEffect(() => { load(); }, []);
  const today = key(new Date()), use = (rows || []).filter(r => !only || r.id === only), sum = (r, f) => Object.entries(r.days).reduce((a, [d, v]) => f(d) ? a + v : a, 0), month = cur.slice(0, 7);
  const m = useMemo(() => {
    if (!rows) return null; const bar = (k, f, label, title) => { const parts = use.map(r => ({ id: r.id, v: sum(r, f) })); return { key: k, label, title, parts, total: parts.reduce((a, p) => a + p.v, 0) }; }, out = [];
    if (range === 'day') { const last = date(today); let shift = Math.floor((last - date(cur)) / 864e5 / 30) * 30; last.setDate(last.getDate() - shift); for (let i = 29; i >= 0; i--) { const d = new Date(last); d.setDate(last.getDate() - i); const k = key(d); out.push(bar(k, x => x === k, d.getDate(), fmt(d, { weekday: 'long', day: 'numeric', month: 'long' }))); } }
    else if (range === 'month') { const d = date(month), n = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate(); for (let i = 1; i <= n; i++) { const x = new Date(d.getFullYear(), d.getMonth(), i), k = key(x); out.push(bar(k, q => q === k, i, fmt(x, { weekday: 'long', day: 'numeric', month: 'long' }))); } }
    else { const all = use.flatMap(r => Object.keys(r.days)).sort(), first = date(all[0] || today); for (const d = new Date(Math.min(first, new Date(date(today).getFullYear(), date(today).getMonth() - 5, 1))); d <= new Date(); d.setMonth(d.getMonth() + 1, 1)) { const k = key(d).slice(0, 7); out.push(bar(k, x => x.startsWith(k), fmt(d, { month: 'short' }), fmt(d, { month: 'long', year: 'numeric' }))); } }
    return out;
  }, [rows, range, only, cur]);
  if (!rows) return html`<div class="tok load"><span class="spin"></span>Counting tokens in your chats …</div>`;
  const inRange = d => range === 'all' || (range === 'day' ? d === cur : d.startsWith(month)), total = range === 'all' ? use.reduce((a, r) => a + r.total, 0) : use.reduce((a, r) => a + sum(r, inRange), 0);
  const split = use.filter(r => r.split).reduce((a, r) => { for (const [d, p] of Object.entries(r.split)) if (inRange(d)) p.forEach((v, i) => { a[i] += v; }); return a; }, Array(9).fill(0)), allDays = use.reduce((a, r) => { for (const [d, v] of Object.entries(r.days)) a[d] = (a[d] || 0) + v; return a; }, {});
  const step = n => { const d = date(cur); range === 'day' ? d.setDate(d.getDate() + n) : d.setMonth(d.getMonth() + n, 1); if (d <= new Date()) setCur(key(d)); }, since = rows.filter(r => r.split).flatMap(r => Object.keys(r.days)).sort()[0];
  const title = range === 'all' ? t('All time') : range === 'day' ? (cur === today ? t('Today') : fmt(date(cur), { weekday: 'long', day: 'numeric', month: 'long' })) : fmt(date(month), { month: 'long', year: 'numeric' });
  return html`<section class="tok"><div class="tok-f"><div class="seg2" role="tablist">${[['day', t('Day')], ['month', t('Month')], ['all', t('All time')]].map(([id, l]) => html`<button role="tab" aria-selected=${range === id} class=${range === id ? 'on' : ''} onClick=${() => { setRange(id); if (id !== 'day') setTable(false); }}>${l}</button>`)}</div><div class="chips"><button class=${only ? '' : 'on'} onClick=${() => setOnly(null)}>All accounts</button>${rows.map(r => html`<button class=${only === r.id ? 'on' : ''} onClick=${() => setOnly(only === r.id ? null : r.id)}><i class=${'key s' + r.slot}></i>${r.name}</button>`)}</div><span class="grow"></span><button class="ib" title=${t('Refresh')} aria-label=${t('Refresh')} onClick=${load}><${Icon} n="refresh-cw" s=${15} c=${busy ? 'rot' : ''} /></button></div>
    <div class="tok-c"><div class="tok-h">${range !== 'all' && html`<button class="ib s" aria-label=${t('Back')} onClick=${() => step(-1)}><${Icon} n="chevron-left" /></button>`}<span>${title}</span>${range !== 'all' && html`<button class="ib s" aria-label=${t('Forward')} disabled=${range === 'day' ? cur >= today : month >= today.slice(0, 7)} onClick=${() => step(1)}><${Icon} n="chevron-right" /></button>`}</div>
      <div class="hero"><${Count} v=${total} /><small>tokens</small></div>
      ${split.some(Boolean) && html`<p class="split">${[[split[2], t('read from cache')], [split[3], t('written to cache')], [split[1], t('written by the AI')], [split[0], t('new input')]].map(([v, l]) => html`<span><b>${compact(v)}</b> ${l}</span>`)}${use.some(r => !r.split && r.total) && html`<span class="mute">(Claude only)</span>`}</p>`}
      <${Bars} key=${range + (only || '')} data=${m} rows=${rows} sel=${range === 'day' ? cur : null} every=${range === 'all' ? 1 : 5} onPick=${k => { if (k.length === 7) { setRange('month'); setCur(k + '-01'); } else if (k <= today) { setRange('day'); setCur(k); } }} />
      ${use.length > 1 && html`<div class="legend">${use.map(r => html`<span><i class=${'key s' + r.slot}></i>${r.name}</span>`)}</div>`}
      ${range === 'all' && html`<${Heat} days=${allDays} onPick=${k => { setRange('day'); setCur(k); }} />`}</div>
    <${Ponytail} split=${split} />
    <table class="tok-t"><thead><tr><th>Account</th><th>Today</th><th>${fmt(new Date(), { month: 'long' })}</th><th>All time</th></tr></thead><tbody>${rows.map(r => html`<tr class=${only === r.id ? 'on' : ''} onClick=${() => setOnly(only === r.id ? null : r.id)}><td><${Logo} p=${r.provider} s=${16} /><i class=${'key s' + r.slot}></i>${r.name}</td><td title=${fullN.format(r.days[today] || 0)}>${compact(r.days[today] || 0)}</td><td>${compact(sum(r, d => d.startsWith(today.slice(0, 7))))}</td><td title=${fullN.format(r.total)}><b>${compact(r.total)}</b></td></tr>`)}</tbody>${rows.length > 1 && html`<tfoot><tr><td>Together</td><td>${compact(rows.reduce((a, r) => a + (r.days[today] || 0), 0))}</td><td>${compact(rows.reduce((a, r) => a + sum(r, d => d.startsWith(today.slice(0, 7))), 0))}</td><td><b>${compact(rows.reduce((a, r) => a + r.total, 0))}</b></td></tr></tfoot>`}</table>
    <button class="link" aria-expanded=${table} onClick=${() => setTable(!table)}>${table ? t('Hide the table of all days') : t('Show all days as a table')}</button>
    ${table && html`<div class="tok-all"><table class="tok-t"><thead><tr><th>Day</th>${use.map(r => html`<th>${r.name}</th>`)}<th>Together</th></tr></thead><tbody>${Object.keys(allDays).sort().reverse().map(d => html`<tr><td>${fmt(date(d), { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })}</td>${use.map(r => html`<td>${fullN.format(r.days[d] || 0)}</td>`)}<td><b>${fullN.format(allDays[d])}</b></td></tr>`)}</tbody></table></div>`}
    <p class="mute note">${t`Claude is counted from the chats on this PC, since ${since ? fmt(date(since), { day: 'numeric', month: 'long', year: 'numeric' }) : '–'}. ChatGPT numbers come from OpenAI. Context that is read again from the cache with every step counts too, so the numbers are large.`}</p></section>`;
}
