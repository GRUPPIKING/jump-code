import { S, html, t, useEffect, useRef, useState, EFFORT, Icon } from './lib.js';
import { sound, calm } from './fx.js';

// The effort slider. Claude: a pixel fire that grows with every level. ChatGPT: an aurora with orbiting dots,
// and a separate infinity button for the persistent mode. Everything is drawn on one canvas.
const NAMES = { claude: { xhigh: t('Extra') }, codex: { low: t('Light') } };
export const effortName = (p, l) => NAMES[p]?.[l] || EFFORT[l] || l;
const H = 106, TRACK = 30, EDGE = 14, PAD = EDGE + 15, CELL = 3, FIRE = 18;
const mix = (a, b, k) => a.map((v, i) => Math.round(v + (b[i] - v) * k));
const FLAME = (() => { const stops = [[60, 16, 8], [150, 48, 24], [217, 119, 87], [246, 170, 78], [255, 226, 140], [255, 250, 226]], out = []; for (let i = 0; i <= 36; i++) { const x = i / 36 * (stops.length - 1), n = Math.min(stops.length - 2, x | 0); out.push(mix(stops[n], stops[n + 1], x - n)); } return out; })();

function engine(canvas, kind) {
  const g = canvas.getContext('2d'), st = { kind, n: 5, target: 0, pos: 0, vel: 0, endless: 0, loop: false, bits: [], rings: [], heat: null, cols: 0, power: 0, drag: false, t: 0 };
  let raf, last = performance.now(), acc = 0, W = 0;
  const x = p => PAD + p * (W - 2 * PAD), Y = H - TRACK / 2 - EDGE, frac = () => st.pos;
  function size() { const r = canvas.getBoundingClientRect(), d = Math.min(2, devicePixelRatio || 1); if (!r.width) return; W = r.width; canvas.width = W * d; canvas.height = H * d; g.setTransform(d, 0, 0, d, 0, 0); st.cols = Math.ceil(W / CELL); st.heat = new Float32Array(st.cols * FIRE); }
  const ro = new ResizeObserver(size); ro.observe(canvas); size();
  st.burst = (strong = 1) => {
    if (calm()) return; const px = x(st.target), c = kind === 'claude' ? [[255, 210, 120], [246, 170, 78], [217, 119, 87]] : [[25, 185, 138], [150, 255, 214], [255, 255, 255]];
    for (let i = 0; i < 16 + 26 * strong; i++) { const a = Math.random() * 6.28, v = 40 + Math.random() * 130 * (.5 + strong); st.bits.push({ x: px, y: Y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 60, l: 0, m: .35 + Math.random() * .5, s: 1.5 + Math.random() * 3, c: c[i % 3] }); }
    st.rings.push({ x: px, l: 0, s: strong });
  };
  const pill = (x0, x1, h) => { g.beginPath(); g.roundRect(x0, Y - h / 2, Math.max(h, x1 - x0), h, h / 2); };

  function fire(dt) {
    acc += dt; const { heat, cols } = st, edge = x(frac()) / CELL, p = st.power;
    while (acc > .033) {
      acc -= .033;
      for (let c = 0; c < cols; c++) { const near = Math.max(0, 1 - Math.abs(c - edge) / 9), on = c * CELL > PAD - 8 && c < edge + 3; heat[(FIRE - 1) * cols + c] = on ? Math.min(36, (p * 23 + near * 17 * (.3 + p)) * (.35 + Math.random() * .75)) : 0; }
      for (let r = 0; r < FIRE - 1; r++) for (let c = 0; c < cols; c++) { const k = Math.random() * 3 | 0, from = heat[(r + 1) * cols + Math.max(0, Math.min(cols - 1, c + k - 1))]; heat[r * cols + c] = Math.max(0, from - Math.random() * (9.5 - p * 6)); }
    }
    for (let r = 0; r < FIRE; r++) for (let c = 0; c < cols; c++) { const h = heat[r * cols + c] | 0; if (h < 5) continue; const [a, b, d] = FLAME[Math.min(36, h)]; g.fillStyle = `rgba(${a},${b},${d},${Math.min(.92, h / 17)})`; g.fillRect(c * CELL, Y - TRACK / 2 - (FIRE - r - 2) * CELL, CELL, CELL); }
  }
  function aurora() {
    const p = st.power, edge = x(frac()), top = Y - TRACK / 2 + 4; g.save(); g.globalCompositeOperation = document.documentElement.dataset.theme === 'light' ? 'multiply' : 'lighter';
    const hues = p > .82 ? [[25, 185, 138], [60, 160, 255], [170, 110, 255]] : [[25, 185, 138], [20, 150, 170], [120, 255, 200]];
    hues.forEach((c, i) => {
      const amp = (5 + p * 30) * (1 - i * .17), g2 = g.createLinearGradient(0, top - amp * 1.6, 0, top + 6); g2.addColorStop(0, `rgba(${c},0)`); g2.addColorStop(1, `rgba(${c},${.16 + p * .34})`); g.fillStyle = g2; g.beginPath(); g.moveTo(PAD - 6, top + 8);
      for (let q = PAD - 6; q <= edge + 10; q += 5) { const k = Math.min(1, (q - PAD + 20) / 40) * Math.min(1, (edge + 16 - q) / 34); g.lineTo(q, top - Math.max(0, k) * amp * (.62 + .38 * Math.sin(q * .031 * (1 + i * .4) + st.t * (1.4 + i * .7)) + .3 * Math.sin(q * .073 - st.t * (2.1 - i * .5)))); }
      g.lineTo(edge + 10, top + 8); g.fill();
    });
    for (let i = 0; i < p * 26; i++) { const q = PAD + ((i * 61.7 + st.t * (4 + i % 5)) % Math.max(20, edge - PAD)), y = 18 + (i * 37 % 40), a = .5 + .5 * Math.sin(st.t * 3 + i * 1.9); g.fillStyle = `rgba(200,255,235,${a * p * .85})`; g.fillRect(q, y, 1.6, 1.6); }
    g.restore();
  }
  function frame(now) {
    raf = requestAnimationFrame(frame); const dt = Math.min(.04, (now - last) / 1000); last = now; if (!W) return size(); st.t += dt;
    const still = calm(); // springy thumb
    if (still || st.drag) { st.vel = 0; st.pos += (st.target - st.pos) * (still ? 1 : Math.min(1, dt * 28)); } else { st.vel += (st.target - st.pos) * 340 * dt; st.vel *= Math.exp(-15 * dt); st.pos += st.vel * dt; }
    st.power += (st.target - st.power) * Math.min(1, dt * 5); st.endless += ((st.loop ? 1 : 0) - st.endless) * Math.min(1, dt * 5);
    g.clearRect(0, 0, W, H); const light = document.documentElement.dataset.theme === 'light', edge = x(frac()), max = st.power > .93;
    if (!still) kind === 'claude' ? st.heat && fire(dt) : aurora();
    // track
    pill(EDGE, W - EDGE, TRACK); g.fillStyle = light ? '#dcd8cc' : '#1d1d1d'; g.fill();
    const fill = g.createLinearGradient(EDGE, 0, edge + 15, 0);
    if (kind === 'claude') { fill.addColorStop(0, '#7a3018'); fill.addColorStop(.6, '#d97757'); fill.addColorStop(1, max ? '#ffd27a' : '#f0a06a'); } else { fill.addColorStop(0, '#0b5a45'); fill.addColorStop(.65, '#19b98a'); fill.addColorStop(1, max ? '#8e7bff' : '#7ff0c8'); }
    g.save(); g.shadowColor = kind === 'claude' ? '#f08a4a' : '#19b98a'; g.shadowBlur = still ? 0 : 3 + st.power * 11; pill(EDGE, edge + TRACK / 2, TRACK); g.fillStyle = fill; g.fill(); g.restore();
    if (st.power > .3 && !still) { g.save(); pill(EDGE, edge + TRACK / 2, TRACK); g.clip(); const s = (st.t * (90 + 160 * st.power)) % (W + 160) - 80, sh = g.createLinearGradient(s - 50, 0, s + 50, 0); sh.addColorStop(0, '#fff0'); sh.addColorStop(.5, `rgba(255,255,255,${.12 + st.power * .3})`); sh.addColorStop(1, '#fff0'); g.fillStyle = sh; g.fillRect(0, Y - TRACK, W, TRACK * 2); g.restore(); }
    for (let i = 0; i < st.n; i++) { const p = i / (st.n - 1), q = x(p), on = q < edge - 8, near = Math.max(0, 1 - Math.abs(q - edge) / 40); g.beginPath(); g.arc(q, Y, 2.6 + near * 1.6, 0, 7); g.fillStyle = on ? '#ffffffb0' : light ? '#9d9888' : '#6a6a6a'; g.fill(); }
    // infinity path of the persistent mode
    if (st.endless > .02) { g.save(); g.globalAlpha = st.endless; for (let i = 0; i < 70; i++) { const a = st.t * 2.2 - i * .055, d = 1 + Math.sin(a) ** 2, q = W / 2 + Math.cos(a) / d * W * .4, y = 42 + Math.sin(a) * Math.cos(a) / d * 50; g.fillStyle = `hsla(${160 + i * 1.8},85%,${light ? 40 : 68}%,${1 - i / 70})`; g.beginPath(); g.arc(q, y, 4.2 - i * .05, 0, 7); g.fill(); } g.restore(); }
    // thumb: stretches with speed, trembles at the top
    const sq = Math.min(.42, Math.abs(st.vel) * .11), sh = max && !still ? (Math.random() - .5) * 1.6 : 0; g.save(); g.translate(edge + sh, Y + sh); g.scale(1 + sq, 1 - sq * .6);
    g.shadowColor = '#0008'; g.shadowBlur = 7; g.shadowOffsetY = 1; g.beginPath(); g.arc(0, 0, st.drag ? 14.5 : 12.5, 0, 7); g.fillStyle = '#fff'; g.fill(); g.shadowBlur = g.shadowOffsetY = 0;
    g.beginPath(); g.arc(0, 0, 4 + st.power * 2.4, 0, 7); g.fillStyle = kind === 'claude' ? '#d97757' : max ? '#7d6bf0' : '#19b98a'; g.fill(); g.restore();
    if (kind === 'codex' && !still) { const k = Math.round(st.power * (st.n - 1)) + 1; for (let i = 0; i < k; i++) { const a = st.t * (2.2 + st.power * 2.6) + i * 6.283 / k, tilt = i % 2 ? .7 : -.7, ox = Math.cos(a) * 21, oy = Math.sin(a) * 8; g.fillStyle = i % 3 === 2 ? '#a9c4ff' : '#b8ffe6'; g.beginPath(); g.arc(edge + ox * Math.cos(tilt) - oy * Math.sin(tilt), Y + ox * Math.sin(tilt) + oy * Math.cos(tilt), 2, 0, 7); g.fill(); } }
    for (let i = st.rings.length; i--;) { const r = st.rings[i]; r.l += dt * 2; if (r.l > 1) { st.rings.splice(i, 1); continue; } g.beginPath(); g.arc(r.x, Y, 12 + r.l * (30 + 50 * r.s), 0, 7); g.lineWidth = 3 * (1 - r.l); g.strokeStyle = kind === 'claude' ? `rgba(255,190,110,${1 - r.l})` : `rgba(120,255,210,${1 - r.l})`; g.stroke(); }
    for (let i = st.bits.length; i--;) { const b = st.bits[i]; b.l += dt; if (b.l > b.m) { st.bits.splice(i, 1); continue; } b.vy += 260 * dt; b.x += b.vx * dt; b.y += b.vy * dt; g.fillStyle = `rgba(${b.c},${1 - b.l / b.m})`; g.fillRect(b.x, b.y, b.s, b.s); }
  }
  raf = requestAnimationFrame(frame); st.stop = () => { cancelAnimationFrame(raf); ro.disconnect(); }; st.at = px => Math.max(0, Math.min(1, (px - PAD) / (W - 2 * PAD))); return st;
}

