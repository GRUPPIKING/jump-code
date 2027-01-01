import { S, set, call, run, toast, go, html, t, useState, useEffect, useRef, useMemo, Component, Icon, Logo, AI, acc, plan, EFFORT, MODES, base, when, clock, dur, choice, niceModel, md, Pop, Diff, diffLines, count, greeting, pickAi } from './lib.js';
import { Head, theme } from './fx.js';
import { Effort, effortName } from './effort.js';
import { DuoButton, DuoPicker, DuoStep } from './duo.js';
import { BattleButton, BattlePicker, rival } from './battle.js';
import { RewindRow } from './rewind.js';
import { show as play } from './show.js';
import { Season } from './season.js';

// ================= Transcript =================
const KIND = { read: 'eye', edit: 'pencil', run: 'terminal', search: 'search', web: 'globe', agent: 'bot', skill: 'star', mcp: 'plug', plan: 'map', ask: 'message-circle-question-mark', image: 'image', other: 'wrench', pc: 'monitor' };
const isPc = e => /^mcp__pc__|^pc[:_]/.test(e.name || '') || /^pc: /.test(e.title || '');

const Num = ({ a, d }) => html`${a > 0 && html`<span class="plus">+${a}</span>`}${d > 0 && html`<span class="minus">−${d}</span>`}`;
function Tool({ e, kids }) {
  const [open, setOpen] = useState(false), [a, d] = e.kind === 'edit' ? count(e.diff) : [0, 0];
  const cmd = e.kind === 'run' && e.input?.command, body = cmd || e.output || e.diff?.length || kids?.length || (e.input && Object.keys(e.input).length);
  return html`<div class=${'tool ' + e.status}>
    <button class="tool-h" disabled=${!body} aria-expanded=${open} onClick=${() => setOpen(!open)}>
      ${e.status === 'running' ? html`<span class="spin"></span>` : html`<${Icon} n=${e.status === 'error' ? 'triangle-alert' : isPc(e) ? 'monitor' : KIND[e.kind] || 'wrench'} s=${14} />`}
      <span class="tool-t">${e.title || e.name}</span><${Num} a=${a} d=${d} />${e.status === 'stopped' && html`<span class="mute">interrupted</span>`}
      ${body && html`<${Icon} n="chevron-right" s=${13} c=${'chev' + (open ? ' down' : '')} />`}
    </button>
    ${open && html`<div class="tool-b">
      ${kids?.map(k => html`<${Tool} key=${k.id} e=${k} />`)}
      ${cmd && html`<pre class="cmd">${cmd}</pre>`}
      ${e.diff?.map(x => html`<div class="diff-f"><div class="diff-n" title=${x.path}>${base(x.path)}</div><${Diff} d=${x} /></div>`)}
      ${!cmd && !e.diff?.length && !kids?.length && e.input && html`<pre>${JSON.stringify(e.input, null, 2).slice(0, 3000)}</pre>`}
      ${e.output && !(e.kind === 'edit' && e.status === 'done') && html`<pre class="out">${e.output}</pre>`}
    </div>`}
  </div>`;
}
const WORDS = { read: [t('file read'), t('files read')], edit: [t('file changed'), t('files changed')], run: [t('command run'), t('commands run')], search: [t('search'), t('Search')], web: [t('web page visited'), t('web pages visited')], agent: [t('subagent'), t('subagents')], pc: [t('PC action'), t('PC actions')], other: [t('step'), t('steps')] };
function summary(list) {
  const n = {}; for (const e of list) if (e.type === 'tool') { const k = isPc(e) ? 'pc' : WORDS[e.kind] ? e.kind : 'other'; n[k] = (n[k] || 0) + 1; }
  return Object.entries(n).map(([k, v]) => `${v} ${WORDS[k][v > 1 ? 1 : 0]}`).join(', ') || t('Thought it through');
}
function Group({ list, kids, last }) {
  const running = list.find(e => e.status === 'running'), [open, setOpen] = useState(null), show = open ?? (!!running && last);
  const edits = list.filter(e => e.kind === 'edit' && e.status === 'done'), [a, d] = count(edits.flatMap(e => e.diff || []));
  if (list.length === 1 && list[0].type === 'tool') return html`<div class="group"><${Tool} e=${list[0]} kids=${kids[list[0].id]} /></div>`;
  return html`<div class="group"><button class="group-h" aria-expanded=${show} onClick=${() => setOpen(!show)}>${running ? html`<span class="spin"></span>` : null}<span>${summary(list)}</span><${Num} a=${a} d=${d} /><${Icon} n="chevron-right" s=${13} c=${'chev' + (show ? ' down' : '')} /></button>
    ${show && html`<div class="group-b">${list.map(e => e.type === 'thinking' ? html`<${Thinking} key=${e.id} text=${e.text} />` : html`<${Tool} key=${e.id} e=${e} kids=${kids[e.id]} />`)}</div>`}</div>`;
}
function Thinking({ text, live }) {
  const [open, setOpen] = useState(false);
  return html`<div class="think"><button class="tool-h" aria-expanded=${open} onClick=${() => setOpen(!open)}><${Icon} n="brain" s=${14} c=${live ? 'pulse' : ''} /><span class="tool-t">${live ? t('Thinking') : t('Thoughts')}</span><${Icon} n="chevron-right" s=${13} c=${'chev' + (open ? ' down' : '')} /></button>${open && html`<div class="think-b">${text}</div>`}</div>`;
}
const REASON = { limit: t('Limit reached'), auth: t('Sign-in expired'), manual: t('Switched by you') };
const Thumb = ({ a }) => { const [src, setSrc] = useState(null); useEffect(() => { if (/^image/.test(a.mime)) call('thumb', a.path).then(setSrc, () => {}); }, [a.path]); return src ? html`<img class="thumb" src=${src} alt=${a.name} />` : html`<span class="chip"><${Icon} n="file" s=${13} />${a.name}</span>`; };

