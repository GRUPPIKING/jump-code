import { S, html, useEffect, useRef, t } from './lib.js';
import { calm, COLOR } from './fx.js';
import { seasonOf } from './calendar.js';

// A small world on top of the composer that follows the calendar. Everything is drawn in pixels on one canvas
// behind the messages: weather falls through the chat, piles up on the composer, and the bot of the current AI deals with it.
export const SEASONS = { auto: t('By date'), off: t('Off'), newyear: t('New Year'), winter: t('Winter'), valentine: t('Valentine’s Day'), easter: t('Easter'), spring: t('Spring'), summer: t('Summer'), autumn: t('Autumn'), halloween: t('Halloween'), christmas: t('Christmas') };
export { seasonOf };

// ---------- Sprites: # body, d shade, w white, k dark, . empty. The last two rows are the legs (two steps) ----------
const BOT = {
  claude: ['.....#.....', '..#.###.#..', '..#######..', '.#########.', '.##wk#wk##.', '###########', '.###www###.', '..ddddddd..'],
  codex: ['....###....', '..#######..', '.#########.', '.##wk#wk##.', '###########', '.###kkk###.', '..#######..', '...ddddd...'],
  gemini: ['.....#.....', '....###....', '...#####...', '.###k#k###.', '#####k#####', '.#########.', '...#####...', '....ddd....'],
  opencode: ['###########', '#kkkkkkkkk#', '#kwkkkkkwk#', '#kwkkkkkwk#', '#kkkwwwkkk#', '###########', '...ddddd...', '..ddddddd..'],
  acp: ['.....#.....', '..#######..', '.#########.', '.##w###w##.', '.#########.', '###########', '.#########.', '..ddddddd..'],
};
const LEGS = [['..##...##..', '..dd...dd..'], ['...##.##...', '..dd...dd..'], ['..##...##..', '.dd.....dd.']];
const BUNNY = [['..w..w...', '..w..w...', '..wwww...', '.wwkwkw..', '.wwwppw..', 'wwwwwww..', 'wwwwwwww.', '.ww...ww.'], ['...w..w..', '..w..w...', '..wwww...', '.wwkwkw..', 'wwwwppw..', 'wwwwwwww.', '.wwwwww..', 'ww.....ww']];
const INK = { w: '#fff', k: '#161616', p: '#ff9db8' };
const shade = (hex, k) => '#' + [1, 3, 5].map(i => Math.round(parseInt(hex.slice(i, i + 2), 16) * k).toString(16).padStart(2, '0')).join('');
const HATS = { winter: [['..rrrrr..', '.rrrrrrr.', '.wwwwwww.']], christmas: [['w........', '.rrr.....', '..rrrrr..', '.wwwwwww.']], newyear: [['....y....', '...bbb...', '..ybbby..', '.bbbybbb.']], easter: [['..w...w..', '..p...p..', '..w...w..']], summer: [], spring: [['...sss...', '.sssssss.']], halloween: [['....g....', '..ooooo..', '.ooooooo.']], valentine: [['.rr.rr...', '.rrrrr...', '..rrr....', '...r.....']], autumn: [['..nnnnn..', '.nnnnnnnn']] };
const HUE = { r: '#d8352a', w: '#fff', y: '#ffd84a', b: '#5b6cff', p: '#ff9db8', s: '#e6c36a', g: '#3f8f3a', o: '#f08a24', n: '#8a5a34', c: '#5fd0ff' };
const FALL = { newyear: 'snow', winter: 'snow', christmas: 'snow', autumn: 'leaf', halloween: 'leaf', spring: 'petal', easter: 'petal' };
const LEAF = ['#d9772f', '#c9502a', '#e0a92e', '#a8652a'], PETAL = ['#ffc2d6', '#ffa6c4', '#ffe1ea'], EGG = [['#ff6b8b', '#ffe14d'], ['#4dabff', '#fff'], ['#7bd66a', '#ff9d3c'], ['#b07bff', '#ffe14d'], ['#ff9d3c', '#fff']];
const PX = 3, COL = 3, R = Math.random;

