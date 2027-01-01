import { S, set, run, call, toast, go, openSession, html, t, useState, useEffect, Icon, Logo, Pop, Switch, acc, choice, niceModel, dur, when } from './lib.js';
import { Transcript, Ask } from './chat.js';
import { Who, mine } from './duo.js';
import { Head } from './fx.js';

/** The second AI of the next battle. Until the user has chosen one it is another AI than the current one. */
export function rival() {
  const me = acc(S.draft.acc), all = S.accounts.filter(a => a.enabled !== false && a.loggedIn !== false), b = S.draft.battle, a = acc(b?.acc) || all.find(x => x.provider !== me?.provider) || all.find(x => x !== me) || me;
  return { on: !!b?.on, acc: a?.id, model: acc(b?.acc) ? b.model : null, effort: acc(b?.acc) ? b.effort : null };
}
export function BattleButton({ onClick }) {
  const b = rival();
  return html`<button class=${'pick duo-btn' + (b.on ? ' on' : '')} data-pop onClick=${onClick} title="Battle: two AIs, one task, you pick the winner"><${Icon} n="swords" s=${14} />Battle${b.on && html`<span class="duo-l"><${Logo} p=${acc(S.draft.acc)?.provider} s=${14} /><${Logo} p=${acc(b.acc)?.provider} s=${14} /></span>`}</button>`;
}
export function BattlePicker({ onClose }) {
  const b = rival(), a = acc(b.acc), me = acc(S.draft.acc), save = p => { const n = { ...b, ...p }; set({ draft: { ...S.draft, battle: n, ...(n.on && S.draft.duo && { duo: { ...S.draft.duo, on: false } }) } }); };
  return html`<${Pop} onClose=${onClose} cls="duo-pop dn" label="Battle"><div class="duo-h duo-top"><${Icon} n="swords" s=${18} /><span><b>Battle</b><small>Two AIs get the same task. You compare and keep the better result.</small></span><${Switch} on=${b.on} label="Battle" onChange=${on => save({ on })} /></div>
    <div class=${'duo-b' + (b.on ? '' : ' off')} inert=${!b.on}><section class="duo-s"><div class="duo-h"><span><b>${me?.name}</b><small>${choice(null, me).name}</small></span></div></section>
      <section class="duo-s"><div class="duo-h"><span><b>against</b></span></div>${a && html`<${Who} name=${t('Opponent')} a=${a} c=${choice(mine(null, b), a)} onAcc=${id => save({ acc: id, model: null, effort: null })} onModel=${model => save({ acc: a.id, model })} onEffort=${effort => save({ acc: a.id, effort })} />`}</section></div>
    <p class="duo-n">Both work in their own copy of the folder, and both use up limit. Your files only change when you pick a winner.</p></${Pop}>`;
}

function Side({ s, busyPick, onPick, rest }) {
  const a = acc(s.acc), o = S.open[s.id], c = choice(s, a), busy = ['running', 'asking'].includes(s.state), turns = (o?.events || []).filter(e => e.type === 'turn'), ms = turns.reduce((n, e) => n + e.ms, 0), [, tick] = useState(0);
  useEffect(() => { if (!busy) return; const i = setInterval(() => tick(x => x + 1), 1000); return () => clearInterval(i); }, [busy]);
  return html`<section class=${'bt ai-' + a?.provider + (busy ? '' : ' ready')}><header><${Logo} p=${a?.provider} s=${24} /><span class="grow"><b>${a?.name}</b><small>${c.name}</small></span><span class="bt-n"><b>${dur(busy && s.runningSince ? Date.now() - s.runningSince : ms)}</b><small>${(s.changed ?? s.files.length) === 1 ? t('1 file') : t`${s.changed ?? s.files.length} files`}</small></span></header>
    <${Transcript} sid=${s.id} />
    <footer>${o?.asks.map(x => html`<${Ask} key=${x.id} sid=${s.id} a=${x} />`)}${s.state === 'waiting' && html`<p class="hint"><${Icon} n="clock" s=${15} />${t`This AI is empty. It continues ${when(s.waitUntil)}.`}</p>`}
      <div class="btns">${!S.phone && html`<button class="btn" disabled=${busy} onClick=${() => run('battleOpen', s.id)}><${Icon} n="eye" s=${15} />See result</button>`}<span class="grow"></span>${busy || s.state === 'waiting' ? html`<button class="btn" onClick=${() => run('interrupt', s.id)}><${Icon} n="square" s=${13} />Stop</button>` : html`<button class="btn pri big" disabled=${busyPick} onClick=${() => onPick(s, rest)}><${Icon} n="trophy" s=${16} />Pick this one</button>`}</div></footer></section>`;
}
export function BattlePage() {
  const id = S.view.id, pair = Object.values(S.sessions).filter(s => s.battle?.id === id).sort((a, b) => a.battle.side.localeCompare(b.battle.side)), [busy, setBusy] = useState(false), [late, setLate] = useState(false);
  useEffect(() => { for (const s of pair) openSession(s.id); const i = setTimeout(() => setLate(true), 5000); return () => clearTimeout(i); }, [id, pair.map(s => s.id).join()]);
  if (pair.length < 2 && !late) return html`<main class="page"><div class="center pad"><${Head} s=${44} busy=${true} /></div></main>`; // on a phone the chats arrive a moment later
  if (pair.length < 2) return html`<main class="page"><div class="nothing"><p>This battle is over.</p></div></main>`;
  async function pick(s, sure) {
    const other = pair.find(x => x !== s);
    if (!sure && ['running', 'asking', 'waiting'].includes(other.state)) return set({ confirm: { title: t('End the battle now?'), text: t`${acc(other.acc)?.name || 'AI'} is not finished yet and is stopped.`, yes: t('Pick winner'), go: () => pick(s, true) } });
    setBusy(true); try { await call('battlePick', s.id); for (const x of pair) x.battle = { ...x.battle, picked: true }; go({ page: 'session', id: s.id }, true); } catch (e) { toast(e.message, 'error'); } setBusy(false);
  }
  return html`<main class="battle">${pair.map((s, i) => html`${i > 0 && html`<i class="vs" aria-hidden="true">VS</i>`}<${Side} key=${s.id} s=${s} busyPick=${busy} onPick=${pick} />`)}</main>`;
}
