import { html as raw, render, useState, useEffect, useRef, useMemo, useCallback, Component } from './vendor/preact.js';
import icons from './vendor/icons.js';
import logos from './logos.js';
import { t, lang, locale, localize } from './i18n.js';
import { marked } from './vendor/marked.js';
import DOMPurify from './vendor/purify.js';
import hljs from './vendor/hljs.js';
export const html = (s, ...v) => raw(localize(s), ...v);
export { render, useState, useEffect, useRef, useMemo, useCallback, Component, t, lang };

// ---------- State ----------
export const S = { ready: false, config: {}, accounts: [], sessions: {}, projects: [], tasks: [], plugins: [], view: { page: 'home' }, history: [], future: [], open: {}, finishes: new Map(), toasts: [], draft: {}, pane: null, tab: 'code', login: {} };
let root = null, queued = false;
export const mount = f => { root = f; };
export function set(patch) { if (patch?.view && S.view.page === 'session' && (patch.view.page !== 'session' || patch.view.id !== S.view.id)) S.finishes.delete(S.view.id);
  if (patch) Object.assign(S, patch); if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; root?.(); }); } }
export const call = (m, ...a) => window.jump.call(m, ...a);
export const run = (m, ...a) => call(m, ...a).catch(e => { toast(e.message, 'error'); });
let toastId = 0;
export function toast(text, level = 'ok') { const n = { id: ++toastId, text, level }; set({ toasts: [...S.toasts, n].slice(-4) }); setTimeout(() => set({ toasts: S.toasts.filter(x => x !== n) }), level === 'error' ? 9000 : 4500); }

// ---------- Navigation ----------
/** S.phone is only set in the app for phones (mobile/). There the sidebar is a drawer that closes after a choice. */
export function go(view, replace) {
  if (S.phone && S.config.sidebar && !S.phone.wide.matches) run('config', { sidebar: false });
  const b = view.page === 'session' && S.sessions[view.id]?.battle; if (b && !b.picked) view = { page: 'battle', id: b.id };
  if (JSON.stringify(view) === JSON.stringify(S.view)) return;
  if (!replace) S.history.push(S.view); S.future = [];
  show(view);
}
// The pane covers the whole screen of a phone, so it closes.
const show = view => { set({ view, menu: null, ...(S.phone && { pane: null }) }); if (view.page === 'session') openSession(view.id); };
export const back = () => { if (S.history.length) { S.future.push(S.view); show(S.history.pop()); } };
export const forward = () => { if (S.future.length) { S.history.push(S.view); show(S.future.pop()); } };
export async function openSession(id) {
  try {
    const o = await call('open', id);
    S.open[id] = { events: o.events, live: new Map(o.live.map(l => [l.id, l])), asks: o.asks, status: o.status, commands: o.commands }; S.sessions[id] = o.session; set();
  } catch (e) { toast(e.message, 'error'); go({ page: 'home' }, true); }
}

