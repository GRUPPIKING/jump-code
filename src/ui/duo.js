import { S, set, run, html, t, Icon, Logo, Pop, Switch, acc, choice, niceModel, pickAi } from './lib.js';
import { effortName } from './effort.js';

const usable = () => S.accounts.filter(a => a.enabled !== false);
/** The team of a session. Until the user has chosen one, another AI than the current one plans and checks. */
export function team(s) {
  const src = s || S.draft, me = acc(src.acc), all = usable().filter(a => a.loggedIn !== false);
  const other = all.find(a => a.provider !== me?.provider) || all.find(a => a !== me) || me, saved = src.duo || S.config.duo, ok = r => r && acc(r.acc) ? r : null;
  const d = saved ? { ...saved, plan: ok(saved.plan), check: ok(saved.check) } : { on: false, plan: { acc: other?.id }, check: { acc: other?.id } };
  return { ...d, on: !!src.duo?.on && !!(d.plan || d.check), other: other?.id };
}
export const mine = (s, r) => ({ models: { [r.acc]: r.model ?? undefined }, efforts: { [r.acc]: r.effort ?? undefined } });

/** Account, model and level of one step. */
export function Who({ name, a, c, onAcc, onModel, onEffort }) {
  const list = a?.models || [], models = c.id && list.length && !c.model ? [{ id: c.id, name: c.id }, ...list] : list;
  return html`<div class="duo-w"><${Logo} p=${a?.provider} s=${18} />
    <select class="inp" aria-label=${t`Account: ${name}`} value=${a?.id} onChange=${e => onAcc(e.target.value)}>${S.accounts.filter(x => x.enabled !== false || x === a).map(x => html`<option key=${x.id} value=${x.id} selected=${x === a}>${x.name}${x.loggedIn === false ? ` (${t('signed out')})` : ''}</option>`)}</select>
    <select class="inp" aria-label=${t`Model: ${name}`} value=${c.id} disabled=${!models.length} onChange=${e => onModel(e.target.value)}>${models.length ? models.map(m => html`<option key=${m.id} value=${m.id} selected=${m.id === c.id}>${niceModel(m)}</option>`) : html`<option>${t('Default')}</option>`}</select>
    ${c.model?.efforts?.length > 0 && html`<select class="inp" aria-label=${t`Effort: ${name}`} value=${c.effort || c.model.effort || 'high'} onChange=${e => onEffort(e.target.value)}>${c.model.efforts.map(x => html`<option key=${x} value=${x} selected=${x === (c.effort || c.model.effort || 'high')}>${effortName(a.provider, x)}</option>`)}</select>`}
  </div>`;
}

export function DuoPicker({ s, onClose, anchor }) {
  const { other, ...d } = team(s), me = acc((s || S.draft).acc);
  const save = patch => {
    const n = { ...d, ...patch }; if (!n.plan && !n.check) n.on = false;
    if (s) run('update', s.id, { duo: n }); else set({ draft: { ...S.draft, duo: n } });
    run('config', { duo: { ...n, on: false } }); // the team is remembered, but a new start begins with one AI
  };
  const Step = ({ k, icon, name, text }) => { const r = d[k], a = r && acc(r.acc); return html`<section class="duo-s"><div class="duo-h"><${Icon} n=${icon} s=${16} /><span><b>${name}</b><small>${text}</small></span><${Switch} on=${!!r} label=${name} onChange=${on => save({ [k]: on ? { acc: other } : null })} /></div>
    ${a && html`<${Who} name=${name} a=${a} c=${choice(mine(s, r), a)} onAcc=${id => save({ [k]: { acc: id } })} onModel=${model => save({ [k]: { ...r, model } })} onEffort=${effort => save({ [k]: { ...r, effort } })} />`}</section>`; };
  return html`<${Pop} onClose=${onClose} cls=${'duo-pop ' + anchor} label="Duo mode">
    <div class="duo-h duo-top"><${Icon} n="users" s=${18} /><span><b>Duo mode</b><small>Several AIs share one task. You choose who does what.</small></span><${Switch} on=${d.on} label=${t('Duo mode')} onChange=${on => save(on && !d.plan && !d.check ? { on, plan: { acc: other }, check: { acc: other } } : { on })} /></div>
    <div class=${'duo-b' + (d.on ? '' : ' off')} inert=${!d.on}>
      ${Step({ k: 'plan', icon: 'map', name: t('Plans'), text: t('Looks around and writes the plan') })}
      <section class="duo-s"><div class="duo-h"><${Icon} n="wrench" s=${16} /><span><b>Builds</b><small>Does the work. Same choice as in the AI picker</small></span></div>
        <${Who} name=${t('Builds')} a=${me} c=${choice(s, me)} onAcc=${id => pickAi(s, id, {})} onModel=${model => pickAi(s, me.id, { model })} onEffort=${effort => pickAi(s, me.id, { effort })} /></section>
      ${Step({ k: 'check', icon: 'eye', name: t('Checks'), text: t('Looks for mistakes, which then get repaired') })}
    </div>
    <p class="duo-n">Every step uses the limit of its own account. Changes apply from your next message.</p>
  </${Pop}>`;
}

/** Divider in the chat: who is at work now and what came out of the check. */
const WORD = { plan: ['map', t('plans')], build: ['wrench', t('builds')], check: ['eye', t('checks')], fix: ['wrench', t('repairs')] };
export function DuoStep({ e }) {
  const a = acc(e.acc), [icon, word] = WORD[e.at === 'build' && e.round ? 'fix' : e.at] || WORD.build, m = a && choice({ models: { [a.id]: e.model ?? undefined } }, a).name;
  return html`<div class="switch-ev duo-ev"><span class="line"></span><span class="hop"><${Logo} p=${e.provider} s=${18} /><b>${e.name}</b>${m && html`<span class="mute">${m}</span>`}<span class=${'duo-t ai-' + e.provider}><${Icon} n=${icon} s=${13} />${word}</span>${e.verdict && html`<span class=${'duo-v ' + e.verdict}><${Icon} n=${e.verdict === 'ok' ? 'circle-check' : 'triangle-alert'} s=${14} />${e.verdict === 'ok' ? t('all good') : t('found something')}</span>`}</span><span class="line"></span></div>`;
}
export function DuoButton({ s, onClick }) {
  const d = team(s), ids = [d.plan?.acc, (s || S.draft).acc, d.check?.acc].filter(Boolean);
  return html`<button class=${'pick duo-btn' + (d.on ? ' on' : '')} data-pop onClick=${onClick} title="Duo mode: several AIs share one task"><${Icon} n="users" s=${14} />Duo${d.on && html`<span class="duo-l">${ids.map(id => html`<${Logo} p=${acc(id)?.provider} s=${14} />`)}</span>`}</button>`;
}
