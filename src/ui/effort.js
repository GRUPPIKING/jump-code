import { S, html, t, useEffect, useRef, useState, EFFORT, Icon } from './lib.js';
import { sound, calm } from './fx.js';
import { show } from './show.js';

// The effort slider. Claude: a pixel fire with smoke and embers. ChatGPT: the thumb is a black hole that swallows light,
// at the top level it gets a face. OpenCode: code rains onto the track. Choosing a level also starts the show in show.js,
// and a separate infinity button for the persistent mode. Everything is drawn on one canvas.
const NAMES = { claude: { xhigh: t('Extra') }, codex: { low: t('Light') } };
const KIND = { codex: 'codex', opencode: 'opencode' }, SHADES = { claude: ['#7a3018', '#d97757', '#f0a06a', '#ffd27a', '#f08a4a'], codex: ['#0b5a45', '#19b98a', '#7ff0c8', '#8e7bff', '#19b98a'], opencode: ['#43287f', '#a584e8', '#cdb8ff', '#ffffff', '#a584e8'] };
const BITS = { claude: [[255, 210, 120], [246, 170, 78], [217, 119, 87]], codex: [[25, 185, 138], [150, 255, 214], [255, 255, 255]], opencode: [[165, 132, 232], [205, 184, 255], [255, 255, 255]] };
const skin = new Image(); skin.src = 'skin.png';
export const effortName = (p, l) => NAMES[p]?.[l] || EFFORT[l] || l;
const H = 106, TRACK = 30, EDGE = 14, PAD = EDGE + 15, CELL = 3, FIRE = 18;
const mix = (a, b, k) => a.map((v, i) => Math.round(v + (b[i] - v) * k));
const FLAME = (() => { const stops = [[60, 16, 8], [150, 48, 24], [217, 119, 87], [246, 170, 78], [255, 226, 140], [255, 250, 226]], out = []; for (let i = 0; i <= 36; i++) { const x = i / 36 * (stops.length - 1), n = Math.min(stops.length - 2, x | 0); out.push(mix(stops[n], stops[n + 1], x - n)); } return out; })();