/** A row only re-renders when its event changed. */
class Row extends Component {
  shouldComponentUpdate(p) { return p.e !== this.props.e || p.last !== this.props.last; }
  render({ e, sid, last }) {
    if (e.type === 'user') return html`<div class="user"><div class="bubble">${e.attachments?.length ? html`<div class="atts">${e.attachments.map(a => html`<${Thumb} a=${a} />`)}</div>` : null}<div class="utext">${e.text}</div></div><div class="mini"><span>${clock(e.ts)}</span><button class="ib s" aria-label="Copy" onClick=${() => { run('copy', e.text); toast(t('Copied')); }}><${Icon} n="copy" s=${13} /></button>${e.snaps?.length > 0 && e.seq > (S.sessions[sid]?.rewindFrom || 0) && html`<button class="ib s" aria-label="Rewind files" title="Put the files back to how they were before this message" onClick=${() => set({ rewind: { sid, id: e.id } })}><${Icon} n="history" s=${13} /></button>`}</div></div>`;
    if (e.type === 'text') return html`<div class="msg"><div class="md" dangerouslySetInnerHTML=${{ __html: md(e.text) }}></div>${e.partial && html`<span class="mute">Interrupted here</span>`}</div>`;
    if (e.type === 'switch') return html`<div class="switch-ev"><span class="line"></span><span class="hop"><${Logo} p=${e.fromProvider} s=${18} /><b>${e.fromName}</b><${Icon} n="arrow-right" s=${14} /><${Logo} p=${e.toProvider} s=${18} /><b>${e.toName}</b></span><button class="link" onClick=${() => set({ pane: 'protocol' })}>${REASON[e.reason] || t('Switched')} · ${t('protocol handed over')}</button><span class="line"></span></div>`;
    if (e.type === 'duo') return html`<${DuoStep} e=${e} />`;
    if (e.type === 'rewind') return html`<${RewindRow} e=${e} sid=${sid} />`;
    if (e.type === 'notice') return html`<div class=${'notice ' + (e.level || '')}><${Icon} n=${e.level === 'error' ? 'triangle-alert' : e.level === 'note' ? 'scroll-text' : 'info'} s=${15} /><div>${e.level === 'note' && html`<b>Handover note for the next AI</b>`}<div style="white-space:pre-wrap">${e.text}</div></div></div>`;
    if (e.type === 'stop') return ['limit', 'auth', 'now'].includes(e.reason) ? null : html`<div class=${'notice ' + (e.reason === 'error' ? 'error' : '')}><${Icon} n=${e.reason === 'error' ? 'triangle-alert' : 'square'} s=${15} /><div style="white-space:pre-wrap">${e.reason === 'error' ? e.detail || t('Something went wrong.') : t('Stopped.')}</div>${last && html`<button class="btn s" onClick=${() => run('resume', sid)}>Continue</button>`}</div>`;
    if (e.type === 'turn') return html`<div class="turn-ev"><span>${dur(e.ms)}</span>${S.phone && html`<button class="ib s" aria-label="Report this answer" onClick=${() => { const l = S.open[sid].events; set({ report: { text: l.slice(0, l.indexOf(e)).findLast(x => x.type === 'text')?.text || '' } }); }}><${Icon} n="flag" s=${13} /></button>`}</div>`;
    return null;
  }
}

