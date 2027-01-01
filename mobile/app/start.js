// Start of the phone app: gives the interface of the desktop app (src/ui) a window.jump that talks to the PC, or to the demo.
import { Link, parse, fail } from './link.js';
const REPORT = { url: 'https://docs.google.com/forms/d/e/1FAIpQLSdHIKlTH7KjTm7Qnh7wHJ7sZz9GFFqI9PAdBQ6ju2WH3FR04w/formResponse', reason: 'entry.16134911', text: 'entry.151136840' }; // a form that only the developer can read
const cap = window.Capacitor, native = !!cap?.isNativePlatform?.(), load = (k, d) => { try { return JSON.parse(localStorage[k]) ?? d; } catch { return d; } };
const own = load('config', {}), handlers = new Set(), emit = (type, data) => { for (const f of handlers) f(type, data); };
const wide = matchMedia('(min-width: 1001px), (min-width: 761px) and (min-height: 501px)'), light = matchMedia('(prefers-color-scheme: light)'), theme = () => light.matches ? 'light' : 'dark';
let link = null, demo = null, first = null, base = {};

const lang = ['de', 'es', 'fr', 'it', 'pl', 'pt', 'tr'].find(l => navigator.language.startsWith(l)) || 'en', dict = lang === 'en' ? {} : await fetch(`locales/${lang}.json`).then(r => r.json());
const config = () => ({ ...base, sidebar: wide.matches, ...own, language: lang });
/** Photos of a phone are large. AIs scale pictures down to about this size anyway. */
async function shrink(file) {
  const img = await createImageBitmap(file), k = Math.min(1, 2000 / Math.max(img.width, img.height)), c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); return c.toDataURL('image/jpeg', .88).split(',')[1];
}
const remote = (m, ...a) => (demo || link).call(m, ...a).catch(e => { throw ['offline', 'unknown'].includes(e.code) ? new Error(t('No connection to your PC.')) : e; });
/** What the phone does itself. Everything else goes to the PC. */
const local = {
  i18n: () => ({ lang, dict }), missed: () => [], snapshot: () => { throw new Error('no picture'); },
  async state() { const s = first || await remote('state'); first = null; base = s.config; return { ...s, plugins: [], config: config(), theme: theme(), phone: { name: demo ? null : link.pc.name, native, wide } }; },
  config(p) { Object.assign(own, p); const { sidebar, ...keep } = own; localStorage.config = JSON.stringify(keep); emit('config', { config: config(), theme: theme() }); },
  open: id => demo ? demo.call('open', id) : link.open(id),
  link: url => { if (/^(https?|mailto):/i.test(url)) native ? location.assign(url) : window.open(url, '_blank', 'noopener'); }, copy: text => navigator.clipboard.writeText(String(text)),
  pickFiles: () => new Promise(done => { const i = document.createElement('input'); i.type = 'file'; i.accept = 'image/*'; i.multiple = true; i.oncancel = () => done([]); i.onchange = () => done(Promise.all([...i.files].map(async f => remote('paste', await shrink(f), 'image/jpeg')))); i.click(); }),
  paste: async (buf, type) => remote('paste', await shrink(new Blob([buf], { type })), 'image/jpeg'),
  async report({ reason, text }) {
    const body = new URLSearchParams({ [REPORT.reason]: reason, [REPORT.text]: text }).toString(), headers = { 'Content-Type': 'application/x-www-form-urlencoded' };
    const r = native ? await cap.nativePromise('CapacitorHttp', 'request', { url: REPORT.url, method: 'POST', headers, data: body, responseType: 'text' }) : await fetch(REPORT.url, { method: 'POST', headers, body });
    if (r.status !== 200) throw new Error(t('The report could not be sent. Please try again later.'));
  },
  forget() { delete localStorage.pc; location.reload(); },
};
window.jump = { call: async (m, ...a) => Object.hasOwn(local, m) ? local[m](...a) : remote(m, ...a), on: f => { handlers.add(f); return () => handlers.delete(f); }, pathOf: () => '' };
light.onchange = () => emit('config', { config: config(), theme: theme() });
document.documentElement.dataset.theme = theme(); document.documentElement.lang = lang;

const { S, set, html, render, t, useState, useEffect, useRef, Icon, back } = await import('./lib.js');
const { Head } = await import('./fx.js');

const opts = { on: emit, saved: pc => { localStorage.pc = JSON.stringify(pc); } };
const phoneName = () => /;\s*([^;)]+?)\s*(?:Build|\))/.exec(navigator.userAgent)?.[1]?.replace(/^wv$/, '') || 'Phone';
async function enter(l) {
  link = l; const r = await link.ask('state'); first = r.value; link.next = r.n;
  S.back = null; await import('./app.js'); link.listen();
}
async function tryDemo() { demo = (await import('./demo.js')).demo(emit); S.back = null; await import('./app.js'); }

