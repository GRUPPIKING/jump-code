import { S, html, t, label, useEffect, useRef, Logo, AI } from './lib.js';
export const calm = () => S.config.animations === false || matchMedia('(prefers-reduced-motion: reduce)').matches;
const layer = () => document.getElementById('fx');
export const COLOR = { claude: '#d97757', codex: '#19b98a', gemini: '#5b8cff', opencode: '#a584e8', acp: '#e6c700', none: '#d97757' };

// ---------- Sounds (generated, no files) ----------
let ctx;
export function sound(kind, level = 0) {
  if (!S.config.sound) return;
  try {
    ctx ||= new AudioContext();
    const seq = { done: [[660, 0], [880, .09]], ask: [[740, 0], [740, .14]], switch: [[440, 0], [554, .07], [659, .14]], tick: [[330 + 550 * level, 0]], small: [[523, 0], [659, .09], [784, .18]], huge: [[523, 0], [659, .1], [784, .2], [1047, .3], [784, .45], [1047, .55], [1319, .68]] }[kind];
    for (const [f, delay] of seq || []) { const o = ctx.createOscillator(), g = ctx.createGain(), at = ctx.currentTime + delay; o.type = 'square'; o.frequency.value = f; g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(.035, at + .01); g.gain.exponentialRampToValueAtTime(.0001, at + .22); o.connect(g).connect(ctx.destination); o.start(at); o.stop(at + .25); }
  } catch {}
}

// ---------- Click: little blocks fly off ----------
document.addEventListener('pointerdown', e => {
  const b = e.target.closest?.('button,[role=button],[role=option],.click'); if (!b || b.disabled || calm()) return;
  const n = b.classList.contains('send') ? 14 : 6;
  for (let i = 0; i < n; i++) {
    const p = document.createElement('i'); p.className = 'bit'; layer().append(p);
    const a = Math.random() * 6.28, r = (n > 6 ? 34 : 18) + Math.random() * 18, s = 3 + Math.random() * 4;
    p.style.cssText = `left:${e.clientX}px;top:${e.clientY}px;width:${s}px;height:${s}px`;
    p.animate([{ transform: 'translate(-50%,-50%)', opacity: .95 }, { transform: `translate(${Math.cos(a) * r}px,${Math.sin(a) * r + 10}px) rotate(${a * 90}deg) scale(.3)`, opacity: 0 }], { duration: 380 + Math.random() * 220, easing: 'cubic-bezier(.15,.8,.4,1)' }).onfinish = () => p.remove();
  }
}, true);

// ---------- AI switch: a wave of color across the interface ----------
let lastAI = null;
export function theme(ai, x, y) {
  const el = document.documentElement; if (el.dataset.ai === ai) return;
  el.dataset.ai = ai || 'none'; if (lastAI !== null && !calm()) {
    const w = document.createElement('i'); w.className = 'wave'; w.style.cssText = `left:${x ?? innerWidth / 2}px;top:${y ?? innerHeight / 2}px;--w:${COLOR[ai] || COLOR.none}`; layer().append(w);
    w.animate([{ transform: 'translate(-50%,-50%) scale(0)', opacity: .5 }, { transform: 'translate(-50%,-50%) scale(1)', opacity: 0 }], { duration: 950, easing: 'cubic-bezier(.2,.7,.2,1)' }).onfinish = () => w.remove();
  }
  lastAI = ai;
}