export function Transcript({ sid }) {
  const o = S.open[sid], s = S.sessions[sid], box = useRef(), stick = useRef(true), [away, setAway] = useState(false);
  const { rows, kids } = useMemo(() => {
    const rows = [], kids = {}; let g = null;
    for (const e of o?.events || []) {
      if (e.type === 'todo') continue;
      if (e.parent) { (kids[e.parent] ||= []).push(e); continue; }
      if (e.type === 'tool' || e.type === 'thinking') { if (!g) rows.push(g = { key: 'g' + e.id, list: [] }); g.list.push(e); continue; }
      g = null; rows.push({ key: e.id, e });
    }
    return { rows, kids };
  }, [o?.events, o?.rev]);
  const [older, setOlder] = useState(0), from = Math.max(0, rows.length - 140 - older), shown = rows.slice(from), live = o ? [...o.live.entries()] : [];
  useEffect(() => setOlder(0), [sid]);
  useEffect(() => { stick.current = true; }, [sid]);
  useEffect(() => { const b = box.current; if (b && stick.current) b.scrollTop = b.scrollHeight; });
  if (!o) return html`<div class="scroll center"><${Head} s=${44} busy=${true} /></div>`;
  const busy = ['running', 'asking'].includes(s.state);
  return html`<div class="scroll" ref=${box} onScroll=${e => { const b = e.currentTarget, near = b.scrollHeight - b.scrollTop - b.clientHeight < 80; stick.current = near; if (away === near) setAway(!near); }}>
    <div class="col">
      ${from > 0 && html`<button class="link pad" onClick=${() => { stick.current = false; const b = box.current, h = b.scrollHeight; setOlder(older + 200); setTimeout(() => { b.scrollTop += b.scrollHeight - h; }, 40); }}>Show earlier messages</button>`}${shown.map((r, i) => r.list ? html`<${Group} key=${r.key} list=${r.list} kids=${kids} last=${i === shown.length - 1} />` : html`<${Row} key=${r.key} e=${r.e} sid=${sid} last=${i === shown.length - 1 && !busy} />`)}
      ${s.src && !s.src.copied && html`<div class="notice"><${Icon} n="download" s=${15} /><div>${s.src.kind === 'codex' ? t('This chat comes from Codex.') : t('This chat comes from Claude.')} ${t('Write a message to continue it here with any AI. The original stays unchanged.')}</div></div>`}
      ${live.map(([id, l]) => l.kind === 'thinking' ? html`<${Thinking} key=${id} text=${l.text} live />` : html`<div class="msg live" key=${id}><div class="md" dangerouslySetInnerHTML=${{ __html: md(l.text, true) }}></div></div>`)}
      ${busy && html`<div class="working"><${Head} s=${20} busy=${s.state === 'running'} /><span class="shine">${s.state === 'asking' ? t('Waiting for you') : o.status || (live.length ? t('Writing') : t('Working'))}</span><${Elapsed} from=${s.runningSince} /></div>`}
    </div>
    ${away && html`<button class="to-end" aria-label="Scroll down" onClick=${() => { stick.current = true; box.current.scrollTo({ top: 1e9, behavior: 'smooth' }); }}><${Icon} n="arrow-up" c="flip" /></button>`}
  </div>`;
}
function Elapsed({ from }) { const [, tick] = useState(0); useEffect(() => { const i = setInterval(() => tick(x => x + 1), 1000); return () => clearInterval(i); }, []); return from ? html`<span class="mute">${dur(Date.now() - from)}</span>` : null; }

// ================= Questions to the user =================
export function Ask({ sid, a }) {
  const done = x => run('answer', sid, a.id, x);
  return a.kind === 'question' ? html`<${Question} a=${a} done=${done} />` : a.kind === 'plan' ? html`<${Plan} a=${a} done=${done} />` : html`<${Permission} a=${a} done=${done} />`;
}
function Permission({ a, done }) {
  const [text, setText] = useState(''), first = useRef(); useEffect(() => { first.current?.focus(); }, [a.id]);
  return html`<div class="ask" role="alertdialog" aria-label="Permission"><div class="ask-h"><${Icon} n=${a.tool === 'pc' ? 'monitor' : KIND[a.tool] || 'shield'} s=${16} /><b>${a.title}</b></div>${a.reason && html`<p class="mute">${a.reason}</p>`}
    ${a.diff?.some(d => d.patch || d.new || d.old) ? html`<div class="ask-d">${a.diff.map(d => html`<div class="diff-n">${d.path}</div><${Diff} d=${d} max=${60} />`)}</div>` : a.detail && html`<pre class="ask-d">${a.detail}</pre>`}
    <div class="ask-f"><button ref=${first} class="btn pri" onClick=${() => done({ allow: true })}>Allow</button>${a.always && html`<button class="btn" onClick=${() => done({ allow: true, always: true })}>Always allow</button>`}<button class="btn" onClick=${() => done({ allow: false, text })}>Deny</button><input class="inp" placeholder="When denying: what should the AI do instead?" value=${text} onInput=${e => setText(e.target.value)} onKeyDown=${e => e.key === 'Enter' && text && done({ allow: false, text })} /></div></div>`;
}
function Question({ a, done }) {
  const [sel, setSel] = useState({}), [own, setOwn] = useState({}), pick = (q, l) => setSel(s => { const c = s[q.id] || []; return { ...s, [q.id]: q.multi ? (c.includes(l) ? c.filter(x => x !== l) : [...c, l]) : [l] }; });
  const answers = Object.fromEntries(a.questions.map(q => [q.id, [...(sel[q.id] || []), ...(own[q.id]?.trim() ? [own[q.id].trim()] : [])]])), ok = a.questions.every(q => answers[q.id].length);
  return html`<div class="ask" role="dialog" aria-label="Question">${a.questions.map(q => html`<fieldset><legend>${q.header && html`<span class="tag">${q.header}</span>`}${q.question}</legend>${q.options.map(o => html`<button class=${'opt' + (sel[q.id]?.includes(o.label) ? ' on' : '')} role=${q.multi ? 'checkbox' : 'radio'} aria-checked=${!!sel[q.id]?.includes(o.label)} onClick=${() => { pick(q, o.label); if (!q.multi) setOwn(x => ({ ...x, [q.id]: '' })); }}><b>${o.label}</b>${o.desc && html`<span>${o.desc}</span>`}</button>`)}<input class="inp" placeholder="Your own answer" value=${own[q.id] || ''} onInput=${e => { const v = e.target.value; setOwn(x => ({ ...x, [q.id]: v })); if (!q.multi && v) setSel(s => ({ ...s, [q.id]: [] })); }} /></fieldset>`)}
    <div class="ask-f"><button class="btn pri" disabled=${!ok} onClick=${() => done({ answers })}>Answer</button><button class="btn" onClick=${() => done(null)}>Skip</button></div></div>`;
}
function Plan({ a, done }) {
  const [text, setText] = useState('');
  return html`<div class="ask"><div class="ask-h"><${Icon} n="map" /><b>Plan</b></div><div class="ask-d md" dangerouslySetInnerHTML=${{ __html: md(a.plan) }}></div>
    <div class="ask-f"><button class="btn pri" onClick=${() => done({ allow: true, mode: 'edits' })}>Start</button><button class="btn" onClick=${() => done({ allow: true, mode: 'ask' })}>Start, but ask first</button><input class="inp" placeholder="What should change in the plan?" value=${text} onInput=${e => setText(e.target.value)} onKeyDown=${e => e.key === 'Enter' && text && done({ allow: false, text })} /><button class="btn" onClick=${() => done({ allow: false, text })}>${text ? t('Change plan') : t('Keep planning')}</button></div></div>`;
}

