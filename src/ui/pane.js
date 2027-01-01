import { S, set, call, run, toast, html, t, useState, useEffect, useRef, Icon, base, md, highlight, Diff, count } from './lib.js';
import { Terminal } from './vendor/xterm.js';
import { FitAddon } from './vendor/fit.js';

export const TABS = [['changes', 'pencil', t('Changes')], ['files', 'folder', t('Files')], ['terminal', 'terminal', t('Terminal')], ['preview', 'globe', t('Preview')], ['protocol', 'scroll-text', t('Protocol')]];
export const tabs = () => S.phone ? TABS.filter(([id]) => !['terminal', 'preview'].includes(id)) : TABS;

function Changes({ s }) {
  const [g, setG] = useState(null), [open, setOpen] = useState({}), load = () => call('git', s.id).then(setG, () => setG({ repo: false, files: [] }));
  useEffect(() => { load(); setOpen({}); }, [s.id, s.updated, s.files.length]);
  if (!g) return null;
  const toggle = async f => { if (open[f.path]) return setOpen({ ...open, [f.path]: null }); const p = await run('gitDiff', s.id, f.path, f.code); setOpen({ ...open, [f.path]: { patch: p || t('(no text changes)') } }); };
  if (g.repo) return html`<div class="pn"><div class="pn-h"><${Icon} n="git-branch" s=${14} /><b>${g.branch || t('no branch')}</b><span class="mute">${t`${g.files.length} changed`}</span><span class="grow"></span><button class="btn s" disabled=${!g.files.length} onClick=${() => dispatchEvent(new CustomEvent('jump-insert', { detail: t('Please commit the current changes with a fitting message.') }))}>Ask to commit</button><button class="ib s" aria-label="Refresh" onClick=${load}><${Icon} n="refresh-cw" s=${14} /></button></div>
    ${g.files.map(f => html`<div class="chg"><button class="chg-h" aria-expanded=${!!open[f.path]} onClick=${() => toggle(f)}><span class=${'st st-' + (f.code === '??' ? 'A' : f.code[0])}>${f.code === '??' ? 'N' : f.code[0]}</span><span class="ell" title=${f.path}>${f.path}</span><${Icon} n="chevron-right" s=${13} c=${'chev' + (open[f.path] ? ' down' : '')} /></button>${open[f.path] && html`<${Diff} d=${open[f.path]} />`}</div>`)}${!g.files.length && html`<p class="empty">No open changes.</p>`}</div>`;
  // Without Git: this session's changes, taken from the transcript
  const files = new Map(); for (const e of S.open[s.id]?.events || []) if (e.type === 'tool' && e.kind === 'edit' && e.status === 'done') for (const d of e.diff || []) files.set(d.path, [...(files.get(d.path) || []), d]);
  return html`<div class="pn"><div class="pn-h"><b>Changed in this session</b><span class="mute">${files.size}</span></div>${[...files].map(([p, ds]) => { const [a, d] = count(ds); return html`<div class="chg"><button class="chg-h" aria-expanded=${!!open[p]} onClick=${() => setOpen({ ...open, [p]: !open[p] })}><span class="ell" title=${p}>${base(p)}</span>${a > 0 && html`<span class="plus">+${a}</span>`}${d > 0 && html`<span class="minus">−${d}</span>`}<${Icon} n="chevron-right" s=${13} c=${'chev' + (open[p] ? ' down' : '')} /></button>${open[p] && ds.map(x => html`<${Diff} d=${x} />`)}</div>`; })}${!files.size && html`<p class="empty">No files changed yet.</p>`}</div>`;
}

