import { S, set, mount, call, run, toast, go, back, forward, openSession, html, t, lang, render, useState, useEffect, Component, Icon, Logo, acc, when, base, Dialog, choice } from './lib.js';
import { theme, celebrate, sound, Head, Badge } from './fx.js';
import { Transcript, Composer, Ask, Todo, Home, Perch } from './chat.js';
import { Sidebar, Search } from './side.js';
import { Pane, tabs, termData } from './pane.js';
import { Settings, Plugins, Projects, Library, Tasks, Archive, AddAccount, Skills } from './pages.js';
import { Season } from './season.js';
import { Report } from './phone.js';
import { Rewind } from './rewind.js';
import { BattlePage } from './battle.js';
import { NightPage } from './night.js';
import { WrappedPage } from './wrapped.js';

function Header({ s }) {
  const [edit, setEdit] = useState(false), a = acc(s?.acc), c = s?.context, pct = c?.max ? Math.min(100, Math.round(c.used / c.max * 100)) : null;
  return html`<header class="head-bar">${!S.config.sidebar && html`<button class="ib" aria-label="Show sidebar" title="Sidebar (Ctrl+B)" onClick=${() => run('config', { sidebar: true })}><${Icon} n="panel-left" /></button>`}
    ${s ? html`${a && html`<${Badge} p=${a.provider} s=${16} />`}${edit ? html`<input class="inp ttl" value=${s.title} ref=${e => e && !e._f && (e._f = 1, e.focus(), e.select())} onBlur=${e => { setEdit(false); const v = e.target.value.trim(); if (v && v !== s.title) run('update', s.id, { title: v }); }} onKeyDown=${e => (e.key === 'Enter' || e.key === 'Escape') && e.target.blur()} />` : html`<button class="ttl" title="Rename" onClick=${() => setEdit(true)}>${s.title}</button>`}` : html`<span class="ttl mute">${{ home: S.tab === 'chat' ? t('New chat') : t('New session') }[S.view.page] || ''}</span>`}
    <i class="dragz"></i>
    ${s && html`${pct !== null && html`<span class=${'ctx' + (pct > 80 ? ' hot' : '')} title=${t`Context: ${Math.round(c.used / 1000)}k of ${Math.round(c.max / 1000)}k tokens`}><i style=${`--v:${pct}`}></i>${pct}%</span>`}<span class="tabs">${tabs().map(([id, icon, l]) => html`<button class=${'ib' + (S.pane === id ? ' on' : '')} aria-pressed=${S.pane === id} aria-label=${l} title=${l} onClick=${() => set({ pane: S.pane === id ? null : id })}><${Icon} n=${icon} /></button>`)}</span>`}
  </header>`;
}
function Waiting({ s }) {
  const [, tick] = useState(0); useEffect(() => { const i = setInterval(() => tick(x => x + 1), 20000); return () => clearInterval(i); }, []);
  return html`<div class="wait"><${Icon} n="clock" /><div class="grow"><b>All accounts are empty right now.</b><span>${S.config.autoResume ? t`It continues by itself ${when(s.waitUntil)}.` : t`Free again ${when(s.waitUntil)}.`}</span></div><button class="btn s pc" onClick=${() => set({ adding: true })}>Add account</button>${!S.config.autoResume && html`<button class="btn s" onClick=${() => run('resume', s.id)}>Continue</button>`}<button class="btn s" onClick=${() => run('interrupt', s.id)}>Don’t wait</button></div>`;
}
function Session({ s }) {
  const o = S.open[s.id], todo = o?.events.find(e => e.type === 'todo'), busy = ['running', 'asking'].includes(s.state), finish = s.state === 'idle' && S.finishes.get(s.id);
  return html`<main class=${'sess' + (finish ? ' ready' : '')}>${finish && html`<${FinishScreen} sid=${s.id} key=${finish} />`}<${Season} ai=${acc(s.acc)?.provider} target=".dock > :not(.perch)" /><${Transcript} sid=${s.id} key=${s.id} /><div class="dock"><${Perch} a=${acc(s.acc)} busy=${s.state === 'running'} />${o?.asks.map(a => html`<${Ask} key=${a.id} sid=${s.id} a=${a} />`)}${s.state === 'waiting' && html`<${Waiting} s=${s} />`}${todo?.items?.length > 0 && html`<${Todo} items=${todo.items} busy=${busy} />`}${s.queue?.length > 0 && html`<div class="queue">${s.queue.map(q => html`<span class="chip"><${Icon} n="clock" s=${13} /><span class="ell">${q.text}</span>${S.night && html`<button class="now" title="Send now" onClick=${() => run('sendNow', s.id, q.qid)}><${Icon} n="zap" s=${12} />Send now</button>`}<button aria-label="Remove" onClick=${() => run('unqueue', s.id, q.qid)}><${Icon} n="x" s=${12} /></button></span>`)}</div>`}<${Composer} s=${s} /></div></main>`;
}
function clearFinish(sid) {
  if (S.finishes.delete(sid)) set();
}
// Any click or key in the window brings the normal background back.
function FinishScreen({ sid }) {
  const [phase, setPhase] = useState('pending');
  useEffect(() => {
    let timer, arm;
    const clear = () => clearFinish(sid);
    function enter() {
      if (!document.hasFocus() || document.hidden) return;
      removeEventListener('focus', enter);
      document.removeEventListener('visibilitychange', enter);
      setPhase('large');
      timer = setTimeout(() => setPhase('pattern'), 60000);
      // The click that brings the window to the front must not remove the word before anyone has seen it.
      arm = setTimeout(() => { addEventListener('pointerdown', clear, true); addEventListener('keydown', clear, true); }, 300);
    }
    addEventListener('focus', enter);
    document.addEventListener('visibilitychange', enter);
    enter();
    return () => {
      clearTimeout(timer);
      clearTimeout(arm);
      removeEventListener('pointerdown', clear, true);
      removeEventListener('keydown', clear, true);
      removeEventListener('focus', enter);
      document.removeEventListener('visibilitychange', enter);
    };
  }, []);
  if (phase === 'pending') return null;
  if (phase === 'pattern') return html`<div class="fin-pattern" aria-hidden="true"></div>`;
  return html`<div class="fin fin-in" aria-hidden="true"><b>${[...'FINISHED'].map((c, i) => html`<i style=${`animation-delay:${i * 45}ms`}>${c}</i>`)}</b></div>`;
}
function FinishBanner({ notice }) {
  useEffect(() => {
    const timer = setTimeout(() => { if (S.finishNotice === notice) set({ finishNotice: null }); }, 6000);
    return () => clearTimeout(timer);
  }, [notice]);
  const open = () => {
    const s = S.sessions[notice.sid];
    if (s) { set({ tab: s.kind }); go({ page: 'session', id: s.id }); }
    set({ finishNotice: null });
  };
  return html`<div class="finish-banner"><button class="finish-open" onClick=${open}><img src="icon.png" alt="" /><span role="status"><strong>FINISHED</strong><small class="ell">${notice.title}</small></span></button><button class="ib" aria-label="Close" onClick=${() => set({ finishNotice: null })}><${Icon} n="x" /></button></div>`;
}
class Guard extends Component {
  componentDidCatch(e) { console.error(e); this.setState({ e }); }
  componentDidUpdate(p) { if (this.state.e && p.k !== this.props.k) this.setState({ e: null }); }
  render({ children }, { e }) { return e ? html`<main class="page"><div class="nothing"><p>${t`Something went wrong here: ${e.message}`}</p><button class="btn" onClick=${() => this.setState({ e: null })}>Try again</button></div></main>` : children; }
}
const PAGES = { skills: Skills, settings: Settings, plugins: Plugins, projects: Projects, library: Library, tasks: Tasks, archive: Archive, home: Home, battle: BattlePage, night: NightPage, wrapped: WrappedPage };
/** Phone only: the PC does not answer, or it no longer knows this phone. */
const Offline = () => html`<div class="offline" role="status"><${Icon} n="triangle-alert" s=${15} /><span>${S.offline === 'unknown' ? t('This PC does not know the phone any more. Please connect it again.') : t('No connection to your PC. Trying again …')}</span>${S.offline === 'unknown' && html`<button class="btn s" onClick=${() => run('forget')}>Connect again</button>`}</div>`;
function App() {
  const v = S.view, s = v.page === 'session' ? S.sessions[v.id] : null, P = PAGES[v.page] || Home;
  useEffect(() => { theme(acc(s ? s.acc : S.draft.acc)?.provider || 'none'); });
  return html`<div class=${'app' + (S.config.sidebar ? '' : ' slim') + (S.config.animations === false ? ' still' : '')}>${S.config.sidebar && html`<${Sidebar} />`}<div class="body"><${Header} s=${s} />${S.offline && html`<${Offline} />`}<div class="main"><${Guard} k=${JSON.stringify(v)}>${s ? html`<${Session} s=${s} key=${s.id} />` : html`<${P} key=${v.page} />`}</${Guard}>${s && S.pane && html`<${Pane} s=${s} />`}</div></div>
    ${S.search && html`<${Search} />`}${S.adding && html`<${AddAccount} />`}${S.report && html`<${Report} />`}${S.rewind && html`<${Rewind} key=${S.rewind.id} />`}${S.confirm && html`<${Dialog} title=${S.confirm.title} onClose=${() => set({ confirm: null })} foot=${html`<button class="btn" onClick=${() => set({ confirm: null })}>Cancel</button><button class="btn danger pri" autofocus onClick=${() => { const c = S.confirm; set({ confirm: null }); c.go(); }}>${S.confirm.yes}</button>`}><p>${S.confirm.text}</p></${Dialog}>`}
    ${S.finishNotice && S.config.notify && html`<${FinishBanner} notice=${S.finishNotice} />`}
    <div class="toasts" role="status">${S.toasts.map(x => html`<div key=${x.id} class=${'toast t-' + x.level}><${Icon} n=${x.level === 'error' ? 'triangle-alert' : x.level === 'switch' ? 'refresh-cw' : 'check'} s=${16} /><span>${x.text}</span></div>`)}</div></div>`;
}