export function Todo({ items, busy }) {
  const [open, setOpen] = useState(false), n = items.filter(x => x.status === 'completed').length, cur = items.find(x => x.status === 'in_progress');
  if (!busy && n === items.length) return null;
  return html`<div class="todo"><button class="todo-h" aria-expanded=${open} onClick=${() => setOpen(!open)}><${Icon} n="list-todo" s=${15} /><span>${t`${n} of ${items.length}`}</span><span class="todo-c">${cur?.text || ''}</span><i class="todo-bar"><i style=${`width:${n / items.length * 100}%`}></i></i><${Icon} n="chevron-right" s=${13} c=${'chev' + (open ? ' down' : '')} /></button>${open && html`<ul>${items.map(x => html`<li class=${x.status}><${Icon} n=${x.status === 'completed' ? 'circle-check' : x.status === 'in_progress' ? 'circle-dot' : 'circle'} s=${15} />${x.text}</li>`)}</ul>`}</div>`;
}

// ================= AI picker =================
const canUltra = (s, a, c) => a?.provider === 'claude' && (s ? s.kind : S.tab) !== 'chat' && !!c.model?.efforts?.includes('xhigh');
const Bar = ({ v, p }) => html`<i class=${'bar ai-' + p}><i class=${v >= 90 ? 'hot' : ''} style=${`width:${v}%`}></i></i>`;
// AIs without levels have no slider, so their animation runs when you switch to them: big once per start, then small.
const met = new Set();
function hello(x, r) { play(x.provider, met.has(x.provider) ? .7 : 1, r.left + 20, r.top + 12); met.add(x.provider); }
export function AiPicker({ s, onClose, anchor }) {
  const cur = acc(s ? s.acc : S.draft.acc), [show, setShow] = useState(cur?.id), a = acc(show) || cur, c = choice(s, a), [more, setMore] = useState(false), [q, setQ] = useState('');
  const apply = (id, patch, e) => {
    const r = e?.currentTarget?.getBoundingClientRect?.(); if (id !== cur?.id) theme(acc(id)?.provider, r?.left + 20, r?.top + 12);
    if (id !== cur?.id && r && ['gemini', 'opencode'].includes(acc(id)?.provider) && !choice(s, acc(id)).model?.efforts?.length) hello(acc(id), r);
    pickAi(s, id, patch);
  };
  const std = a?.models?.find(m => m.id === 'default'), all = (a?.models || []).filter(m => m.id === c.id || !std || m === std || niceModel(m) !== niceModel(std)), list = all.filter(m => q ? (m.name + m.id).toLowerCase().includes(q.toLowerCase()) : more || !m.more || m.id === c.id).slice(0, 80);
  return html`<${Pop} onClose=${onClose} cls=${'ai-pop ' + anchor} label="Choose an AI">
    <div class="ai-l" role="listbox" aria-label="Accounts">${S.accounts.filter(x => x.enabled !== false).map(x => { const w = x.usage?.windows?.filter(y => !y.scope) || [], worst = Math.max(0, ...w.map(y => y.used)); return html`<button role="option" aria-selected=${x.id === cur?.id} class=${'ai-r ai-' + x.provider + (x.id === show ? ' see' : '') + (x.id === cur?.id ? ' on' : '')} onMouseEnter=${() => setShow(x.id)} onFocus=${() => setShow(x.id)} onClick=${e => apply(x.id, {}, e)}><${Logo} p=${x.provider} s=${20} /><span class="ai-n"><b>${x.name}</b><small>${x.loggedIn === false ? t('signed out') : x.limitedUntil ? t`empty, free ${when(x.limitedUntil)}` : [plan(x), x.email].filter(Boolean).join(' · ') || AI[x.provider]}</small>${w.length ? html`<${Bar} v=${worst} p=${x.provider} />` : null}</span>${x.id === cur?.id && html`<${Icon} n="check" s=${15} />`}</button>`; })}
      <button class="ai-add pc" onClick=${() => { onClose(); set({ adding: true }); }}><${Icon} n="plus" s=${15} />Add account</button></div>
    ${a && html`<div class="ai-m">${all.length > 14 && html`<input class="inp" placeholder="Search models" value=${q} onInput=${e => setQ(e.target.value)} />`}<div class="ai-ms" role="listbox" aria-label="Models">${list.map(m => html`<button role="option" aria-selected=${m.id === c.id} class=${'mod' + (m.id === c.id ? ' on' : '')} onClick=${e => apply(a.id, { model: m.id }, e)}><span><b>${niceModel(m)}</b><small>${m.id === 'default' ? t('Recommended') : m.desc}</small></span>${m.id === c.id && html`<${Icon} n="check" s=${15} />`}</button>`)}${!list.length && html`<p class="mute pad">${all.length ? t('No matches') : t('Models load as soon as the account can be reached.')}</p>`}${!q && !more && all.some(m => m.more && m.id !== c.id) && html`<button class="link pad" onClick=${() => setMore(true)}>More models</button>`}</div>
      ${c.model?.efforts?.length > 0 && html`<div class="eff"><${Effort} key=${a.id} a=${a} levels=${c.model.efforts} value=${c.effort || c.model.effort || 'high'} onPick=${x => apply(a.id, { effort: x })} ultra=${canUltra(s, a, c) && (s || S.draft).ultra} onUltra=${canUltra(s, a, c) && (on => apply(a.id, { ultra: on }))} /></div>`}</div>`}
  </${Pop}>`;
}