export function Effort({ a, levels, value, onPick }) {
  const kind = a.provider === 'codex' ? 'codex' : 'claude', steps = levels.filter(l => l !== 'persistent'), endless = levels.includes('persistent'), loop = value === 'persistent', idx = Math.max(0, steps.indexOf(loop ? steps.at(-1) : value));
  const canvas = useRef(), st = useRef(), [live, setLive] = useState(null), shown = live ?? idx, name = loop && live === null ? effortName(kind, 'persistent') : effortName(kind, steps[shown]);
  useEffect(() => { st.current = engine(canvas.current, kind); return () => st.current.stop(); }, [kind]);
  useEffect(() => { const s = st.current; s.n = steps.length; s.loop = loop; if (!s.drag) s.target = steps.length > 1 ? idx / (steps.length - 1) : 1; if (!s.ready) { s.ready = true; s.pos = s.power = 0; } }, [idx, loop, steps.length]);
  const pick = (i, strong) => { const s = st.current; s.target = i / (steps.length - 1); s.burst(strong ?? i / (steps.length - 1)); sound('tick', i / (steps.length - 1)); onPick(steps[i]); };
  const near = e => Math.round(st.current.at(e.clientX - canvas.current.getBoundingClientRect().left) * (steps.length - 1));
  function down(e) {
    const s = st.current, el = e.currentTarget; el.setPointerCapture(e.pointerId); el.focus(); let i = near(e); s.drag = true; s.loop = false; s.target = s.at(e.clientX - canvas.current.getBoundingClientRect().left); setLive(i); sound('tick', i / (steps.length - 1));
    const move = v => { s.target = s.at(v.clientX - canvas.current.getBoundingClientRect().left); const n = near(v); if (n !== i) { i = n; setLive(n); sound('tick', n / (steps.length - 1)); } };
    const up = () => { el.removeEventListener('pointermove', move); s.drag = false; setLive(null); pick(i); }; el.addEventListener('pointermove', move); el.addEventListener('pointerup', up, { once: true }); el.addEventListener('pointercancel', up, { once: true });
  }
  const key = e => { const n = { ArrowRight: idx + 1, ArrowUp: idx + 1, ArrowLeft: idx - 1, ArrowDown: idx - 1, Home: 0, End: steps.length - 1 }[e.key]; if (n === undefined) return; e.preventDefault(); const i = Math.max(0, Math.min(steps.length - 1, n)); if (i !== idx || loop) pick(i); };
  return html`<div class=${`eff2 ai-${kind}${loop ? ' loop' : ''}`}><div class="eff-h"><small>${kind === 'codex' ? t('Thinking') : t('Effort')}</small><b class="eff-name" key=${name}>${[...name].map((c, i) => html`<i style=${`animation-delay:${i * 22}ms`}>${c === ' ' ? '\u00a0' : c}</i>`)}</b>${endless && html`<button class=${'inf' + (loop ? ' on' : '')} aria-pressed=${loop} title=${t('Persistent: keeps working until the task is done')} onClick=${() => { if (loop) return pick(idx); sound('switch'); st.current.burst(1); onPick('persistent'); }}><${Icon} n="infinity" s=${18} /></button>`}</div>
    <div class="eff-s" role="slider" tabindex="0" aria-label=${t('Effort')} aria-valuemin="0" aria-valuemax=${steps.length - 1} aria-valuenow=${idx} aria-valuetext=${name} onPointerDown=${down} onKeyDown=${key}><canvas ref=${canvas}></canvas></div>
    <div class="eff-e"><span>Faster</span><span>Smarter</span></div></div>`;
}