// ---------- Events from the main process ----------
const H = {
  accounts: d => set({ accounts: d }), plugins: d => { set({ plugins: d }); skills(); }, sessions: d => set({ sessions: Object.fromEntries(d.map(s => [s.id, s])) }), changed: id => { if (S.view.id === id || (S.view.page === 'battle' && S.sessions[id]?.battle?.id === S.view.id)) openSession(id); else delete S.open[id]; }, projects: d => set({ projects: d }), tasks: d => set({ tasks: d }),
  config: d => { document.documentElement.dataset.theme = d.theme; set({ config: d.config }); },
  session: d => { S.sessions[d.id] = d; if (d.state !== 'idle') { clearFinish(d.id); if (S.finishNotice?.sid === d.id) set({ finishNotice: null }); } const o = S.open[d.id]; if (o && !['running', 'asking'].includes(d.state)) { o.live.clear(); o.status = null; o.asks = []; } if ((S.view.id === d.id || (S.view.page === 'battle' && S.view.id === d.battle?.id)) && d.unread && document.hasFocus()) { d.unread = false; run('update', d.id, { unread: false }); } set(); },
  removed: id => { clearFinish(id); if (S.finishNotice?.sid === id) set({ finishNotice: null }); delete S.sessions[id]; delete S.open[id]; set(); },
  event: ({ sid, ev }) => { const o = S.open[sid]; if (!o) return; const i = o.events.findIndex(e => e.id === ev.id); o.events = i < 0 ? [...o.events, ev] : o.events.map((e, n) => n === i ? ev : e); o.live.delete(ev.id); o.status = null; o.rev = (o.rev || 0) + 1; set(); },
  delta: d => { const o = S.open[d.sid]; if (!o) return; const l = o.live.get(d.id); o.live.set(d.id, { kind: d.kind, text: (l?.text || '') + d.text }); set(); },
  status: d => { const o = S.open[d.sid]; if (o) { o.status = d.text; set(); } },
  commands: d => { const o = S.open[d.sid]; if (o) { o.commands = d.commands; set(); } },
  ask: d => { const o = S.open[d.sid]; if (o && !o.asks.some(a => a.id === d.ask.id)) o.asks = [...o.asks, d.ask]; sound('ask'); set(); },
  answered: d => { const o = S.open[d.sid]; if (o) { o.asks = o.asks.filter(a => a.id !== d.id); set(); } },
  finished: d => { if (d.state === 'idle') { sound('done'); const b = S.sessions[d.sid]?.battle; if (!b || b.picked) S.finishes.set(d.sid, S.sessions[d.sid]?.stop?.ts || Date.now());
    set({ finishNotice: S.config.notify && document.hasFocus() ? d : null }); } }, switched: d => { sound('switch'); toast(d.reason === 'auth' ? t`${d.from?.name || 'AI'} is signed out. ${d.to.name} takes over.` : t`${d.from?.name || 'AI'} is empty. ${d.to.name} takes over.`, 'switch'); },
  night: d => set({ night: d }), nightDone: d => { sound('huge'); toast(t`The night shift is finished: ${d.done} of ${d.all} tasks done`); }, page: p => go({ page: p }),
  reset: celebrate, login: d => { S.login = { ...S.login, [d.id]: { ...S.login[d.id], ...d } }; set(); }, term: termData, phone: d => set({ phones: d }), link: d => set({ offline: d.online ? null : d.code || 'offline' }), toast: d => toast(d.text, d.level), goto: id => { const s = S.sessions[id]; if (s) set({ tab: s.kind }); go({ page: 'session', id }); },
};
window.jump.on((type, d) => H[type]?.(d));