function world(canvas, find) {
  const g = canvas.getContext('2d'), w = { ai: 'claude', name: 'winter', time: 0 };
  let W = 0, H = 0, raf, last = performance.now(), look = 0, top = { x: 0, y: 0, w: 0 }, heights = new Float32Array(0), flakes = [], bits = [], shells = [], things = [], bot = null, bunny = null, nextShow = 2, nextSplash = 1, nextBat = 1;
  const ground = i => FALL[w.name] === 'snow' || FALL[w.name] === 'leaf' ? 3.6 + 1.7 * Math.sin(i * .07) + 1.1 * Math.sin(i * .19 + 2) + R() * .8 : 0;
  const light = () => document.documentElement.dataset.theme === 'light';
  const box = (x, y, a, b, c) => { g.fillStyle = c; g.fillRect(Math.round(x), Math.round(y), a, b); };
  const art = (rows, x, y, ink, s = PX, flip) => { rows.forEach((r, j) => { for (let i = 0; i < r.length; i++) { const c = r[flip ? r.length - 1 - i : i]; if (c !== '.' && ink[c]) box(x + i * s, y + j * s, s, s, ink[c]); } }); };
  function measure() {
    const c = canvas.getBoundingClientRect(), d = Math.min(2, devicePixelRatio || 1); if (!c.width) return;
    if (Math.abs(c.width - W) > 1 || Math.abs(c.height - H) > 1) { W = c.width; H = c.height; canvas.width = W * d; canvas.height = H * d; g.setTransform(d, 0, 0, d, 0, 0); }
    const el = find(); if (!el) return; const r = el.getBoundingClientRect(), n = Math.floor((r.width - 14) / COL);
    top = { x: r.left - c.left + 7, y: r.top - c.top, w: r.width - 14 };
    if (n > 0 && n !== heights.length) { const old = heights; heights = new Float32Array(n); for (let i = 0; i < n; i++) heights[i] = old.length ? old[Math.min(old.length - 1, Math.floor(i * old.length / n))] : ground(i); }
  }
  w.set = (name, ai) => { if (name !== w.name) { w.name = name; heights.forEach((_, i) => { heights[i] = ground(i); }); flakes = []; things = []; bits = []; shells = []; bot = bunny = null; nextShow = 1.2; plant(); } w.ai = ai; };
  function plant() {
    if (w.name === 'spring') things = Array.from({ length: 11 }, (_, i) => ({ kind: 'flower', u: .05 + i * .087 + R() * .03, grow: .15 + R() * .25, c: PETAL.concat('#ffe14d', '#c79bff')[i % 5], h: 11 + R() * 12 }));
    if (w.name === 'halloween') things = [.12, .4, .66].map(u => ({ kind: 'pumpkin', u, f: R() * 6 }));
    if (w.name === 'summer') things = [{ kind: 'pool', u: .1 }, { kind: 'ball', u: .75, v: -.05, y: 0, vy: 0 }];
  }
  const spark = (x, y, c, n = 8, v = 60, life = .7, up = 40) => { for (let i = 0; i < n; i++) { const a = R() * 6.28; bits.push({ x, y, vx: Math.cos(a) * v * R(), vy: Math.sin(a) * v * R() - up, l: 0, m: life * (.5 + R() * .6), c: Array.isArray(c) ? c[R() * c.length | 0] : c, s: 2 + R() * 2, gr: 170 }); } };

  // ---------- Weather ----------
  function weather(dt, now) {
    const kind = FALL[w.name]; if (!kind) return; const want = Math.min(130, W * (kind === 'snow' ? .1 : .03));
    if (flakes.length < want && R() < dt * want * .22) flakes.push({ x: R() * (W + 80) - 40, y: -8, v: kind === 'snow' ? 26 + R() * 42 : 24 + R() * 26, s: kind === 'snow' ? 1.6 + R() * 2.6 : 3 + R() * 2.4, p: R() * 6.3, c: kind === 'snow' ? (light() ? '#9fb4c9' : '#fff') : (kind === 'leaf' ? LEAF : PETAL)[R() * 3 | 0], a: .3 + R() * .5, r: R() * 6 });
    for (let i = flakes.length; i--;) {
      const f = flakes[i]; f.y += f.v * dt; f.p += dt * 1.6; f.x += Math.sin(f.p) * (kind === 'snow' ? 11 : 30) * dt; f.r += dt * 2;
      const c = Math.floor((f.x - top.x) / COL);
      if (c >= 0 && c < heights.length && f.y >= top.y - heights[c] && f.y < top.y + 14) { if (kind !== 'petal') for (let k = -2; k <= 2; k++) if (heights[c + k] !== undefined) heights[c + k] = Math.min(17, heights[c + k] + f.s * (.34 - Math.abs(k) * .1)); flakes.splice(i, 1); continue; }
      if (f.y > H + 10) { flakes.splice(i, 1); continue; }
      g.globalAlpha = f.a; g.fillStyle = f.c;
      if (kind === 'snow') g.fillRect(f.x, f.y, f.s, f.s); else { g.save(); g.translate(f.x, f.y); g.rotate(f.r); g.fillRect(-f.s, -f.s / 2, f.s * 2, f.s); g.fillRect(-f.s / 2, -f.s, f.s, f.s * 2); g.restore(); }
    }
    g.globalAlpha = 1; if (kind === 'petal') return;
    for (let i = 1; i < heights.length; i++) { const d = heights[i] - heights[i - 1]; if (Math.abs(d) > 2.2) { const m = (Math.abs(d) - 2.2) * .25 * Math.sign(d); heights[i] -= m; heights[i - 1] += m; } } // steep piles slide
    for (let i = 0; i < heights.length; i++) { const h = heights[i]; if (h < .6) continue; const x = top.x + i * COL; if (kind === 'snow') { box(x, top.y - h, COL, h + 1, light() ? '#c9d8e6' : '#e9f1fa'); box(x, top.y - h, COL, 1.5, light() ? '#b3c7da' : '#fff'); } else for (let y = 0; y < h; y += 3) box(x, top.y - y - 3, COL, 3, LEAF[(i * 7 + (y / 3 | 0) * 5 + (i >> 2)) % 4]); }
  }

  const heap = (x, y, n, ink) => { n = Math.min(7, Math.ceil(n)); for (let r = 0, k = 0; r < n; r++) for (let i = 0; i < n - r + 1; i++) box(x - (n - r + 1) * 1.5 + i * 3, y - 3 - r * 3, 3, 3, ink(k++ + r)); };

  // ---------- Fire above: the bot coughs in the smoke, afterwards it sweats ----------
  const fit = { cough: 0, sweat: 0, puff: 0 }, SWEAT = 16;
  const hack = now => { const p = now % 1.15; return p < .16 || (p > .26 && p < .42) ? 1 : 0; }; // two coughs, then a breath
  const puffs = (x, y, dir, now) => { const on = hack(now); if (on && !fit.puff) for (let i = 0; i < 6; i++) bits.push({ x: x + dir * 12, y: y + R() * 5, vx: dir * (22 + R() * 38), vy: -8 - R() * 16, l: 0, m: .7 + R() * .6, c: ['#8d8983', '#a9a59e', '#6f6b66'][i % 3], s: 3 + R() * 3, gr: -26, drag: 1.6 }); fit.puff = on; };
  const drops = (x, y, dt) => { if (R() < dt * 7) bits.push({ x: x + (R() < .5 ? -14 : 14), y, vx: (R() - .5) * 44, vy: -34 - R() * 24, l: 0, m: .8, c: R() < .5 ? '#6fc3ff' : '#b5e2ff', s: 3, gr: 230 }); };
  w.cough = s => { fit.cough = s; if (JOB[w.name] && heights.length) bot = { x: top.x + top.w * .14, dir: 1, up: bot ? bot.up : 0, load: 0, laps: 0, st: 'cough', wait: 0, sweat: 0 }; };

  // ---------- The bot ----------
  const JOB = { newyear: 'shovel', winter: 'shovel', christmas: 'shovel', autumn: 'rake', halloween: 'rake', spring: 'water', easter: 'collect', valentine: 'love' };
  const mean = () => heights.reduce((a, b) => a + b, 0) / (heights.length || 1);
  function drawBot(x, y, dir, step, extra) {
    const c = COLOR[w.ai] || COLOR.acp, ink = { ...INK, '#': c, d: shade(c, .72) }, body = BOT[w.ai] || BOT.acp, flip = dir < 0, hat = HATS[w.name]?.[0];
    art([...body, ...LEGS[step]], x, y - 30, ink, PX, flip);
    if (hat) art(hat, x + 3, y - 30 - hat.length * PX + (w.ai === 'opencode' ? 3 : 6), HUE, PX, flip);
    if (['winter', 'christmas', 'newyear'].includes(w.name)) { box(x + 4, y - 11, 25, 3, '#c9302c'); box(x + (flip ? 24 : 6), y - 9, 4, 6, '#a82420'); }
    extra?.(flip);
  }
  function worker(dt, now) {
    if (fit.cough) { fit.cough = Math.max(0, fit.cough - dt); const at = w.name === 'summer' ? top.x + .1 * top.w + 42 : bot?.x + 16; if (at) puffs(at, top.y - 24, 1, now); if (!fit.cough) fit.sweat = SWEAT; } else if (fit.sweat > 0) { fit.sweat -= dt; if (w.name === 'summer') drops(top.x + .1 * top.w + 42, top.y - 38, dt); }
    const job = JOB[w.name]; if (!job || !heights.length) return;
    if (!bot) { nextShow -= dt; const need = job === 'collect' ? things.filter(x => x.kind === 'egg').length >= 5 : ['shovel', 'rake'].includes(job) ? mean() > 3.4 : true; if (nextShow > 0 || !need) return; const dir = R() < .5 ? 1 : -1; bot = { x: dir > 0 ? top.x + 2 : top.x + top.w - 38, dir, up: 0, load: 0, laps: 0, st: 'rise', wait: 0 }; }
    const b = bot, walk = 46 + 10 * Math.sin(now * 5);
    if (b.sweat > 0) { b.sweat -= dt; drops(b.x + 16, top.y - 34, dt); }
    if (b.st === 'cough') { b.up = Math.min(1, b.up + dt * 3); if (!fit.cough) { b.st = 'go'; b.laps = -1; b.sweat = SWEAT; } } else if (b.st === 'rise') { b.up += dt * 2.6; if (b.up >= 1) { b.up = 1; b.st = 'go'; } } else if (b.st === 'sink') { b.up -= dt * 2.2; if (b.up <= 0) { bot = null; nextShow = 7 + R() * 9; return; } }
    else if (b.st === 'wait') { b.wait -= dt; if (b.wait <= 0) { if (++b.laps > 1) b.st = 'sink'; else { b.dir *= -1; b.st = 'go'; } } }
    else {
      b.x += b.dir * walk * dt; const tip = b.x + (b.dir > 0 ? 46 : -12), c = Math.floor((tip - top.x) / COL);
      if (job === 'shovel' || job === 'rake') for (let k = 0; k < 4; k++) { const i = c - b.dir * k; if (heights[i] > .7) { b.load += heights[i] - .5; heights[i] = .5; } }
      if (job === 'water') for (const f of things) if (f.kind === 'flower' && Math.abs(top.x + f.u * top.w - tip) < 14) { f.grow = Math.min(1, f.grow + dt * 1.5); if (R() < .3) spark(top.x + f.u * top.w, top.y - 4, '#7fd4ff', 1, 20, .4, 10); }
      if (job === 'collect') for (let i = things.length; i--;) { const e = things[i]; if (e.kind === 'egg' && Math.abs(top.x + e.u * top.w - b.x - 16) < 12) { spark(top.x + e.u * top.w, top.y - 8, e.c, 14, 90); things.splice(i, 1); b.load++; } }
      if (job === 'love' && R() < dt * 1.6) bits.push({ x: b.x + 16, y: top.y - 36, vx: (R() - .5) * 20, vy: -30 - R() * 26, l: 0, m: 2.4, heart: 1, c: ['#ff5c7a', '#ff8fa6', '#e63b5e'][R() * 3 | 0], s: 2, gr: -4 });
      const end = b.dir > 0 ? b.x > top.x + top.w - 40 : b.x < top.x + 4;
      if (end) { if (b.load > 1 && job !== 'collect' && FALL[w.name]) { const n = Math.min(70, 8 + b.load / 5), ex = b.dir > 0 ? top.x + top.w + 4 : top.x - 6; for (let i = 0; i < n; i++) bits.push({ x: ex + (R() - .5) * 12, y: top.y - R() * 18, vx: b.dir * (25 + R() * 75), vy: -50 - R() * 80, l: 0, m: 1.7, c: FALL[w.name] === 'snow' ? (light() ? '#b3c7da' : '#fff') : LEAF[R() * 4 | 0], s: 2 + R() * 4, gr: 330 }); } b.load = 0; b.st = 'wait'; b.wait = .9; }
    }
    const moving = b.st === 'go', step = moving ? [0, 1, 0, 2][Math.floor(now * 7) % 4] : 0, floor = top.y + (1 - b.up) * 40, lift = moving ? 0 : Math.max(0, Math.sin(now * 5)) * 2;
    g.save(); g.beginPath(); g.rect(0, 0, W, top.y + 1); g.clip();
    const jerk = b.st === 'cough' ? hack(now) : 0;
    drawBot(b.x + jerk * 3 * b.dir, floor - lift + jerk * 2, b.dir, step, flip => {
      const hx = flip ? b.x - 1 : b.x + 33, s = flip ? -1 : 1, push = moving ? Math.sin(now * 9) * 1.5 : 0, line = (a, y1, c, d, col, lw = 3) => { g.strokeStyle = col; g.lineWidth = lw; g.beginPath(); g.moveTo(a, y1); g.lineTo(c, d); g.stroke(); };
      if (job === 'shovel') { line(hx - s * 5, floor - 17, hx + s * 9 + push, floor - 3, '#9a6a3c'); box(flip ? hx - 15 + push : hx + 7 + push, floor - 9, 8, 9, '#c4ccd6'); heap(hx + s * 19 + push, floor, b.load / 9, () => light() ? '#c9d8e6' : '#f4f8fd'); }
      if (job === 'rake') { line(hx - s * 5, floor - 18, hx + s * 11 + push, floor - 3, '#9a6a3c'); for (let i = 0; i < 4; i++) box(hx + s * (7 + i * 3) + push, floor - 4, 2, 4, '#6d747c'); heap(hx + s * 21 + push, floor, b.load / 10, i => LEAF[i * 7 % 4]); }
      if (job === 'water') { box(flip ? hx - 10 : hx, floor - 19, 11, 9, '#5b8cff'); line(flip ? hx - 9 : hx + 10, floor - 14, flip ? hx - 15 : hx + 16, floor - 19, '#5b8cff'); if (moving) for (let i = 0; i < 3; i++) box(hx + s * (15 + i * 2), floor - 16 + (now * 60 + i * 6) % 15, 2, 3, '#7fd4ff'); }
      if (job === 'collect') { box(flip ? hx - 10 : hx - 1, floor - 13, 12, 8, '#b07a3f'); line(flip ? hx - 9 : hx, floor - 13, flip ? hx + 1 : hx + 10, floor - 13, '#7d5226', 2); for (let i = 0; i < Math.min(4, b.load); i++) box((flip ? hx - 9 : hx) + i * 3, floor - 16, 3, 4, EGG[i][0]); }
      if (job === 'love') art(['.r.r.', 'rrrrr', '.rrr.', '..r..'], flip ? hx - 13 : hx, floor - 22 + Math.sin(now * 6) * 1.5, HUE, PX);
    });
    g.restore();
  }

  // ---------- Seasonal guests ----------
  function rabbit(dt, now) {
    if (w.name !== 'easter' || !top.w) return; const eggs = things.filter(x => x.kind === 'egg').length;
    for (let i = 0; i < top.w; i += 7) box(top.x + i, top.y - 3 - (i * 13 % 5), 2, 4 + (i * 13 % 5), i % 3 ? '#4f9e45' : '#6cc05e');
    if (!bunny) { if (eggs >= 7 || bot) return; bunny = { u: R() < .5 ? .02 : .95, to: .1 + R() * .8, hop: 0, rest: .3 }; }
    const b = bunny, x = top.x + b.u * top.w, dir = Math.sign(b.to - b.u) || 1;
    if (b.rest > 0) { b.rest -= dt; if (b.rest <= 0 && b.hide) { b.hide = false; things.push({ kind: 'egg', u: b.u, c: EGG[R() * 5 | 0], gift: R() < .35, born: now }); spark(x, top.y - 5, ['#6cc05e', '#4f9e45'], 7, 60, .5); if (eggs >= 6 || R() < .12) b.leave = true; b.to = b.leave ? (b.u < .5 ? -.08 : 1.08) : .05 + R() * .9; } }
    else { b.hop += dt * 3.1; b.u += dir * dt * 74 / top.w; if (Math.abs(b.to - b.u) < .012) { b.hop = 0; if (b.leave) { bunny = null; return; } b.rest = 1.1; b.hide = true; } }
    const air = b.rest > 0 ? 0 : Math.abs(Math.sin(b.hop * Math.PI)) * 15; g.save(); g.beginPath(); g.rect(top.x, 0, top.w, top.y + 1); g.clip(); art(BUNNY[air > 5 ? 1 : 0], x - 13, top.y - 24 - air + (b.hide ? Math.sin(now * 22) : 0), INK, PX, dir < 0); g.restore();
  }
  function guests(dt, now) {
    for (const f of things) {
      const x = top.x + f.u * top.w, y = top.y;
      if (f.kind === 'egg') { const p = Math.min(1, (now - f.born) * 4); if (f.gift) { box(x - 6, y - 12 * p, 12, 12 * p, f.c[0]); box(x - 1, y - 12 * p, 3, 12 * p, f.c[1]); box(x - 4, y - 15 * p, 8, 3, f.c[1]); } else { box(x - 3, y - 13 * p, 6, 13 * p, f.c[0]); box(x - 5, y - 10 * p, 10, 8 * p, f.c[0]); box(x - 5, y - 7 * p, 10, 2, f.c[1]); } for (let i = -7; i < 8; i += 3) box(x + i, y - 5 - (Math.abs(i * 7) % 4), 2, 7, '#5bb04f'); }
      if (f.kind === 'flower') { f.grow = Math.max(.15, f.grow - dt * .012); const h = f.h * f.grow, sway = Math.sin(now * 1.4 + f.u * 20) * 2 * f.grow; box(x + sway * .4, y - h, 2, h, '#4f9e45'); if (f.grow > .4) { box(x - 5, y - h * .45, 5, 2, '#6cc05e'); const s = 2 + f.grow * 2; box(x + sway - s, y - h - s, s * 3, s, f.c); box(x + sway, y - h - s * 2, s, s * 3, f.c); box(x + sway, y - h - s, s, s, '#ffcf3d'); } }
      if (f.kind === 'pumpkin') { const a = .7 + .3 * Math.sin(now * 9 + f.f) * Math.sin(now * 3.7); box(x - 10, y - 14, 22, 14, '#e07a1c'); box(x - 12, y - 11, 26, 8, '#f08a24'); box(x - 1, y - 18, 3, 5, '#3f8f3a'); g.fillStyle = `rgba(255,226,90,${a})`; for (const [i, j, k, l] of [[-7, -11, 4, 3], [4, -11, 4, 3], [-6, -6, 13, 2], [-3, -4, 7, 2]]) g.fillRect(x + i, y + j, k, l); }
      if (f.kind === 'pool') pool(f, x, y, dt, now);
      if (f.kind === 'ball') { f.vy += 420 * dt; f.y += f.vy * dt; f.u += f.v * dt; if (f.y > 0) { f.y = 0; f.vy = -120 - R() * 70; } if (f.u < .36 || f.u > .82) { f.v *= -1; f.u = Math.max(.36, Math.min(.82, f.u)); } g.save(); g.translate(x, y - 9 + f.y); g.rotate(f.u * 40); ['#ff5c5c', '#fff', '#4dabff', '#ffe14d', '#fff', '#7bd66a'].forEach((c, i) => { g.fillStyle = c; g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, 9, i * 1.047, i * 1.047 + 1.05); g.fill(); }); g.restore(); }
    }
    if (w.name === 'summer') { const x = W - 74, y = 74; g.save(); g.globalAlpha = light() ? .8 : .5; g.translate(x, y); g.rotate(now * .12); for (let i = 0; i < 8; i++) { g.rotate(Math.PI / 4); box(-3, -42 - 4 * Math.sin(now * 2 + i), 6, 13, '#ffd84a'); } g.restore(); g.globalAlpha = light() ? .9 : .6; box(x - 18, y - 24, 36, 48, '#ffcf3d'); box(x - 24, y - 18, 48, 36, '#ffcf3d'); g.globalAlpha = 1; }
    if (w.name === 'halloween') { nextBat -= dt; if (nextBat < 0) { nextBat = 2.5 + R() * 4; bits.push({ bat: 1, x: -20, y: 40 + R() * H * .4, vx: 70 + R() * 60, vy: 0, l: 0, m: 30, gr: 0, p: R() * 6 }); } }
    if (w.name === 'newyear') { nextSplash -= dt; if (nextSplash < 0) { nextSplash = 3.5 + R() * 6; for (let i = 0, n = 1 + (R() * 3 | 0); i < n; i++) shells.push({ x: W * (.12 + R() * .76), y: H * .95, to: H * (.1 + R() * .36), v: 330 + R() * 120, wait: i * .35, c: [['#ff5c7a', '#ffd84a'], ['#4dabff', '#fff'], ['#7bff8a', '#ffe14d'], ['#c77bff', '#ff9db8'], ['#ffb03d', '#fff']][R() * 5 | 0], ring: R() < .4 }); } fireworks(dt); }
  }
  function pool(f, x, y, dt, now) {
    const bob = Math.sin(now * 2.1) * 2, c = COLOR[w.ai] || COLOR.acp; g.save(); g.beginPath(); g.rect(0, 0, W, y - 7); g.clip();
    drawBot(x + 26, y - 5 + bob, 1, 0); const eye = y - 35 + 11 + bob - (['opencode', 'codex'].includes(w.ai) ? 4 : 0); box(x + 30, eye, 11, 6, '#111'); box(x + 44, eye, 11, 6, '#111'); box(x + 40, eye + 1, 5, 2, '#111'); box(x + 32, eye + 1, 3, 2, '#7a8794'); box(x + 46, eye + 1, 3, 2, '#7a8794'); g.restore();
    for (let i = 0; i < 92; i += 4) box(x + i, y - 12 + Math.sin(now * 3 + i * .16) * 1.6, 4, 9, i % 8 ? '#4fc3f7' : '#7bd8ff');
    box(x - 4, y - 8, 100, 8, '#ff7aa8'); for (let i = 0; i < 100; i += 20) box(x - 4 + i, y - 8, 10, 8, '#fff');
    const d = x + 72 + Math.sin(now * .9) * 8, q = y - 15 + Math.sin(now * 2.6) * 1.5; box(d, q - 2, 13, 6, '#ffe14d'); box(d + 8, q - 8, 7, 7, '#ffe14d'); box(d + 15, q - 5, 4, 2, '#ff9d3c'); box(d + 11, q - 6, 2, 2, '#111');
    nextSplash -= dt; if (nextSplash < 0) { nextSplash = 1.2 + R() * 2.4; spark(x + 22 + R() * 46, y - 12, ['#7bd8ff', '#4fc3f7', '#fff'], 12, 90, .7, 90); }
  }
  function fireworks(dt) {
    for (let i = shells.length; i--;) { const s = shells[i]; if ((s.wait -= dt) > 0) continue; s.y -= s.v * dt; g.globalAlpha = .7; box(s.x, s.y, 3, 9, s.c[1]); g.globalAlpha = 1; if (s.y <= s.to) { const n = 46; for (let k = 0; k < n; k++) { const a = k / n * 6.283, v = s.ring ? 135 : 40 + R() * 140; bits.push({ x: s.x, y: s.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, l: 0, m: 1.1 + R() * .7, c: s.c[k % 2], s: 3, gr: 55, drag: 1.5, glow: 1 }); } shells.splice(i, 1); } }
  }
  function loose(dt, now) {
    for (let i = bits.length; i--;) {
      const b = bits[i]; b.l += dt; if (b.l > b.m || b.y > H + 20 || b.x > W + 40) { bits.splice(i, 1); continue; }
      if (b.drag) { b.vx *= 1 - b.drag * dt; b.vy *= 1 - b.drag * dt; } b.vy += b.gr * dt; b.x += b.vx * dt; b.y += b.vy * dt; g.globalAlpha = Math.max(0, 1 - b.l / b.m) * (b.glow ? .85 : 1);
      if (b.bat) { g.globalAlpha = .75; const f = Math.sin(now * 13 + b.p) > 0, y = b.y + Math.sin(now * 2 + b.p) * 18; art(f ? ['k.......k', 'kk.k.k.kk', '.kkkkkkk.', '...kkk...'] : ['...k.k...', '.kkkkkkk.', 'kk.kkk.kk', 'k.......k'], b.x, y, { k: light() ? '#3a2b52' : '#8a6bc0' }, 2.4); }
      else if (b.heart) art(['.h.h.', 'hhhhh', '.hhh.', '..h..'], b.x + Math.sin(now * 3 + b.l * 4) * 4, b.y, { h: b.c }, b.s); else box(b.x, b.y, b.s, b.s, b.c);
    } g.globalAlpha = 1;
  }
  function frame(now) {
    raf = requestAnimationFrame(frame); const dt = Math.min(.05, (now - last) / 1000); if (dt < (document.hasFocus() || w.film ? .012 : .045)) return; // calmer while the window is in the background
    last = now; w.time += dt; look -= dt; if (look < 0) { look = .3; measure(); }
    g.clearRect(0, 0, W, H); if (!W || w.name === 'off') return; weather(dt, w.time); guests(dt, w.time); rabbit(dt, w.time); worker(dt, w.time); loose(dt, w.time);
  }
  const smoke = e => { w.cough(e.detail.s); const u = w.name === 'summer' ? .1 : .14; if (top.w) { const r = canvas.getBoundingClientRect(); e.detail.at = [r.left + top.x + u * top.w + (w.name === 'summer' ? 42 : 16), r.top + top.y - 18]; } }; addEventListener('smoke', smoke);
  const ro = new ResizeObserver(measure); ro.observe(canvas); measure(); plant(); raf = requestAnimationFrame(frame); w.stop = () => { removeEventListener('smoke', smoke); cancelAnimationFrame(raf); ro.disconnect(); }; return w;
}

/** Sits behind the chat. `target` finds the element whose upper edge is the ground. */
export function Season({ ai, target }) {
  const ref = useRef(), w = useRef(), want = S.config.season || 'auto', name = want === 'auto' ? seasonOf() : want, off = want === 'off' || calm();
  useEffect(() => { if (off) return; w.current = world(ref.current, () => ref.current?.parentElement?.querySelector(target)); return () => { w.current.stop(); w.current = null; }; }, [off]);
  useEffect(() => { w.current?.set(name, ai || 'acp'); });
  return off ? null : html`<canvas class="season" ref=${ref} aria-hidden="true"></canvas>`;
}
