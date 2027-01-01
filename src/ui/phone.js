import { S, set, call, run, toast, html, t, useState, useEffect, Icon, Dialog, Switch, ago } from './lib.js';
import qrcode from './vendor/qr.js';

function Code({ text }) {
  const q = qrcode(0, 'M'); q.addData(text); q.make(); const n = q.getModuleCount(); let d = '';
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) d += `M${x} ${y}h1v1h-1z`;
  return html`<svg class="qr" viewBox=${`-4 -4 ${n + 8} ${n + 8}`} role="img" aria-label=${t('Code for the phone')} shape-rendering="crispEdges"><rect x="-4" y="-4" width=${n + 8} height=${n + 8} fill="#fff" /><path d=${d} fill="#000" /></svg>`;
}
/** On the PC: turn the connection on, add and remove phones. */
function Pc() {
  const [code, setCode] = useState(null), p = S.phones, n = p?.phones.length || 0;
  useEffect(() => { call('phone').then(x => set({ phones: x }), () => {}); }, []);
  useEffect(() => { if (code && n > code.n) { setCode(null); toast(t`${p.phones[n - 1].name} is connected`); } }, [n]);
  if (!p) return null;
  const pair = async () => { const text = await run('phonePair'); if (text) setCode({ text, n }); };
  return html`<p class="mute">Use Jump Code from your phone: read along, answer questions and start new tasks. Your AIs keep working on this PC.</p>
    <div class="sets"><div class="set"><div><b>Allow phones to connect</b><small>The connection goes straight from your phone to this PC and is encrypted. There is no server in between.</small></div><${Switch} on=${S.config.phone} label=${t('Allow phones to connect')} onChange=${v => run('config', { phone: v })} /></div></div>
    ${p.error && html`<p class="hint warn"><${Icon} n="triangle-alert" /><span>${p.error}</span></p>`}
    ${p.on && html`<div class="sub top"><p class="mute grow">${n ? t('Phones that may use this PC') : t('No phone connected yet.')}</p><button class="btn pri" onClick=${pair}><${Icon} n="smartphone" s=${15} />Connect a phone</button></div>
      <div class="cards one">${p.phones.map(d => html`<article class="card line" key=${d.id}><${Icon} n="smartphone" s=${18} /><div class="grow"><b>${d.name}</b><small>${t`Last seen ${ago(d.seen)}`}</small></div><button class="btn s danger" onClick=${() => set({ confirm: { title: t`Remove ${d.name}?`, text: t('The phone loses access at once. You can connect it again later.'), yes: t('Remove'), go: () => run('phoneRemove', d.id) } })}><${Icon} n="trash-2" s=${14} />Remove</button></article>`)}</div>
      <p class="hint"><${Icon} n="info" s=${15} /><span>Phone and PC have to be in the same network. On the road it works through a VPN such as Tailscale. If Windows asks about the firewall, allow private networks. The PC has to be on, and a connected phone can do everything your AIs may do, so only connect your own.</span></p>`}
    ${code && html`<${Dialog} title="Connect a phone" onClose=${() => setCode(null)}><div class="qr-w"><${Code} text=${code.text} /></div><p>Open Jump Code on your phone and scan this code. It works once and for ten minutes.</p><p class="mute">Do not show it to anybody else.</p><button class="link" onClick=${() => { run('copy', code.text); toast(t('Copied')); }}>Copy the code as text</button></${Dialog}>`}`;
}
/** On the phone: which PC it belongs to. */
function Mobile() {
  const demo = !S.phone.name, leave = () => demo ? run('forget') : set({ confirm: { title: t('Disconnect this phone?'), text: t('You need a new code from your PC to connect again.'), yes: t('Disconnect'), go: () => run('forget') } });
  return html`<div class="sets"><div class="set"><div><b>${demo ? t('Demo') : S.phone.name}</b><small>${demo ? t('Made-up data, no real AI. Connect your PC to use your own accounts.') : S.offline ? t('No connection to your PC.') : t`Connected, Jump Code ${S.version}`}</small></div><button class=${'btn' + (demo ? ' pri' : '')} onClick=${leave}>${demo ? t('Connect my PC') : t('Disconnect')}</button></div></div>
    <p class="mute">Accounts, plugins and all other settings are changed on the PC.</p>
    <div class="btns"><button class="btn s" onClick=${() => run('link', 'https://github.com/GRUPPIKING/jump-code/blob/main/PRIVACY.md')}>Privacy policy</button><button class="btn s" onClick=${() => run('link', 'https://github.com/GRUPPIKING/jump-code')}>Source code</button></div>`;
}
export const Phone = () => S.phone ? html`<${Mobile} />` : html`<${Pc} />`;

const REASONS = [t('Offensive or hateful'), t('Sexual content'), t('Dangerous or illegal'), t('Something else')];
/** Stores ask for a way to report AI answers from inside the app. Only what is shown here gets sent. */
export function Report() {
  const [reason, setReason] = useState(REASONS[0]), [text, setText] = useState(() => S.report.text.slice(0, 1500)), [busy, setBusy] = useState(false), close = () => set({ report: null });
  const send = async () => { setBusy(true); try { await call('report', { reason, text }); toast(t('Thank you. The report was sent.')); close(); } catch (e) { toast(e.message, 'error'); } setBusy(false); };
  return html`<${Dialog} title="Report an AI answer" onClose=${close} foot=${html`<button class="btn" onClick=${close}>Cancel</button><button class="btn pri" disabled=${busy} onClick=${send}>Send report</button>`}><label>What is wrong with it?<select class="inp" value=${reason} onChange=${e => setReason(e.target.value)}>${REASONS.map(r => html`<option value=${r}>${r}</option>`)}</select></label><label>This text is sent to the developer of Jump Code. Delete everything private.<textarea class="inp" rows="7" value=${text} onInput=${e => setText(e.target.value)}></textarea></label></${Dialog}>`;
}