// ---------- Confetti ----------
const queue = []; let playing = false;
export function celebrate(r) { queue.push(r); if (!playing) next(); }
function next() {
  const r = queue.shift(); if (!r) { playing = false; return; } playing = true;
  const huge = r.kind !== '5h' && r.kind !== 'day', ms = huge ? 8500 : 4200;
  sound(huge ? 'huge' : 'small');
  const b = document.createElement('div'); b.className = 'party ' + (huge ? 'huge' : 'small'); b.style.setProperty('--p', COLOR[r.account.provider] || COLOR.none);
  const title = huge ? t`${r.account.name} is fully recharged!` : t`${r.account.name} is back to full!`;
  b.innerHTML = '<div class="party-in"><div class="party-logo"></div><strong></strong><span></span></div>';
  let i = 0; for (const word of title.split(' ')) { const w = document.createElement('span'); w.className = 'word'; for (const c of word) { const s = document.createElement('b'); s.textContent = c; s.style.animationDelay = i++ * (huge ? 28 : 14) + 'ms'; w.append(s); } b.querySelector('strong').append(w, ' '); }
  b.querySelector('.party-in > span').textContent = t`${label(r.label)} reset · was at ${Math.round(r.was)}%`;
  const src = document.querySelector(`.logo.ai-${r.account.provider} svg`); if (src) b.querySelector('.party-logo').append(src.cloneNode(true));
  layer().append(b); const end = () => { clearTimeout(timer); b.classList.add('out'); setTimeout(() => { b.remove(); next(); }, 380); }; const timer = setTimeout(end, ms); b.onclick = end;
  if (S.config.confetti !== false && !calm()) confetti(huge, COLOR[r.account.provider] || COLOR.none);
}
function confetti(huge, main) {
  const c = document.createElement('canvas'), g = c.getContext('2d'), dpr = Math.min(2, devicePixelRatio || 1); c.className = 'confetti'; layer().append(c);
  const W = innerWidth, H = innerHeight; c.width = W * dpr; c.height = H * dpr; g.scale(dpr, dpr);
  const colors = [main, main, '#e6c700', '#e61409', '#ffffff', '#5b8cff', '#19b98a', '#a584e8'], ps = [];
  // Rectangles, blocks and tiny crowns
  const add = (x, y, vx, vy) => ps.push({ x, y, vx, vy, w: 5 + Math.random() * (huge ? 9 : 5), h: 4 + Math.random() * (huge ? 9 : 5), r: Math.random() * 6.3, vr: (Math.random() - .5) * .3, sway: Math.random() * 6.3, col: colors[Math.random() * colors.length | 0], crown: Math.random() < (huge ? .08 : .06) });
  const cannon = (x, y, dir, n, pow) => { for (let i = 0; i < n; i++) { const a = -Math.PI / 2 + dir + (Math.random() - .5) * .85, v = pow * (.45 + Math.random() * .75); add(x, y, Math.cos(a) * v, Math.sin(a) * v); } };
  if (huge) { cannon(0, H, .55, 260, 27); cannon(W, H, -.55, 260, 27); for (const [t, x] of [[700, .5], [1500, .25], [1900, .75], [2700, .5]]) setTimeout(() => cannon(W * x, H + 10, 0, 190, 29), t); }
  else { const ring = document.querySelector('.ring')?.getBoundingClientRect(); cannon(ring ? ring.left + 10 : 40, ring ? ring.top : H - 30, .5, 80, 17); }
  const t0 = performance.now(), rain = huge ? 5200 : 0; let last = t0;
  (function frame(t) {
    const dt = Math.min(2.5, (t - last) / 16.7); last = t; g.clearRect(0, 0, W, H);
    if (t - t0 < rain) for (let i = 0; i < 5; i++) add(Math.random() * W, -12, (Math.random() - .5) * 2, 1 + Math.random() * 2);
    for (let i = ps.length; i--;) {
      const p = ps[i]; p.vy += .34 * dt; p.vx *= .985 ** dt; p.vy *= (p.vy > 0 ? .955 : .985) ** dt; p.sway += .08 * dt; p.x += (p.vx + Math.sin(p.sway) * .9) * dt; p.y += p.vy * dt; p.r += p.vr * dt;
      if (p.y > H + 20) { ps.splice(i, 1); continue; }
      g.save(); g.translate(p.x, p.y); g.rotate(p.r);
      if (p.crown) { g.fillStyle = '#e6c700'; g.fillRect(-8, 0, 16, 5); g.fillRect(-8, -4, 4, 4); g.fillRect(-2, -4, 4, 4); g.fillRect(4, -4, 4, 4); g.fillStyle = '#e61409'; g.fillRect(-2, 0, 4, 5); }
      else { g.scale(1, Math.max(.12, Math.abs(Math.cos(p.r * 1.7)))); g.fillStyle = p.col; g.fillRect(-p.w / 2, -p.h / 2, p.w, p.h); }
      g.restore();
    }
    if (ps.length || t - t0 < Math.max(rain, huge ? 3200 : 0)) requestAnimationFrame(frame); else c.remove();
  })(t0);
}

// ---------- 3D head made from the Minecraft skin ----------
const FACES = { front: [8, 8], right: [0, 8], left: [16, 8], back: [24, 8], top: [8, 0], bottom: [16, 0] };
const cube = (s, off, k) => html`<div class="cube" style=${`transform:scale3d(${k},${k},${k})`}>${Object.entries(FACES).map(([f, [x, y]]) => html`<i class=${'f f-' + f} style=${`background-size:${8 * s}px ${8 * s}px;background-position:${-(x + off) * s / 8}px ${-y * s / 8}px`}>${off && f === 'front' ? html`<em></em>` : null}</i>`)}</div>`;
const heads = new Set();
addEventListener('pointermove', e => { if (heads.size && !calm()) for (const h of heads) { const r = h.getBoundingClientRect(), dx = e.clientX - r.left - r.width / 2, dy = e.clientY - r.top - r.height / 2; h.style.setProperty('--ry', Math.max(-55, Math.min(55, dx / 9)) + 'deg'); h.style.setProperty('--rx', Math.max(-28, Math.min(28, -dy / 12)) + 'deg'); } }, { passive: true });
export function Head({ s = 32, cls = '', busy }) {
  const ref = useRef(); useEffect(() => { const h = ref.current; heads.add(h); return () => heads.delete(h); }, []);
  const jump = () => { if (calm()) return; const o = { duration: 640, easing: 'cubic-bezier(.3,.1,.4,1)' }; ref.current.animate([{ translate: '0 0' }, { translate: `0 ${-s * .8}px`, offset: .45 }, { translate: '0 0' }], o); ref.current.firstChild.animate([{ rotate: 'y 0deg' }, { rotate: 'y 360deg' }], o); };
  return html`<span ref=${ref} class=${`head ${cls} ${busy ? 'busy' : ''}`} style=${`--s:${s}px`} onClick=${jump} aria-hidden="true"><span class="turn">${cube(s, 0, 1)}${cube(s, 32, 1.14)}</span></span>`;
}
export const Badge = ({ p, s = 18 }) => html`<span class=${'badge-ai ai-' + p} key=${p} title=${AI[p]}><${Logo} p=${p} s=${s} /></span>`;