// ---------- Before the connection ----------
const TEXT = { offline: t('Your PC does not answer. Is it on, is Jump Code open, and are both in the same network?'), unknown: t('This PC does not know the phone any more. Please connect it again.'), code: t('This is not a code from Jump Code.'), camera: t('Jump Code may not use the camera. You can paste the code instead.') };
function Scanner({ done, close }) {
  const ref = useRef();
  useEffect(() => {
    let live = true, stream;
    (async () => {
      const { default: jsQR } = await import('./vendor/jsqr.js'), v = ref.current;
      try { stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 } } }); } catch { return live && close('camera'); }
      if (!live) return stream.getTracks().forEach(x => x.stop());
      v.srcObject = stream; await v.play(); const c = document.createElement('canvas'), g = c.getContext('2d', { willReadFrequently: true });
      while (live) {
        const k = Math.min(1, 800 / Math.max(v.videoWidth, v.videoHeight, 1)); c.width = v.videoWidth * k; c.height = v.videoHeight * k;
        if (c.width) { g.drawImage(v, 0, 0, c.width, c.height); const hit = jsQR(g.getImageData(0, 0, c.width, c.height).data, c.width, c.height); if (hit?.data.startsWith('jumpcode:')) return done(hit.data); }
        await new Promise(r => setTimeout(r, 120));
      }
    })();
    return () => { live = false; stream?.getTracks().forEach(x => x.stop()); };
  }, []);
  return html`<div class="scan"><video ref=${ref} playsinline muted></video><i></i><p>Point the camera at the code on your PC</p><button class="btn" onClick=${() => close()}>Cancel</button></div>`;
}
function Welcome() {
  const [pc, setPc] = useState(load('pc', null)), [busy, setBusy] = useState(''), [err, setErr] = useState(''), [scan, setScan] = useState(false), [paste, setPaste] = useState(null);
  const work = async (what, f) => { setErr(''); setBusy(what); try { await f(); } catch (e) { console.error(e); setErr(TEXT[e.code] || e.message); setBusy(''); } };
  const join = () => work('join', () => enter(new Link(pc, opts))), pair = text => work('pair', async () => enter(await Link.pair(parse(text), phoneName(), opts)));
  useEffect(() => { if (pc) join(); }, []);
  S.back = scan ? () => setScan(false) : paste !== null ? () => setPaste(null) : null;
  if (scan) return html`<${Scanner} done=${x => { setScan(false); pair(x); }} close=${e => { setScan(false); if (e) { setErr(TEXT[e]); setPaste(''); } }} />`;
  return html`<main class="hello"><${Head} s=${76} busy=${!!busy} /><h1>Jump Code</h1>
    ${busy ? html`<p class="mute">${busy === 'demo' ? t('Starting the demo …') : pc?.name ? t`Connecting to ${pc.name} …` : t('Connecting to your PC …')}</p>` : html`
    ${err && html`<p class="hint warn"><${Icon} n="triangle-alert" /><span>${err}</span></p>`}
    ${pc ? html`<button class="btn pri" onClick=${join}><${Icon} n="refresh-cw" />Try again</button><button class="btn" onClick=${() => { delete localStorage.pc; setPc(null); setErr(''); }}>Connect another PC</button>`
      : html`<p class="mute">Your AIs work on your PC. This app is the remote control for them.</p>
      <ol><li><span>Install Jump Code 1.5 or newer on your Windows PC.</span> <button class="link w" onClick=${() => run('https://github.com/GRUPPIKING/jump-code/releases/latest')}>github.com/GRUPPIKING/jump-code</button></li><li>Open Settings, then Phone, and turn it on.</li><li>Scan the code. Phone and PC have to be in the same network.</li></ol>
      ${paste === null ? html`<button class="btn pri" onClick=${() => setScan(true)}><${Icon} n="smartphone" />Scan the code</button><button class="btn" onClick=${() => setPaste('')}>Paste the code instead</button>`
        : html`<input class="inp" type="url" aria-label="Code" placeholder="jumpcode://pair?…" autocapitalize="off" autocomplete="off" value=${paste} onInput=${e => setPaste(e.target.value)} onKeyDown=${e => e.key === 'Enter' && paste.trim() && pair(paste)} /><button class="btn pri" disabled=${!paste.trim()} onClick=${() => pair(paste)}>Connect</button><button class="btn" onClick=${() => setPaste(null)}>Back</button>`}
      <button class="link w demo" onClick=${() => work('demo', tryDemo)}><${Icon} n="play" s=${14} />Try the demo without a PC</button>`}`}
    <small class="mute">Not affiliated with Anthropic, OpenAI or Google.</small></main>`;
}
const run = url => window.jump.call('link', url);

// ---------- Phone habits ----------
document.addEventListener('visibilitychange', () => { if (!document.hidden) link?.wake?.(); });
document.addEventListener('click', e => { if (e.target.classList?.contains('app')) local.config({ sidebar: false }); });
cap?.Plugins?.App?.addListener('backButton', () => {
  const d = document.querySelector('dialog[open]'), pop = document.querySelector('.pop');
  if (d) d.dispatchEvent(new Event('cancel', { cancelable: true })); else if (pop) document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
  else if (S.back) { S.back(); } else if (S.config.sidebar && !wide.matches) local.config({ sidebar: false }); else if (S.pane) set({ pane: null }); else if (S.history.length) back(); else cap.Plugins.App.minimizeApp();
});
render(html`<${Welcome} />`, document.getElementById('app'));