const LANG = { js: 'javascript', mjs: 'javascript', cjs: 'javascript', ts: 'typescript', tsx: 'typescript', jsx: 'javascript', py: 'python', rs: 'rust', cs: 'csharp', kt: 'kotlin', sh: 'bash', ps1: 'powershell', yml: 'yaml', htm: 'xml', html: 'xml', svg: 'xml', md: 'markdown', rb: 'ruby', h: 'cpp' };
function Dir({ sid, path, pick, depth = 0, sel }) {
  const [list, setList] = useState(null), [open, setOpen] = useState({});
  useEffect(() => { call('tree', sid, path).then(setList, () => setList([])); }, [sid, path, S.sessions[sid]?.files.length]);
  return (list || []).map(f => { const p = path ? path + '/' + f.name : f.name; return html`<div key=${f.name}><button class=${'tr' + (sel === p ? ' on' : '')} style=${`padding-left:${8 + depth * 14}px`} onClick=${() => f.dir ? setOpen({ ...open, [f.name]: !open[f.name] }) : pick(p)}>${f.dir ? html`<${Icon} n="chevron-right" s=${12} c=${'chev' + (open[f.name] ? ' down' : '')} />` : html`<i class="gap"></i>`}<${Icon} n=${f.dir ? (open[f.name] ? 'folder-open' : 'folder') : 'file'} s=${14} /><span class="ell">${f.name}</span></button>${f.dir && open[f.name] && html`<${Dir} sid=${sid} path=${p} pick=${pick} depth=${depth + 1} sel=${sel} />`}</div>`; });
}
function Files({ s }) {
  const [sel, setSel] = useState(null), [f, setF] = useState(null), [raw, setRaw] = useState(false);
  useEffect(() => { setSel(null); setF(null); }, [s.id]);
  useEffect(() => { if (sel) call('read', s.id, sel).then(setF, e => setF({ note: e.message })); }, [sel, s.updated]);
  const ext = base(sel || '').split('.').pop().toLowerCase();
  return html`<div class="pn files"><div class="pn-h"><b class="ell" title=${s.cwd}>${sel ? base(sel) : s.folder ? base(s.folder) : t('Files')}</b><span class="grow"></span>${sel && ext === 'md' && html`<button class="btn s" onClick=${() => setRaw(!raw)}>${raw ? t('View') : t('Source text')}</button>`}${sel && html`<button class="btn s" onClick=${() => { setSel(null); setF(null); }}>Back</button>`}<button class="ib s pc" title="Show in Explorer" aria-label="Show in Explorer" onClick=${() => sel ? run('reveal', s.cwd + '\\' + sel.replace(/\//g, '\\')) : run('revealSession', s.id)}><${Icon} n="external-link" s=${14} /></button></div>
    ${!sel ? html`<div class="tree"><${Dir} sid=${s.id} path="" pick=${setSel} sel=${sel} /></div>` : f && (f.image ? html`<div class="img"><img src=${f.image} alt=${sel} /></div>` : f.note ? html`<p class="empty">${f.note}</p>` : ext === 'md' && !raw ? html`<div class="md pad2" dangerouslySetInnerHTML=${{ __html: md(f.text) }}></div>` : html`<pre class="src"><code class="hljs" dangerouslySetInnerHTML=${{ __html: highlight(f.text.slice(0, 200000), LANG[ext] || ext) }}></code></pre>`)}</div>`;
}

// Terminals stay alive while the pane is closed
const terms = new Map();
export function termData(d) { for (const x of terms.values()) if (x.id === d.id) { if (d.exit) { x.term.write(`\r\n\x1b[90m[${t('ended')}]\x1b[0m\r\n`); x.dead = true; x.onExit?.(); } else x.term.write(d.data); } }
export function Term({ k, cwd, account, onExit }) {
  const ref = useRef();
  useEffect(() => {
    let t = terms.get(k); if (t?.dead) { terms.delete(k); t = null; }
    if (!t) {
      const css = getComputedStyle(document.documentElement), c = n => css.getPropertyValue(n).trim();
      const term = new Terminal({ fontFamily: 'Cascadia Mono, Consolas, monospace', fontSize: 13, cursorBlink: true, theme: { background: c('--bg2'), foreground: c('--fg'), cursor: c('--fg'), selectionBackground: '#8886' } }), fit = new FitAddon(); term.loadAddon(fit);
      t = { term, fit, el: document.createElement('div') }; t.el.className = 'xt'; terms.set(k, t); ref.current.append(t.el); term.open(t.el); fit.fit();
      call('termOpen', { cwd, account, cols: term.cols, rows: term.rows }).then(id => { t.id = id; }, e => term.write(e.message));
      term.onData(d => t.id && call('termWrite', t.id, d)); term.onResize(({ cols, rows }) => t.id && call('termSize', t.id, cols, rows));
      term.attachCustomKeyEventHandler(e => { if (e.type === 'keydown' && e.ctrlKey && e.key === 'c' && term.hasSelection()) { call('copy', term.getSelection()); term.clearSelection(); return false; } if (e.type === 'keydown' && e.ctrlKey && e.key === 'v') return false; return true; });
    } else ref.current.append(t.el);
    t.onExit = onExit; const ro = new ResizeObserver(() => { try { t.fit.fit(); } catch {} }); ro.observe(ref.current); t.term.focus();
    return () => { ro.disconnect(); t.el.remove(); };
  }, [k]);
  return html`<div class="term" ref=${ref}></div>`;
}