function engine(canvas, kind) {
  const g = canvas.getContext('2d'), st = { kind, n: 5, target: 0, pos: 0, vel: 0, endless: 0, loop: false, bits: [], rings: [], smoke: [], dust: [], heat: null, cols: 0, power: 0, drag: false, t: 0 };
  let raf, last = performance.now(), acc = 0, W = 0;
  const x = p => PAD + p * (W - 2 * PAD), Y = H - TRACK / 2 - EDGE, frac = () => st.pos;
  function size() { const r = canvas.getBoundingClientRect(), d = Math.min(2, devicePixelRatio || 1); if (!r.width) return; W = r.width; canvas.width = W * d; canvas.height = H * d; g.setTransform(d, 0, 0, d, 0, 0); st.cols = Math.ceil(W / CELL); st.heat = new Float32Array(st.cols * FIRE); }
  const ro = new ResizeObserver(size); ro.observe(canvas); size();
  st.burst = (strong = 1) => {
    if (calm()) return; const px = x(st.target), c = BITS[kind];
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
  // ChatGPT: black disc with a glowing rim, at the top the face of the skin that blinks. OpenCode: the screen of its bot.
  function face(x, y, max) {
    const blink = st.t % 3.4 < .1 || (st.t % 3.4 > .24 && st.t % 3.4 < .34); g.save(); g.translate(x, y);
    if (kind === 'codex') {
      const r = 11 + st.power * 3.5; g.shadowColor = '#7ff0c8'; g.shadowBlur = 6 + st.power * 12; g.beginPath(); g.arc(0, 0, r + 1.6, 0, 7); g.fillStyle = max ? '#b9a8ff' : '#8ff5d2'; g.fill(); g.shadowBlur = 0; g.beginPath(); g.arc(0, 0, r, 0, 7); g.fillStyle = '#050807'; g.fill();
      if (!max || !skin.complete) { g.strokeStyle = '#8ff5d2'; g.lineWidth = 1.6; g.beginPath(); g.ellipse(0, 0, r * 1.5, r * .38, -.32, st.t * 3, st.t * 3 + 4.4); g.stroke(); }
      else { g.imageSmoothingEnabled = false; g.drawImage(skin, 8, 8, 8, 8, -9, -8, 18, 18); g.drawImage(skin, 40, 8, 8, 8, -10, -9, 20, 20); if (blink) { g.fillStyle = '#111'; g.fillRect(-7, -2, 3, 3); g.fillRect(4, -2, 3, 3); } }
    } else { g.fillStyle = max ? '#fff' : '#a584e8'; g.fillRect(-13, -10, 26, 20); g.fillStyle = '#15101f'; g.fillRect(-10.5, -7.5, 21, 15); g.fillStyle = '#fff'; if (blink) { g.fillRect(-7, -1, 4, 1.5); g.fillRect(3, -1, 4, 1.5); } else { g.fillRect(-6.5, -4, 3, 5); g.fillRect(3.5, -4, 3, 5); } g.fillRect(-2.5, 3.5, 5, 1.8); }
    g.restore();
  }
  // light grey puffs that rise from the flames
  function smoke(dt, edge) {
    if (st.power > .45 && Math.random() < dt * 9 * st.power) st.smoke.push({ x: PAD + Math.random() * (edge - PAD), y: Y - 24 - st.power * 16, s: 3, l: 0, v: 14 + Math.random() * 14 });
    for (let i = st.smoke.length; i--;) { const m = st.smoke[i]; m.l += dt / 1.7; if (m.l > 1) { st.smoke.splice(i, 1); continue; } m.y -= m.v * dt; m.x += Math.sin(m.l * 7 + m.v) * 9 * dt; m.s += 5 * dt; g.fillStyle = `rgba(150,145,140,${.3 * Math.sin(m.l * Math.PI)})`; g.fillRect(Math.round((m.x - m.s / 2) / CELL) * CELL, Math.round(m.y / CELL) * CELL, Math.ceil(m.s / CELL) * CELL, Math.ceil(m.s / CELL) * CELL); }
  }
  // everything near the thumb spirals into it
  function hole(dt, edge) {
    const p = st.power, reach = 26 + 62 * p; for (let n = dt * (14 + 150 * p); n > Math.random(); n--) st.dust.push({ a: Math.random() * 6.28, r: reach * (.55 + Math.random() * .6), c: Math.random() < .6 ? [110, 240, 195] : p > .8 ? [170, 140, 255] : [235, 255, 248] });
    g.save(); g.globalCompositeOperation = document.documentElement.dataset.theme === 'light' ? 'multiply' : 'lighter';
    for (let i = st.dust.length; i--;) { const d = st.dust[i], q = d.r, b = d.a; d.r -= (16 + 760 / d.r) * dt * (.6 + p); d.a += (1.2 + 95 / d.r) * dt; if (d.r < 11) { st.dust.splice(i, 1); continue; } g.strokeStyle = `rgba(${d.c},${Math.min(.9, (1.15 - d.r / reach / 1.15) * 1.3)})`; g.lineWidth = 1.7; g.beginPath(); g.moveTo(edge + Math.cos(b - .1) * q, Y + Math.sin(b - .1) * q * .62); g.lineTo(edge + Math.cos(d.a) * d.r, Y + Math.sin(d.a) * d.r * .62); g.stroke(); }
    g.restore();
  }
  // code falls onto the filled part of the track
  function rain(edge) {
    const p = st.power, dark = document.documentElement.dataset.theme !== 'light', top = Y - TRACK / 2; g.font = '600 10px "Cascadia Mono", Consolas, monospace'; g.textAlign = 'center';
    for (let c = 0, x0 = PAD - 6; x0 + c * 9 < edge + 8; c++) { const h = Math.sin(c * 91.7) * .5 + .5; if (h > .25 + p * .8) continue; const len = 2 + p * 5, v = 26 + 46 * (Math.sin(c * 37.3) * .5 + .5) * (.5 + p), head = (st.t * v + h * 300) % (top + len * 11); for (let r = 0; r < len; r++) { const y = head - r * 11; if (y < 4 || y > top) continue; const k = Math.floor(st.t * 7 + c * 5 + r * 3); g.fillStyle = r === 0 ? (dark ? `rgba(255,255,255,${.35 + p * .6})` : `rgba(80,45,160,${.4 + p * .6})`) : `rgba(${dark ? '178,146,255' : '125,87,207'},${(1 - r / len) * (.25 + p * .65)})`; g.fillText('{}<>=/;01#$+x'[k % 13], x0 + c * 9, y); } }
  }
  function frame(now) {
    raf = requestAnimationFrame(frame); const dt = Math.min(.04, (now - last) / 1000); last = now; if (!W) return size(); st.t += dt;
    const still = calm(); // springy thumb
    if (still || st.drag) { st.vel = 0; st.pos += (st.target - st.pos) * (still ? 1 : Math.min(1, dt * 28)); } else { st.vel += (st.target - st.pos) * 340 * dt; st.vel *= Math.exp(-15 * dt); st.pos += st.vel * dt; }
    st.power += (st.target - st.power) * Math.min(1, dt * 5); st.endless += ((st.loop ? 1 : 0) - st.endless) * Math.min(1, dt * 5);
    g.clearRect(0, 0, W, H); const light = document.documentElement.dataset.theme === 'light', edge = x(frac()), max = st.power > .93;
    if (!still) { if (kind === 'claude') { if (st.heat) fire(dt); smoke(dt, edge); } else if (kind === 'opencode') rain(edge); else hole(dt, edge); }
    // track
    pill(EDGE, W - EDGE, TRACK); g.fillStyle = light ? '#dcd8cc' : '#1d1d1d'; g.fill();
    const fill = g.createLinearGradient(EDGE, 0, edge + 15, 0);
    const tone = SHADES[kind]; fill.addColorStop(0, tone[0]); fill.addColorStop(.62, tone[1]); fill.addColorStop(1, max ? tone[3] : tone[2]);
    g.save(); g.shadowColor = tone[4]; g.shadowBlur = still ? 0 : 3 + st.power * 11; pill(EDGE, edge + TRACK / 2, TRACK); g.fillStyle = fill; g.fill(); g.restore();
    if (st.power > .3 && !still) { g.save(); pill(EDGE, edge + TRACK / 2, TRACK); g.clip(); const s = (st.t * (90 + 160 * st.power)) % (W + 160) - 80, sh = g.createLinearGradient(s - 50, 0, s + 50, 0); sh.addColorStop(0, '#fff0'); sh.addColorStop(.5, `rgba(255,255,255,${.12 + st.power * .3})`); sh.addColorStop(1, '#fff0'); g.fillStyle = sh; g.fillRect(0, Y - TRACK, W, TRACK * 2); g.restore(); }
    for (let i = 0; i < st.n; i++) { const p = i / (st.n - 1), q = x(p), on = q < edge - 8, near = Math.max(0, 1 - Math.abs(q - edge) / 40); g.beginPath(); g.arc(q, Y, 2.6 + near * 1.6, 0, 7); g.fillStyle = on ? '#ffffffb0' : light ? '#9d9888' : '#6a6a6a'; g.fill(); }
    // infinity path of the persistent mode
    if (st.endless > .02) { g.save(); g.globalAlpha = st.endless; for (let i = 0; i < 70; i++) { const a = st.t * 2.2 - i * .055, d = 1 + Math.sin(a) ** 2, q = W / 2 + Math.cos(a) / d * W * .4, y = 42 + Math.sin(a) * Math.cos(a) / d * 50; g.fillStyle = `hsla(${160 + i * 1.8},85%,${light ? 40 : 68}%,${1 - i / 70})`; g.beginPath(); g.arc(q, y, 4.2 - i * .05, 0, 7); g.fill(); } g.restore(); }
    // thumb: stretches with speed, trembles at the top
    const sq = Math.min(.42, Math.abs(st.vel) * .11), sh = max && !still ? (Math.random() - .5) * 1.6 : 0; g.save(); g.translate(edge + sh, Y + sh); g.scale(1 + sq, 1 - sq * .6);
    g.shadowColor = '#0008'; g.shadowBlur = 7; g.shadowOffsetY = 1; g.beginPath(); g.arc(0, 0, st.drag ? 14.5 : 12.5, 0, 7); g.fillStyle = '#fff'; g.fill(); g.shadowBlur = g.shadowOffsetY = 0;
    g.beginPath(); g.arc(0, 0, 4 + st.power * 2.4, 0, 7); g.fillStyle = tone[1]; if (kind === 'claude') g.fill(); g.restore(); if (kind !== 'claude') face(edge + sh, Y + sh, max);
    for (let i = st.rings.length; i--;) { const r = st.rings[i]; r.l += dt * 2; if (r.l > 1) { st.rings.splice(i, 1); continue; } g.beginPath(); g.arc(r.x, Y, 12 + r.l * (30 + 50 * r.s), 0, 7); g.lineWidth = 3 * (1 - r.l); g.strokeStyle = `rgba(${BITS[kind][1]},${1 - r.l})`; g.stroke(); }
    for (let i = st.bits.length; i--;) { const b = st.bits[i]; b.l += dt; if (b.l > b.m) { st.bits.splice(i, 1); continue; } b.vy += 260 * dt; b.x += b.vx * dt; b.y += b.vy * dt; g.fillStyle = `rgba(${b.c},${1 - b.l / b.m})`; g.fillRect(b.x, b.y, b.s, b.s); }
  }
  raf = requestAnimationFrame(frame); st.stop = () => { cancelAnimationFrame(raf); ro.disconnect(); }; st.at = px => Math.max(0, Math.min(1, (px - PAD) / (W - 2 * PAD))); return st;
}

export function Effort({ a, levels, value, onPick, ultra, onUltra }) {
  const kind = KIND[a.provider] || 'claude', steps = levels.filter(l => l !== 'persistent'), endless = levels.includes('persistent'), loop = value === 'persistent', idx = Math.max(0, steps.indexOf(loop ? steps.at(-1) : value));
  const canvas = useRef(), st = useRef(), [live, setLive] = useState(null), shown = live ?? idx, name = loop && live === null ? effortName(kind, 'persistent') : effortName(kind, steps[shown]);
  useEffect(() => { st.current = engine(canvas.current, kind); return () => st.current.stop(); }, [kind]);
  useEffect(() => { const s = st.current; s.n = steps.length; s.loop = loop; if (!s.drag) s.target = steps.length > 1 ? idx / (steps.length - 1) : 1; if (!s.ready) { s.ready = true; s.pos = s.power = 0; } }, [idx, loop, steps.length]);
  const pick = (i, strong) => { const s = st.current; s.target = i / (steps.length - 1); s.burst(strong ?? i / (steps.length - 1)); sound('tick', i / (steps.length - 1)); onPick(steps[i]); play(i / (steps.length - 1)); };
  const play = k => { const r = canvas.current.getBoundingClientRect(), w = r.width - 2 * PAD; show(kind, k, r.left + PAD + k * w, r.top + (H - TRACK / 2 - EDGE) * r.height / H); };
  const near = e => Math.round(st.current.at(e.clientX - canvas.current.getBoundingClientRect().left) * (steps.length - 1));
  function down(e) {
    const s = st.current, el = e.currentTarget; el.setPointerCapture(e.pointerId); el.focus(); let i = near(e); s.drag = true; s.loop = false; s.target = s.at(e.clientX - canvas.current.getBoundingClientRect().left); setLive(i); sound('tick', i / (steps.length - 1));
    const move = v => { s.target = s.at(v.clientX - canvas.current.getBoundingClientRect().left); const n = near(v); if (n !== i) { i = n; setLive(n); sound('tick', n / (steps.length - 1)); } };
    const up = () => { el.removeEventListener('pointermove', move); s.drag = false; setLive(null); pick(i); }; el.addEventListener('pointermove', move); el.addEventListener('pointerup', up, { once: true }); el.addEventListener('pointercancel', up, { once: true });
  }
  const key = e => { const n = { ArrowRight: idx + 1, ArrowUp: idx + 1, ArrowLeft: idx - 1, ArrowDown: idx - 1, Home: 0, End: steps.length - 1 }[e.key]; if (n === undefined) return; e.preventDefault(); const i = Math.max(0, Math.min(steps.length - 1, n)); if (i !== idx || loop) pick(i); };
  return html`<div class=${`eff2 ai-${kind}${loop ? ' loop' : ''}`}><div class="eff-h"><small>${kind === 'codex' ? t('Thinking') : t('Effort')}</small><b class="eff-name" key=${name}>${[...name].map((c, i) => html`<i style=${`animation-delay:${i * 22}ms`}>${c === ' ' ? '\u00a0' : c}</i>`)}</b>${onUltra && html`<button class=${'ultra' + (ultra ? ' on' : '')} aria-pressed=${!!ultra} title=${t('Claude plans bigger tasks with many subagents. This uses much more of your limit.')} onClick=${() => { onUltra(!ultra); sound('switch'); if (!ultra) { st.current.burst(1); play(1); } }}><${Icon} n="users" s=${14} />Ultracode</button>`}${endless && html`<button class=${'inf' + (loop ? ' on' : '')} aria-pressed=${loop} title=${t('Persistent: keeps working until the task is done')} onClick=${() => { if (loop) return pick(idx); sound('switch'); st.current.burst(1); onPick('persistent'); }}><${Icon} n="infinity" s=${18} /></button>`}</div>
    <div class="eff-s" role="slider" tabindex="0" aria-label=${t('Effort')} aria-valuemin="0" aria-valuemax=${steps.length - 1} aria-valuenow=${idx} aria-valuetext=${name} onPointerDown=${down} onKeyDown=${key}><canvas ref=${canvas}></canvas></div>
    <div class="eff-e"><span>Faster</span><span>Smarter</span></div>${ultra && html`<p class="ultra-n">${t('Ultracode is on: many subagents, much higher usage.')}</p>`}</div>`;
}
