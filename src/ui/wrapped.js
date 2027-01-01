import { S, call, run, toast, html, t, AI, useState, useEffect, useRef, Icon } from './lib.js';
import { locale } from './i18n.js';
import { COLOR, Head } from './fx.js';
import { Page } from './pages.js';
import { compact } from './stats.js';
import logos from './logos.js';

const W = 1080, H = 1920, FONT = "'Segoe UI Black', 'Segoe UI', Roboto, system-ui, sans-serif", pic = src => new Promise(done => { const i = new Image(); i.onload = () => done(i); i.onerror = () => done(null); i.src = src; });
const date = k => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
/** Draws the picture. Only numbers and the names of the AIs are in it, no account names and no chats. */
async function draw(c, d) {
  const g = c.getContext('2d'), put = (s, x, y, size, color = '#fff', max = W - 160, weight = 900) => { for (let k = size; ; k -= 2) { g.font = `${weight} ${k}px ${FONT}`; if (g.measureText(s).width <= max || k < 20) break; } g.fillStyle = color; g.fillText(s, x, y); return g.measureText(s).width; };
  c.width = W; c.height = H; g.fillStyle = '#0c0d0c'; g.fillRect(0, 0, W, H);
  // One block per day, like a city at night: the height shows the tokens
  const all = Object.keys(d.days).sort().slice(-60), top = Math.max(1, ...all.map(k => d.days[k])), bw = W / Math.max(18, all.length), main = COLOR[d.ai[0]?.provider] || COLOR.acp;
  all.forEach((k, i) => { const h = Math.round(Math.sqrt(d.days[k] / top) * 15) * 30, x = Math.round(i * bw); g.fillStyle = k === d.best?.day ? main : '#1b2a20'; g.fillRect(x, H - h, Math.ceil(bw) - 3, h); });
  const shade = g.createLinearGradient(0, H - 470, 0, H); shade.addColorStop(0, '#0c0d0c00'); shade.addColorStop(1, '#0c0d0c'); g.fillStyle = shade; g.fillRect(0, H - 470, W, 470);
  const icon = await pic('icon.png'); g.imageSmoothingEnabled = false; if (icon) g.drawImage(icon, 80, 96, 150, 150);
  put('JUMP', 262, 166, 84, '#fff', 560); put('WRAPPED', 262, 244, 84, '#00ff66', 560); g.textAlign = 'right'; put(d.year || t('All time'), W - 80, 166, 60, '#8b9a90', 260); g.textAlign = 'left';
  // The big number glows like the FINISHED sign
  const big = compact(d.tokens); g.save(); g.shadowColor = '#00ff66'; g.shadowBlur = 60; put(big, 74, 560, 290); g.shadowBlur = 24; put(big, 74, 560, 290); g.restore(); put(t('tokens'), 82, 640, 58, '#00ff66');
  put(t('My AIs'), 82, 770, 40, '#8b9a90'); const sum = d.ai.reduce((a, x) => a + x.tokens, 0) || 1, list = d.ai.slice(0, 4), bar = [0, 200, 190, 128, 92][list.length]; let y = 800;
  for (const x of list) { const p = x.tokens / sum, svg = new DOMParser().parseFromString((logos[x.provider] || logos.acp).replace(/<svg(?![^>]*xmlns)/, '<svg xmlns="http://www.w3.org/2000/svg"'), 'image/svg+xml').documentElement; svg.setAttribute('width', 120); svg.setAttribute('height', 120); svg.setAttribute('color', COLOR[x.provider]); svg.setAttribute('style', `color:${COLOR[x.provider]}`); const l = await pic('data:image/svg+xml,' + encodeURIComponent(new XMLSerializer().serializeToString(svg)));
    g.fillStyle = '#1b1e1c'; g.fillRect(80, y, W - 160, bar); g.fillStyle = COLOR[x.provider]; g.fillRect(80, y, Math.max(14, (W - 160) * p), bar); const q = bar - 28, mid = y + bar / 2, text = Math.min(72, bar / 2); g.fillStyle = '#0c0d0c'; g.fillRect(94, y + 14, q, q); if (l) g.drawImage(l, 94 + q * .1, y + 14 + q * .1, q * .8, q * .8); put(AI[x.provider], 118 + q, mid + text * .36, text, '#fff', 480); g.textAlign = 'right'; put(p < .01 ? '<1%' : Math.round(p * 100) + '%', W - 104, mid + text * .36, text, '#fff', 200); g.textAlign = 'left'; y += bar + 16; }
  const box = (i, v, l) => { const x = 80 + i % 2 * 468, by = 1270 + (i >> 1) * 190; g.fillStyle = '#151815e6'; g.fillRect(x, by, 452, 174); put(v, x + 28, by + 92, 72, '#fff', 400); put(l, x + 28, by + 142, 31, '#8b9a90', 400, 600); };
  box(0, d.best ? date(d.best.day).toLocaleDateString(locale, { day: 'numeric', month: 'short' }) : '–', d.best ? t`strongest day, ${compact(d.best.tokens)}` : t('strongest day')); box(1, d.streak === 1 ? t('1 day') : t`${d.streak} days`, t('longest streak'));
  box(2, compact(d.messages), t('messages in Jump Code')); box(3, d.hour === null ? '–' : new Date(2000, 0, 1, d.hour).toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' }), d.hour === null ? t('favorite hour') : d.hour >= 22 || d.hour < 5 ? t('favorite hour, night owl') : t('favorite hour'));
  put('Jump Code', 82, 1740, 52); put(t('All your AIs in one chat'), 82, 1790, 34, '#8b9a90', W - 160, 600);
}
export function WrappedPage() {
  const now = new Date(), [year, setYear] = useState(String(now.getMonth() ? now.getFullYear() : now.getFullYear() - 1)), [d, setD] = useState(null), ref = useRef(); // in January the past year is the interesting one
  useEffect(() => { let on = true; setD(null); call('wrapped', year || null).then(x => on && setD(x), e => toast(e.message, 'error')); return () => { on = false; }; }, [year]);
  useEffect(() => { if (d?.tokens && ref.current) draw(ref.current, d).catch(e => toast(e.message, 'error')); }, [d]);
  const bytes = () => new Promise(done => ref.current.toBlob(async b => done(new Uint8Array(await b.arrayBuffer())), 'image/png')), years = [...new Set([year, ...d?.years || []].filter(Boolean))].sort().reverse();
  return html`<${Page} title="Jump Wrapped" sub="Your time with the AIs as a picture to share. Counted on your PC, without account names or chats." act=${html`<select class="inp w" aria-label="Period" value=${year} onChange=${e => setYear(e.target.value)}>${years.map(y => html`<option value=${y} selected=${y === year}>${y}</option>`)}<option value="">${t('All time')}</option></select>`}>
    ${!d ? html`<div class="center pad"><${Head} s=${44} busy=${true} /><p class="mute">Counting tokens in your chats …</p></div>` : !d.tokens ? html`<div class="nothing"><${Icon} n="gift" s=${28} /><p>There is nothing to show for this period yet.</p></div>` : html`<div class="wr"><canvas ref=${ref} role="img" aria-label=${t`${compact(d.tokens)} tokens, longest streak ${d.streak} days`}></canvas>${!S.phone && html`<div class="btns"><button class="btn pri" onClick=${async () => { const f = await run('saveImage', await bytes(), `Jump-Wrapped-${year || 'all'}.png`); if (f) toast(t('Picture saved')); }}><${Icon} n="download" s=${15} />Save picture</button><button class="btn" onClick=${async () => { await run('copyImage', await bytes()); toast(t('Copied')); }}><${Icon} n="copy" s=${15} />Copy</button></div>`}</div>`}</${Page}>`;
}