// ---------- Bits and pieces ----------
export const Icon = ({ n, s = 16, c = '' }) => html`<svg class=${'i ' + c} width=${s} height=${s} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" dangerouslySetInnerHTML=${{ __html: icons[n] || '' }}></svg>`;
export const AI = { claude: 'Claude', codex: 'ChatGPT', gemini: 'Gemini', opencode: 'OpenCode', acp: t('Custom agent') };
export const Logo = ({ p, s = 16, c = '' }) => html`<span class=${`logo ai-${p || 'none'} ${c}`} style=${`width:${s}px;height:${s}px`} role="img" aria-label=${AI[p] || 'AI'} dangerouslySetInnerHTML=${{ __html: logos[p] || logos.acp }}></span>`;
export const acc = id => S.accounts.find(a => a.id === id);
export const PLAN = { pro: 'Pro', max: 'Max', plus: 'Plus', free: t('Free'), team: 'Team', business: 'Business', enterprise: 'Enterprise', prolite: 'Pro Lite' };
export const plan = a => a?.plan ? PLAN[String(a.plan).toLowerCase()] || a.plan : '';
export const EFFORT = { none: t('None'), minimal: 'Minimal', low: t('Low'), medium: t('Medium'), high: t('High'), xhigh: t('Extra high'), max: 'Max', ultra: 'Ultra', persistent: t('Persistent') };
export const MODES = [
  { id: 'ask', name: t('Ask first'), icon: 'hand', desc: t('Asks before every change and every command') },
  { id: 'edits', name: t('Accept edits'), icon: 'pencil', desc: t('Edits files without asking, asks before commands') },
  { id: 'plan', name: t('Plan'), icon: 'map', desc: t('Only looks around and proposes a plan') },
  { id: 'auto', name: t('Auto'), icon: 'sparkles', desc: t('Decides by itself while a safety check watches') },
  { id: 'full', name: t('Full access'), icon: 'zap', desc: t('No more questions. Only for folders you trust') },
];
/** Limit names arrive as "Weekly · all models"; each part is translated on its own. */
export const label = s => s.split(' · ').map(x => t(x)).join(' · ');
export const base = p => String(p || '').split(/[\\/]/).filter(Boolean).pop() || '';
const day = d => d.toLocaleDateString(locale, { weekday: 'short' });
const hm = d => d.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
export function when(ts) {
  if (!ts) return ''; const d = new Date(ts), left = ts - Date.now();
  if (left <= 0) return t('any moment'); if (left < 3600e3) return t`in ${Math.max(1, Math.round(left / 6e4))} min`;
  if (left < 24 * 3600e3) return t`in ${Math.floor(left / 36e5)} h ${Math.floor(left % 36e5 / 6e4)} min`;
  return left < 7 * 864e5 ? t`on ${day(d)}, ${hm(d)}` : t`on ${d.toLocaleDateString(locale, { day: 'numeric', month: 'short' })}, ${hm(d)}`;
}
export function clock(ts) { const d = new Date(ts), today = new Date().toDateString() === d.toDateString(); return today ? hm(d) : `${day(d)}, ${hm(d)}`; }
export function ago(ts) { const m = Math.round((Date.now() - ts) / 6e4); return m < 1 ? t('just now') : m < 60 ? t`${m} min ago` : m < 1440 ? t`${Math.round(m / 60)} h ago` : m < 10080 ? t`${Math.round(m / 1440)} d ago` : new Date(ts).toLocaleDateString(locale); }
export const dur = ms => ms < 1000 ? '1 s' : ms < 6e4 ? Math.round(ms / 1000) + ' s' : ms < 36e5 ? t`${Math.floor(ms / 6e4)} min ${Math.floor(ms % 6e4 / 1000)} s` : t`${Math.floor(ms / 36e5)} h ${Math.floor(ms % 36e5 / 6e4)} min`;
export const size = b => b < 1024 ? b + ' B' : b < 1048576 ? Math.round(b / 1024) + ' KB' : (b / 1048576).toLocaleString(locale, { maximumFractionDigits: 1 }) + ' MB';
export const greeting = () => { const h = new Date().getHours(); return h < 5 ? t('Still up') : h < 11 ? t('Good morning') : t('What’s up next'); };