addEventListener('keydown', e => {
  const k = e.key.toLowerCase(), c = e.ctrlKey && !e.altKey, stop = f => { e.preventDefault(); f(); };
  if (c && k === 'n') stop(() => go({ page: 'home' })); else if (c && k === 'k') stop(() => set({ search: !S.search })); else if (c && k === 'b') stop(() => run('config', { sidebar: !S.config.sidebar })); else if (c && k === ',') stop(() => go({ page: 'settings' }));
  else if (e.altKey && k === 'arrowleft') stop(back); else if (e.altKey && k === 'arrowright') stop(forward);
  else if (k === 'escape' && S.view.page === 'session' && !document.querySelector('dialog[open],.pop') && !e.defaultPrevented) { const s = S.sessions[S.view.id]; if (['running', 'asking'].includes(s?.state)) run('interrupt', s.id); }
});
addEventListener('mouseup', e => { if (e.button === 3) back(); if (e.button === 4) forward(); });
document.addEventListener('visibilitychange', () => { if (!document.hidden) pullMissed(); });
const skills = () => call('skills').then(l => set({ skills: l }), () => {});
const pullMissed = () => call('missed').then(l => l.forEach(celebrate), () => {});

const st = await call('state');
document.documentElement.dataset.theme = st.theme; document.documentElement.lang = lang;
Object.assign(S, { ...st, sessions: Object.fromEntries(st.sessions.map(s => [s.id, s])), draft: { acc: st.config.acc || st.accounts[0]?.id, mode: st.config.mode, cwd: null, models: {}, efforts: {} }, ready: true });
mount(() => { if (!acc(S.draft.acc) && S.accounts.length) S.draft.acc = S.config.acc && acc(S.config.acc) ? S.config.acc : S.accounts[0].id; render(html`<${App} />`, document.getElementById('app')); });
set(); skills(); setTimeout(pullMissed, 900);
if (location.hash === '#debug') window.J = { S, set, go, celebrate, theme, H };