// ================= Composer =================
const LOCAL = [{ name: 'account', desc: t('Switch AI or account') }, { name: 'limits', desc: t('Show the usage limits of all accounts') }, { name: 'protocol', desc: t('Show the protocol of this session') }, { name: 'plan', desc: t('Turn plan mode on or off') }, { name: 'duo', desc: t('Let several AIs work together') }, { name: 'battle', desc: t('Let two AIs compete') }, { name: 'night', desc: t('Plan tasks for the night') }, { name: 'terminal', desc: t('Open a terminal') }, { name: 'new', desc: t('New session') }];
/** Everything that can follow a slash: app commands, commands of the AI, and every skill of every plugin. */
function slashList(q, a, native) {
  const lib = (S.skills || []).filter(x => !x.for || x.for === a?.provider), have = new Set(lib.flatMap(x => [x.id, x.skill])), rank = x => (x.name.toLowerCase().startsWith(q) || x.short?.toLowerCase().startsWith(q) ? 0 : x.name.toLowerCase().includes(q) ? 1 : 2);
  const all = [...LOCAL.filter(x => (!S.phone || x.name !== 'terminal') && (S.night || !['battle', 'night'].includes(x.name))).map(x => ({ ...x, local: true, group: t('Jump Code') })), ...native.filter(x => !have.has(x.name) && !have.has(x.name.split(':').pop())).map(x => ({ ...x, group: a?.name || 'AI' })), ...lib.map(x => ({ name: x.id, short: x.skill, desc: x.description, group: x.plugin, skill: true }))];
  const order = [...new Set(['Jump Code', a?.name, 'my-skills', 'jump-skills', ...all.map(x => x.group).sort((x, y) => x.localeCompare(y))])];
  const hit = all.filter(x => !q || (x.name + ' ' + (x.desc || '')).toLowerCase().includes(q));
  return q ? hit.sort((x, y) => rank(x) - rank(y)).slice(0, 80) : hit.sort((x, y) => order.indexOf(x.group) - order.indexOf(y.group));
}
export function Composer({ s }) {
  const key = s?.id || 'new', d = S.texts ||= {}, [text, setT] = useState(d[key] || ''), [files, setFiles] = useState([]), [menu, setMenu] = useState(null), [sug, setSug] = useState(null), [drag, setDrag] = useState(false), ta = useRef(), names = useRef(null);
  const setText = v => { d[key] = v; setT(v); };
  const a = acc(s ? s.acc : S.draft.acc), c = choice(s, a), mode = MODES.find(m => m.id === (s ? s.mode : S.draft.mode)) || MODES[0], busy = s && ['running', 'asking'].includes(s.state), o = s && S.open[s.id], chat = s ? s.kind === 'chat' : S.tab === 'chat';
  useEffect(() => { setT(d[key] || ''); setFiles(S.unsent?.[key] || []); delete S.unsent?.[key]; setSug(null); names.current = null; if (!S.phone) ta.current?.focus(); }, [key]);
  useEffect(() => { const el = ta.current; el.style.height = 'auto'; el.style.height = Math.min(el.scrollHeight, innerHeight * .4) + 'px'; }, [text]);
  useEffect(() => { const f = e => { setText((d[key] ? d[key] + '\n' : '') + e.detail); ta.current?.focus(); }; addEventListener('jump-insert', f); return () => removeEventListener('jump-insert', f); }, [key]);
  const setMode = id => { s ? run('update', s.id, { mode: id }) : set({ draft: { ...S.draft, mode: id } }); };

  async function suggest(v, pos) {
    const before = v.slice(0, pos), slash = /^\/([\w:. -]*)$/.exec(before), at = /(?:^|\s)@([^\s@]*)$/.exec(before);
    if (slash) { const list = slashList(slash[1].toLowerCase(), a, o?.commands?.length ? o.commands : a?.commands || []); return setSug(list.length ? { kind: '/', list, i: 0 } : null); }
    const dir = s ? null : S.draft.cwd;
    if (at && (s || dir)) { names.current ||= s ? await call('files', s.id).catch(() => []) : await call('folderFiles', dir).catch(() => []); const q = at[1].toLowerCase(), list = names.current.filter(f => f.toLowerCase().includes(q)).sort((x, y) => base(y).toLowerCase().startsWith(q) - base(x).toLowerCase().startsWith(q) || x.length - y.length).slice(0, 30).map(f => ({ name: f })); return setSug(list.length ? { kind: '@', list, i: 0, start: pos - at[1].length } : null); }
    setSug(null);
  }
  function local(n) {
    if (n === 'account') setMenu('ai'); else if (n === 'duo') setMenu(chat ? null : 'duo'); else if (n === 'battle') s ? go({ page: 'home' }) : setMenu(chat ? null : 'battle'); else if (n === 'night') go({ page: 'night' }); else if (n === 'limits') S.phone ? go({ page: 'settings', tab: 'usage' }) : set({ usageOpen: true }); else if (n === 'protocol') s && set({ pane: 'protocol' }); else if (n === 'terminal') s && set({ pane: 'terminal' }); else if (n === 'plan') setMode(mode.id === 'plan' ? 'ask' : 'plan'); else if (n === 'new') go({ page: 'home' }); else return false;
    return true;
  }
  function choose(x) {
    if (sug.kind === '/') { setSug(null); if (x.local) { setText(''); return local(x.name); } setText('/' + x.name + ' '); }
    else { const p = ta.current.selectionStart; setText(text.slice(0, sug.start) + x.name + ' ' + text.slice(p)); setSug(null); }
    ta.current.focus();
  }
  async function submit(now) {
    const v = text.trim(); if (!v && !files.length) return;
    if (/^\/\w+$/.test(v) && LOCAL.some(l => l.name === v.slice(1))) { setText(''); return local(v.slice(1)); }
    if (!S.accounts.some(x => x.enabled !== false && x.loggedIn !== false)) { if (!S.phone) set({ adding: true }); return toast(t('Connect an account first.'), 'error'); }
    const msg = { text: v || t('Take a look at the attachment.'), attachments: files, now: now === true && !!busy }, x = S.draft, foe = !s && !chat && S.night && rival();
    let id = s?.id;
    try {
      if (foe?.on) { setText(''); setFiles([]); try { const b = await call('battle', { text: msg.text, attachments: files, cwd: x.cwd, mode: x.mode, sides: [{ acc: x.acc, model: x.models?.[x.acc], effort: x.efforts?.[x.acc] }, foe] }); set({ draft: { ...S.draft, battle: { ...foe, on: false } } }); return go({ page: 'battle', id: b.id }); } catch (e) { setText(v); setFiles(files); return toast(e.message, 'error'); } }
      if (!s) { const n = await call('create', { kind: S.tab, cwd: chat ? null : x.cwd, worktree: !chat && x.worktree, project: x.project, acc: x.acc, model: x.models?.[x.acc], effort: x.efforts?.[x.acc], ultra: x.ultra, duo: x.duo, mode: x.mode }); id = n.id; S.sessions[id] = n; }
      setText(''); setFiles([]); await call('send', id, msg); if (!s) go({ page: 'session', id });
    } catch (e) {
      toast(e.message, 'error'); if (s || !id) { setText(v); return setFiles(files); }
      d[id] = v; (S.unsent ||= {})[id] = files; go({ page: 'session', id }); // the session exists already, so the next try must not make another one
    }
  }
  function onKey(e) {
    if (sug) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); return setSug({ ...sug, i: (sug.i + (e.key === 'ArrowDown' ? 1 : -1) + sug.list.length) % sug.list.length }); }
      if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); return choose(sug.list[sug.i]); }
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); return setSug(null); }
    }
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && !S.phone) { e.preventDefault(); submit(e.ctrlKey); }
    else if (e.key === 'Tab' && e.shiftKey) { e.preventDefault(); setMode(MODES[(MODES.indexOf(mode) + 1) % 4].id); }
  }
  async function take(list) { for (const f of list) { try { const p = window.jump.pathOf(f); const x = p ? await call('attach', p) : await call('paste', await f.arrayBuffer(), f.type || 'image/png'); setFiles(v => [...v, x]); } catch (e) { toast(e.message, 'error'); } } }
  return html`<div class=${'composer-w' + (drag ? ' drag' : '')} onDragOver=${e => { e.preventDefault(); setDrag(true); }} onDragLeave=${e => { if (!e.currentTarget.contains(e.relatedTarget)) setDrag(false); }} onDrop=${e => { e.preventDefault(); setDrag(false); take(e.dataTransfer.files); }}>
    ${!s && html`<${Perch} a=${a} />`}
    ${sug && html`<div class="sug" role="listbox" style=${`--room:${Math.max(160, (ta.current?.closest('.composer').getBoundingClientRect().top || 400) - 62)}px`}>${sug.list.map((x, i) => html`${sug.kind === '/' && !text.slice(1).trim() && x.group !== sug.list[i - 1]?.group && html`<h4>${x.group}<small>${sug.list.filter(y => y.group === x.group).length}</small></h4>`}<button role="option" aria-selected=${i === sug.i} class=${i === sug.i ? 'on' : ''} ref=${el => i === sug.i && el?.scrollIntoView({ block: 'nearest' })} onMouseDown=${e => { e.preventDefault(); choose(x); }}><b>${sug.kind === '/' ? '/' : ''}${x.short || x.name}</b>${x.desc && html`<small>${x.desc}</small>`}${x.skill && text.slice(1).trim() && html`<em>${x.group}</em>`}</button>`)}</div>`}
    <div class="composer">
      ${files.length > 0 && html`<div class="atts">${files.map(f => html`<span class="att"><${Thumb} a=${f} /><button aria-label="Remove" onClick=${() => setFiles(files.filter(x => x !== f))}><${Icon} n="x" s=${11} /></button></span>`)}</div>`}
      <textarea ref=${ta} rows="1" aria-label="Message" placeholder=${s ? (busy ? t('Queue the next message') : t`Reply to ${a?.name || t('the AI')}`) : chat ? t('What would you like to talk about?') : t('Describe a task or ask a question')} value=${text} onInput=${e => { setText(e.target.value); suggest(e.target.value, e.target.selectionStart); }} onKeyDown=${onKey} onPaste=${e => { const f = [...e.clipboardData.files]; if (f.length) { e.preventDefault(); take(f); } }}></textarea>
      <div class="comp-b"><button class="ib" aria-label="Attach files" title="Attach files" onClick=${async () => { const f = await run('pickFiles'); if (f) setFiles(v => [...v, ...f]); }}><${Icon} n="plus" s=${18} /></button>
        ${!chat && html`<span class="rel"><button class=${'mode m-' + mode.id} data-pop onClick=${() => setMenu(menu === 'mode' ? null : 'mode')} title="Shift+Tab switches"><${Icon} n=${mode.icon} s=${14} />${mode.name}</button>${menu === 'mode' && html`<${Pop} onClose=${() => setMenu(null)} cls="up" label="Permissions">${MODES.map(m => html`<button class=${'row' + (m === mode ? ' on' : '')} onClick=${() => { setMode(m.id); setMenu(null); }}><${Icon} n=${m.icon} /><span><b>${m.name}</b><small>${m.desc}</small></span>${m === mode && html`<${Icon} n="check" s=${15} />`}</button>`)}</${Pop}>`}</span>`}
        <span class="grow"></span>
        <button class="ib pc" aria-label="Dictate" title="Dictate (Windows voice typing)" onClick=${() => { ta.current.focus(); run('dictate'); }}><${Icon} n="mic" s=${17} /></button>
        ${busy && S.night && (text.trim() || files.length > 0) && html`<button class="btn s now" title="The AI pauses, reads this and goes on with it (Ctrl+Enter)" onClick=${() => submit(true)}><${Icon} n="zap" s=${13} />Send now</button>`}
        ${busy && !text.trim() && !files.length ? html`<button class="send stop" aria-label="Stop" title="Stop (Esc)" onClick=${() => run('interrupt', s.id)}><${Icon} n="square" s=${14} /></button>` : html`<button class="send" aria-label="Send" title=${busy ? t('Queue the next message') : undefined} disabled=${!text.trim() && !files.length} onClick=${submit}><${Icon} n="arrow-up" s=${18} /></button>`}</div>
    </div>
    <div class="under">${s ? html`<span class="mute ell" title=${s.cwd}>${s.kind === 'chat' ? 'Chat' : s.folder ? html`<${Icon} n=${s.branch ? 'git-branch' : 'folder'} s=${14} />${base(s.folder)}${s.branch ? ' · ' + s.branch : ''}` : t('No folder')}</span>` : chat ? html`<span class="mute">Chat that changes nothing on your PC</span>` : html`<${FolderPick} menu=${menu} setMenu=${setMenu} />`}
      <span class="grow"></span>
      ${!s && !chat && a && S.night && html`<span class="rel"><${BattleButton} onClick=${() => setMenu(menu === 'battle' ? null : 'battle')} />${menu === 'battle' && html`<${BattlePicker} onClose=${() => setMenu(null)} />`}</span>`}
      ${!chat && a && html`<span class="rel"><${DuoButton} s=${s} onClick=${() => setMenu(menu === 'duo' ? null : 'duo')} />${menu === 'duo' && html`<${DuoPicker} s=${s} anchor=${s ? 'up' : 'dn'} onClose=${() => setMenu(null)} />`}</span>`}
      <span class="rel"><button class="pick-ai" data-pop onClick=${() => setMenu(menu === 'ai' ? null : 'ai')}>${a ? html`<${Logo} p=${a.provider} s=${15} /><span>${a.name}</span><b>${c.name}</b>${c.effort && html`<span class="mute">${effortName(a.provider, c.effort)}</span>`}${canUltra(s, a, c) && (s || S.draft).ultra && html`<em class="ultra-t">Ultracode</em>`}` : t('Connect an account')}<${Icon} n="chevron-down" s=${13} /></button>${menu === 'ai' && html`<${AiPicker} s=${s} anchor=${s ? 'up' : 'dn'} onClose=${() => setMenu(null)} />`}</span></div>
  </div>`;
}
function FolderPick({ menu, setMenu }) {
  const d = S.draft, recent = [...new Set(Object.values(S.sessions).sort((a, b) => b.updated - a.updated).map(s => s.folder).filter(Boolean))].slice(0, 7), pick = cwd => { set({ draft: { ...d, cwd, project: null, ...(cwd ? {} : { worktree: false }) } }); setMenu(null); };
  const proj = S.projects.find(p => p.id === d.project);
  return html`<span class="rel"><button class="pick" data-pop onClick=${() => setMenu(menu === 'dir' ? null : 'dir')}><${Icon} n=${d.cwd ? 'folder' : 'square-pen'} s=${14} />${proj ? proj.name : d.cwd ? base(d.cwd) : t('Start from scratch')}<${Icon} n="chevron-down" s=${13} /></button>
    ${menu === 'dir' && html`<${Pop} onClose=${() => setMenu(null)} cls="dn" label="Folder"><button class="row" onClick=${() => pick(null)}><${Icon} n="square-pen" /><span><b>Start from scratch</b><small>An empty folder just for this session</small></span>${!d.cwd && html`<${Icon} n="check" s=${15} />`}</button>${recent.length > 0 && html`<div class="sep"></div>`}${recent.map(f => html`<button class="row" title=${f} onClick=${async () => { const ok = await run('trust', f); if (ok) pick(ok); }}><${Icon} n="folder" /><span><b>${base(f)}</b><small class="ell">${f}</small></span>${d.cwd === f && html`<${Icon} n="check" s=${15} />`}</button>`)}<div class="sep pc"></div><button class="row pc" onClick=${async () => { setMenu(null); const f = await run('pickFolder'); if (f) pick(f); }}><${Icon} n="folder-open" /><span><b>Open folder</b></span></button></${Pop}>`}</span>
    <span class="rel"><button class="pick" data-pop onClick=${() => setMenu(menu === 'env' ? null : 'env')}><${Icon} n=${d.worktree ? 'git-branch' : 'laptop'} s=${14} />${d.worktree ? 'Worktree' : t('Local')}<${Icon} n="chevron-down" s=${13} /></button>
    ${menu === 'env' && html`<${Pop} onClose=${() => setMenu(null)} cls="dn" label="Environment"><button class="row" onClick=${() => { set({ draft: { ...d, worktree: false } }); setMenu(null); }}><${Icon} n="laptop" /><span><b>Local</b><small>Works directly in the folder</small></span>${!d.worktree && html`<${Icon} n="check" s=${15} />`}</button><button class="row" disabled=${!d.cwd} onClick=${() => { set({ draft: { ...d, worktree: true } }); setMenu(null); }}><${Icon} n="git-branch" /><span><b>Worktree</b><small>${d.cwd ? t('A separate copy on its own Git branch') : t('Needs a folder with Git')}</small></span>${d.worktree && html`<${Icon} n="check" s=${15} />`}</button></${Pop}>`}</span>`;
}

/** The head sits on top of the composer and holds the badge of the selected AI. */
export const Perch = ({ a, busy }) => html`<div class="perch"><${Head} s=${30} busy=${busy} />${a && html`<span class="held" key=${a.id}><${Logo} p=${a.provider} s=${15} /></span>`}</div>`;
export const Home = () => html`<main class="home"><${Season} ai=${acc(S.draft.acc)?.provider} target=".composer" /><div class="home-in"><h1>${t`${S.tab === 'chat' ? t('What shall we talk about') : greeting()}, ${S.config.name || S.user}?`}</h1><${Composer} /></div></main>`;