// Model and effort that currently apply to an account
export function choice(s, a) {
  if (!a) return {}; const src = s || S.draft;
  const id = src.models?.[a.id] ?? a.model ?? a.models?.find(m => m.isDefault)?.id ?? a.models?.[0]?.id, m = a.models?.find(x => x.id === id);
  const effort = src.efforts?.[a.id] ?? a.effort ?? m?.effort ?? null;
  return { id, model: m, name: m ? niceModel(m) : id || t('Default'), effort: m?.efforts?.includes(effort) ? effort : null };
}
/** The AI of a session, or of the next one. */
export function pickAi(s, id, patch) {
  if (s) return run('update', s.id, { acc: id, ...patch });
  set({ draft: { ...S.draft, acc: id, ...('ultra' in patch ? { ultra: patch.ultra } : {}), models: { ...S.draft.models, ...(patch.model ? { [id]: patch.model } : {}) }, efforts: { ...S.draft.efforts, ...(patch.effort ? { [id]: patch.effort } : {}) } } }); run('config', { acc: id });
}
export const niceModel = m => m.id === 'default' ? (/currently ([^)]+)/.exec(m.desc)?.[1] || m.desc?.split('·')[0].trim() || t('Default')) : m.name.replace(/^OpenCode( Zen)?\//i, '');

// ---------- Markdown ----------
marked.setOptions({ gfm: true, breaks: true });
const cache = new Map();
DOMPurify.addHook('afterSanitizeAttributes', n => { if (n.tagName === 'A') { n.setAttribute('rel', 'noreferrer'); n.setAttribute('data-link', n.getAttribute('href') || ''); n.removeAttribute('href'); n.setAttribute('role', 'link'); n.setAttribute('tabindex', '0'); } });
export function highlight(code, lang) { try { return lang && hljs.getLanguage(lang) ? hljs.highlight(code, { language: lang }).value : code.length < 20000 ? hljs.highlightAuto(code).value : esc(code); } catch { return esc(code); } }
export const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
marked.use({ renderer: { code({ text, lang }) { const l = (lang || '').split(/\s/)[0]; return `<div class="code"><div class="code-h"><span>${esc(l || 'Text')}</span><button class="copy" data-copy>${esc(t('Copy'))}</button></div><pre><code class="hljs">${highlight(text, l)}</code></pre></div>`; } } });
export function md(text, live) {
  if (!live && cache.has(text)) return cache.get(text);
  const out = DOMPurify.sanitize(marked.parse(text), { FORBID_TAGS: ['style', 'form', 'input', 'iframe', 'img'], ADD_ATTR: ['data-copy', 'data-link'] });
  if (!live) { cache.set(text, out); if (cache.size > 600) cache.delete(cache.keys().next().value); }
  return out;
}
document.addEventListener('click', e => {
  const a = e.target.closest?.('[data-link]'); if (a) { e.preventDefault(); return void run('link', a.dataset.link); }
  const c = e.target.closest?.('[data-copy]'); if (c) { run('copy', c.closest('.code').querySelector('code').textContent); c.textContent = t('Copied'); setTimeout(() => { c.textContent = t('Copy'); }, 1400); }
});

/** Popover that closes on outside click and Escape */
export function Pop({ onClose, cls = '', children, label }) {
  const ref = useRef();
  useEffect(() => {
    const down = e => { if (!ref.current?.contains(e.target) && !e.target.closest('[data-pop]')) onClose(); }, key = e => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } };
    document.addEventListener('pointerdown', down, true); document.addEventListener('keydown', key, true);
    const r = ref.current.getBoundingClientRect(); // keep it inside the window
    if (r.right > innerWidth - 8) ref.current.style.translate = `${innerWidth - 8 - r.right}px 0`; else if (r.left < 8) ref.current.style.translate = `${8 - r.left}px 0`;
    ref.current.style.maxHeight = Math.min(cls.includes('usage') ? 820 : 560, cls.includes('up') ? r.bottom - 48 : innerHeight - r.top - 10) + 'px';
    if (!S.phone) ref.current.querySelector('[autofocus],input')?.focus(); // on a phone this would open the keyboard
    return () => { document.removeEventListener('pointerdown', down, true); document.removeEventListener('keydown', key, true); };
  }, []);
  return html`<div ref=${ref} class=${'pop ' + cls} role="dialog" aria-label=${label}>${children}</div>`;
}
export function Dialog({ title, onClose, children, wide, foot }) {
  const ref = useRef();
  useEffect(() => { const d = ref.current; d.showModal(); return () => d.close(); }, []);
  return html`<dialog ref=${ref} class=${wide ? 'wide' : ''} aria-label=${title} onCancel=${e => { e.preventDefault(); onClose(); }} onPointerDown=${e => { if (e.target === ref.current) onClose(); }}>
    <div class="dlg"><header><h2>${title}</h2><button class="ib" aria-label="Close" onClick=${onClose}><${Icon} n="x" /></button></header><div class="dlg-b">${children}</div>${foot && html`<footer>${foot}</footer>`}</div></dialog>`;
}
export const Switch = ({ on, onChange, label }) => html`<button class=${'switch' + (on ? ' on' : '')} role="switch" aria-checked=${!!on} aria-label=${label} onClick=${() => onChange(!on)}><i></i></button>`;

/** Line diff without a library: shared start and end, old and new lines in between. */
export function diffLines(d) {
  if (d.patch) return d.patch.split('\n').filter(l => !/^(diff |index |--- |\+\+\+ |new file|deleted file|similarity|rename |\\ No newline)/.test(l)).map(l => l.startsWith('@@') ? ['h', l.replace(/^@@.*?\+(\d+).*$/, (_, n) => t`line ${n}`)] : l[0] === '+' ? ['a', l.slice(1)] : l[0] === '-' ? ['d', l.slice(1)] : ['c', l.slice(1)]);
  const a = d.old ? d.old.replace(/\n$/, '').split('\n') : [], b = d.new ? d.new.replace(/\n$/, '').split('\n') : [];
  let s = 0; while (s < a.length && s < b.length && a[s] === b[s]) s++;
  let e = 0; while (e < a.length - s && e < b.length - s && a[a.length - 1 - e] === b[b.length - 1 - e]) e++;
  return [...a.slice(Math.max(0, s - 3), s).map(l => ['c', l]), ...a.slice(s, a.length - e).map(l => ['d', l]), ...b.slice(s, b.length - e).map(l => ['a', l]), ...a.slice(a.length - e, a.length - e + 3).map(l => ['c', l])];
}
export const count = ds => { let a = 0, r = 0; for (const d of ds || []) for (const [k] of diffLines(d)) k === 'a' ? a++ : k === 'd' && r++; return [a, r]; };
export function Diff({ d, max = 400 }) {
  const rows = useMemo(() => diffLines(d), [d]), [all, setAll] = useState(false), show = all ? rows : rows.slice(0, max);
  return html`<div class="diff">${show.map(([k, t]) => html`<div class=${'dl ' + k}><span>${{ a: '+', d: '−' }[k] || ''}</span><code>${t || ' '}</code></div>`)}${rows.length > show.length && html`<button class="link" onClick=${() => setAll(true)}>${t`Show ${rows.length - show.length} more lines`}</button>`}</div>`;
}