function Preview({ s }) {
  const [url, setUrl] = useState(S.previews?.[s.id] || ''), [go, setGo] = useState(S.previews?.[s.id] || ''), wv = useRef();
  const load = u => { u = u.trim(); if (!u) return; if (/^\d{2,5}$/.test(u)) u = 'localhost:' + u; if (!/^https?:\/\//.test(u)) u = (/^(localhost|127\.|\[)/.test(u) ? 'http://' : 'https://') + u; (S.previews ||= {})[s.id] = u; setUrl(u); setGo(u); };
  return html`<div class="pn prev"><div class="pn-h"><button class="ib s" aria-label="Back" onClick=${() => wv.current?.goBack()}><${Icon} n="chevron-left" s=${15} /></button><button class="ib s" aria-label="Reload" onClick=${() => wv.current?.reload()}><${Icon} n="refresh-cw" s=${14} /></button><input class="inp" placeholder="localhost:3000 or just the port" value=${url} onInput=${e => setUrl(e.target.value)} onKeyDown=${e => e.key === 'Enter' && load(url)} /><button class="ib s" aria-label="Open in browser" disabled=${!go} onClick=${() => run('link', go)}><${Icon} n="external-link" s=${14} /></button></div>${go ? html`<webview key=${go} ref=${wv} src=${go}></webview>` : html`<p class="empty">Shows a running website, for example your dev server.</p>`}</div>`;
}
function Protocol({ s }) {
  const [text, setText] = useState(''), n = S.open[s.id]?.rev;
  useEffect(() => { const i = setTimeout(() => call('protocol', s.id).then(setText, () => {}), 150); return () => clearTimeout(i); }, [s.id, n, s.state]);
  return html`<div class="pn"><div class="pn-h"><${Icon} n="scroll-text" s=${14} /><b>Protocol</b><span class="mute">handed over when switching</span><span class="grow"></span><button class="ib s" title="Copy" aria-label="Copy" onClick=${() => { run('copy', text); toast(t('Protocol copied')); }}><${Icon} n="copy" s=${14} /></button><button class="ib s pc" title="Show file" aria-label="Show file" onClick=${() => run('openProtocol', s.id)}><${Icon} n="external-link" s=${14} /></button></div><div class="md pad2 proto" dangerouslySetInnerHTML=${{ __html: md(text, true) }}></div></div>`;
}
export function Pane({ s }) {
  const drag = e => { e.preventDefault(); const x = e.clientX, w = S.paneW || 510, m = v => { S.paneW = Math.max(300, Math.min(innerWidth - 640, w + x - v.clientX)); set(); }, u = () => { removeEventListener('pointermove', m); document.body.classList.remove('drag'); }; document.body.classList.add('drag'); addEventListener('pointermove', m); addEventListener('pointerup', u, { once: true }); };
  const View = { changes: Changes, files: Files, preview: Preview, protocol: Protocol }[S.pane];
  return html`<aside class="pane" style=${`width:${S.paneW || 510}px`}><i class="grip" onPointerDown=${drag}></i><div class="pane-t" role="tablist">${tabs().map(([id, icon, label]) => html`<button role="tab" aria-selected=${S.pane === id} class=${S.pane === id ? 'on' : ''} title=${label} onClick=${() => set({ pane: id })}><${Icon} n=${icon} s=${15} /><span>${label}</span></button>`)}</div>
    ${S.pane === 'terminal' ? html`<${Term} k=${s.id} key=${s.id} cwd=${s.cwd} />` : html`<${View} s=${s} />`}</aside>`;
}
