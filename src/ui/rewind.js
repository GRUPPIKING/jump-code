import { S, set, call, run, toast, html, t, useState, useEffect, Icon, Dialog } from './lib.js';

const WHAT = { change: t('goes back'), delete: t('is removed'), restore: t('comes back') };
const PART = [['ai', t('Changed by the AI'), t('If you edited one of these at the same time as the AI, that goes back too.')], ['unsure', t('Changed while the AI was working'), t('By one of its commands, or by you. Please check before you select them.')], ['mine', t('Changed by you since then'), t('These stay as they are.')]];
/** Choose which files go back to how they were before a message. S.rewind = { sid, id } */
export function Rewind() {
  const { sid, id } = S.rewind, [files, setFiles] = useState(null), [sel, setSel] = useState(new Set()), [busy, setBusy] = useState(false), close = () => set({ rewind: null });
  useEffect(() => { call('rewindPlan', sid, id).then(l => { setFiles(l); setSel(new Set(l.filter(f => f.state === 'ai').map(f => f.path))); }, e => { toast(e.message, 'error'); close(); }); }, []);
  const flip = p => setSel(v => { const n = new Set(v); n.delete(p) || n.add(p); return n; });
  const go = async () => { setBusy(true); try { await call('rewind', sid, id, [...sel]); close(); } catch (e) { toast(e.message, 'error'); setBusy(false); } };
  return html`<${Dialog} title="Rewind files" onClose=${close} foot=${html`<button class="btn" onClick=${close}>Cancel</button><button class="btn pri" disabled=${!sel.size || busy} onClick=${go}><${Icon} n="history" s=${15} />${sel.size === 1 ? t('Rewind 1 file') : t`Rewind ${sel.size} files`}</button>`}>
    <p class="mute">The chosen files go back to how they were before this message. The chat stays, and you can take it back afterwards.</p>
    ${!files ? html`<p class="big"><span class="spin"></span>Comparing files …</p>` : !files.length ? html`<p>No file is different from before this message.</p>` : PART.map(([k, name, note]) => { const l = files.filter(f => f.state === k); const every = l.every(f => sel.has(f.path)); return l.length ? html`<section class="rw"><h4>${name}${k !== 'mine' && l.length > 1 && html`<button class="link" onClick=${() => setSel(v => { const n = new Set(v); for (const f of l) every ? n.delete(f.path) : n.add(f.path); return n; })}>${every ? t('Select none') : t('Select all')}</button>`}</h4>${note && html`<p class="mute">${note}</p>`}${l.map(f => html`<label class=${'rw-f' + (k === 'mine' ? ' off' : '')}><input type="checkbox" disabled=${k === 'mine'} checked=${sel.has(f.path)} onChange=${() => flip(f.path)} /><span class="ell" title=${f.path}>${f.path}</span>${k !== 'mine' && html`<small class=${f.action}>${WHAT[f.action]}</small>`}</label>`)}</section>` : null; })}</${Dialog}>`;
}
/** Row in the chat after a rewind or a won battle. */
export function RewindRow({ e, sid }) {
  const n = e.paths.length, won = e.what === 'battle';
  return html`<div class="notice"><${Icon} n=${won ? 'trophy' : 'history'} s=${15} /><div><b>${e.undone ? t('Taken back') : won ? t('This AI won the battle') : t('Files rewound')}</b>${e.undone ? t('Everything is as it was before.') : won ? (n === 1 ? t('1 file was taken over into your folder.') : t`${n} files were taken over into your folder.`) : n === 1 ? t('1 file is as it was before the message.') : t`${n} files are as they were before the message.`}${e.kept?.length > 0 && html`<p>${t`Left alone, because they changed in the meantime: ${e.kept.join(', ')}`}</p>`}</div>${!e.undone && n > 0 && html`<button class="btn s" onClick=${() => run('rewindUndo', sid, e.id)}><${Icon} n="undo-2" s=${13} />Undo</button>`}</div>`;
}
