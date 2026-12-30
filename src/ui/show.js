import { S, call } from './lib.js';
import { calm, sound } from './fx.js';

// The big shows of the effort slider. The app takes a picture of itself, and the graphics card bends it:
// ChatGPT swallows the window in a black hole, Claude sets it on fire, Gemini splits it into twins, OpenCode turns it into code.
// `k` is the chosen level from 0 to 1: low levels stay small and near the slider, the top level takes the whole window.
const COMMON = `#version 300 es
precision highp float; uniform sampler2D page, art; uniform vec2 res, at; uniform vec2 bot; uniform float dpr, t, k, dur, full, seed, light, lid; out vec4 o;
#define PI 3.14159265
// gl_FragCoord counts device pixels, everything else counts CSS pixels from the top
vec2 here(){ return vec2(gl_FragCoord.x / dpr, res.y - gl_FragCoord.y / dpr); }
float h1(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(h1(i), h1(i+vec2(1,0)), f.x), mix(h1(i+vec2(0,1)), h1(i+vec2(1,1)), f.x), f.y); }
float fbm(vec2 p){ float a = .5, s = 0.; for (int i = 0; i < 5; i++) { s += a * noise(p); p = p * 2.03 + 17.1; a *= .5; } return s; }
float ease(float x){ x = clamp(x, 0., 1.); return x*x*(3.-2.*x); } float seg(float a, float b){ return clamp((t-a)/(b-a), 0., 1.); }
vec3 px(vec2 p){ return texture(page, clamp(p / res, 0., 1.)).rgb; } bool off(vec2 p){ return p.x < 0. || p.y < 0. || p.x > res.x || p.y > res.y; }
mat2 rot(float a){ float c = cos(a), s = sin(a); return mat2(c, -s, s, c); }
vec3 stars(vec2 p, vec3 tint){ vec3 c = vec3(0); for (float i = 0.; i < 3.; i++) { float s = 46. + i * 38.; vec2 g = floor(p / s), f = fract(p / s) - .5, r = vec2(h1(g + i * 7.), h1(g + 31. + i)) - .5; float d = length(f - r * .7) * s, b = step(.55, h1(g + 77. + i * 3.)); c += b * exp(-d * d / (1.2 + i * .5)) * (.45 + .55 * sin(t * 3. + h1(g) * 40.)) * mix(vec3(1), tint, h1(g + 5.)); } return c; }
`;
const SHOWS = {
  // Everything within reach falls in, faster the closer it is. Then the hole gets a face.
  codex: { ms: k => k < 1 ? 1100 + 700 * k : 5200, glsl: `
void main(){
  vec2 p = here(); float m = min(res.x, res.y);
  vec2 c = full > .5 ? mix(at, res * vec2(.5, .47), ease(seg(.1, 1.5))) : at; if (full > .5) c = mix(c, at, ease(seg(dur - 1.1, dur - .1)));
  float pull = full > .5 ? pow(seg(.15, 1.75), 2.6) * (1. - ease(seg(dur - 1.55, dur - .25))) : sin(PI * seg(0., dur)) * 1.;
  float reach = full > .5 ? length(res) * 1.25 : m * (.05 + .30 * k), hole = full > .5 ? m * .125 * ease(seg(.0, 1.5)) * (1. - ease(seg(dur - .95, dur - .15))) : m * (.012 + .05 * k) * pull;
  vec2 d = p - c; float r = length(d), S1 = reach * pull * (full > .5 ? 1. : exp(-r * r / (reach * reach * 1.6)));
  float src = sqrt(r * r + S1 * S1 * (full > .5 ? 1. : .9)), tw = (full > .5 ? 5.2 : 3.4) * pull * hole * 2.4 / (r + hole * .9 + 1.);
  // light bends around the hole
  src -= hole * hole * .55 / (r + 1.) * step(hole, r);
  vec2 q = c + rot(tw * (1. + .25 * sin(t * 2.))) * (d / max(r, .001)) * src;
  vec3 deep = mix(vec3(.012, .016, .022), vec3(.02, .05, .06), fbm(p / m * 3. + t * .05)) + stars(c + rot(-tw * .4 - t * .05) * d * (1. + hole / (r + 1.)), vec3(.5, 1., .85));
  vec3 col = off(q) ? deep : px(q); float streak = smoothstep(.0, 1., S1 / (r + S1 + 1.));
  if (!off(q)) { vec2 u = d / max(r, .001); for (float i = 1.; i < 5.; i++) col = max(col * 1., px(clamp(q + u * i * streak * m * .012, vec2(0), res)) * (1. - i * .18)); col = mix(col, col * vec3(.55, 1.1, .95), streak * .55); col *= 1. - .35 * streak; }
  // glowing disk, tilted, brighter where it comes towards us
  if (hole > .5) {
    vec2 e = rot(-.32) * d; float a = atan(e.y * 3.1, e.x), rr = length(vec2(e.x, e.y * 3.1)) / hole, sw = fbm(vec2(rr * 5. - t * .6, a * 2. + t * 4.2 + rr * 2.)) * .8 + .45;
    float band = smoothstep(1.25, 1.6, rr) * smoothstep(3.6, 1.7, rr), halo = exp(-abs(r / hole - 1.12) * 9.), dop = .65 + .55 * sin(a + .4);
    vec3 hot = mix(vec3(.05, .75, .52), vec3(.85, 1., .95), clamp(sw * dop * band * 1.4, 0., 1.)); float front = step(0., e.y);
    float body = smoothstep(hole * 1.02, hole * .97, r); vec3 ring = hot * band * sw * dop * 1.7;
    col += ring * (1. - front) * (1. - body) + vec3(.55, 1., .85) * halo * 1.25 * (1. - body) + vec3(.1, .8, .6) * exp(-r / hole * .9) * .5;
    // the face out of the skin: 8 by 8 pixels
    float f = full > .5 ? ease(seg(1.75, 2.2)) * (1. - ease(seg(dur - 1.75, dur - 1.35))) : 0.; col = mix(col, vec3(.004), body);
    float bob = sin(t * 2.6) * hole * .05, size = hole * 2.55 * (.55 + .45 * f) * (1. + .12 * exp(-6. * max(0., t - 2.2)) * sin(max(0., t - 2.2) * 26.)); vec2 g = (rot(.05 * sin(t * 1.7)) * (d - vec2(0, bob))) / size + .5;
    if (f > 0. && g.x > 0. && g.y > 0. && g.x < 1. && g.y < 1.) { vec2 cell = floor(g * 8.); vec3 s = texelFetch(art, ivec2(cell), 0).rgb; float ly = fract(g.y * 8.); if (cell.y == 3. && (cell.x == 1. || cell.x == 6.) && abs(ly - .5) > .5 * (1. - lid) + .03) s = vec3(.067); s *= .92 + .12 * noise(g * 40.); col = mix(col, s + step(1.4, s.r + s.g + s.b) * vec3(.05, .16, .12), f); }
    else if (f > 0.) { vec2 b = abs(g - .5) - .5; float edge = length(max(b, 0.)); col += vec3(.2, 1., .75) * exp(-edge * 26.) * f * .55; }
    bool on = g.x > 0. && g.y > 0. && g.x < 1. && g.y < 1.; col += ring * front * (on ? 1. - f : 1.) * 1.05;
  }
  // the world comes back with a shock wave
  if (full > .5) { float w = (t - (dur - 1.35)) * res.x * .95, s = exp(-abs(r - w) / 26.) * step(0., w) * (1. - seg(dur - .5, dur)); col += vec3(.35, 1., .8) * s * .5; }
  float a = full > .5 ? seg(0., .12) * (1. - seg(dur - .16, dur)) : seg(0., .1) * (1. - seg(dur - .15, dur)); o = vec4(col * a, a);
}` },
  // The page itself stays visible, so the bot below can cough. Bright parts of the interface are the fuel.
  claude: { live: true, ms: k => k < 1 ? 1500 + 1500 * k : 6200, glsl: `
void main(){
  vec2 p = here(); float cell = full > .5 ? 4. : 3., m = min(res.x, res.y); vec2 b = (floor(p / cell) + .5) * cell;
  float life = full > .5 ? ease(seg(0., .9)) * (1. - ease(seg(dur - 2.3, dur - .9))) : ease(seg(0., .25)) * (1. - ease(seg(dur * .45, dur * .95)));
  float spread = full > .5 ? smoothstep(0., 160., seg(0., 1.1) * length(res) * 1.25 - distance(b, at)) : exp(-pow(distance(b, at + vec2(0, -m * .02)) / (m * (.05 + .22 * k)), 2.));
  // tongues that rise from below
  float up = (res.y - b.y) / res.y, x = b.x / res.y; vec2 wob = vec2(fbm(vec2(x * 5., up * 5. + t * 1.6)) - .5, 0.) * .16;
  float n = fbm(vec2((x + wob.x) * 7., up * 4.6 + t * 2.7)) , n2 = fbm(vec2((x + wob.x) * 17., up * 9. + t * 4.6)), top = (full > .5 ? .30 + .34 * fbm(vec2(x * 3.2, t * .75 + seed)) : .0) * life;
  float fire = full > .5 ? smoothstep(0., .55, (top - up) / max(top, .01) * 1.15 + (n - .5) * 1.5 + (n2 - .5) * .6) * step(up, top * 1.75) : 0.;
  // the interface burns: flames start at text, icons and edges
  float fuel = 0.; vec2 st = vec2(1. / res.x, 1. / res.y);
  for (float i = 0.; i < 16.; i++) { float dy = (i + h1(b + i)) * (full > .5 ? 3.1 : 2.4); vec2 q = b + vec2((n2 - .5) * dy * 1.3, dy); fuel += abs(dot(px(q) - px(q + vec2(1.5, 2.5)), vec3(.34))) * pow(1. - i / 16., 1.6); }
  fuel = smoothstep(.22, 1.25, fuel * (1.2 + .9 * k) * smoothstep(.25, .8, n * .6 + n2 * .6)); fire = max(fire, fuel * .8); if (full < .5) fire = max(fire, smoothstep(.42, .95, spread * (.35 + n * 1.1)));
  fire *= life * spread * (1. - .94 * full * exp(-dot(p - bot, p - bot) / 3200.)); float heat = clamp(fire * (.22 + n2 * .72 + .22 * (1. - up)), 0., 1.);
  vec3 c = heat < .25 ? mix(vec3(.24, .05, .02), vec3(.78, .16, .04), heat * 4.) : heat < .55 ? mix(vec3(.78, .16, .04), vec3(.98, .50, .10), (heat - .25) / .3) : heat < .8 ? mix(vec3(.98, .50, .10), vec3(1., .83, .30), (heat - .55) / .25) : mix(vec3(1., .83, .30), vec3(1., .98, .82), (heat - .8) / .2);
  float a = smoothstep(.05, .42, heat) * .95; vec4 col = vec4(c * a, a);
  // charred for a moment, with a glowing rim
  float ch = full > .5 ? life * spread * smoothstep(.35, .62, fbm(b / m * 5. + seed) + top * .55 - up * .22) * (1. - .8 * light) * (1. - exp(-dot(p - bot, p - bot) / 3200.)) : 0.; float rim = smoothstep(.0, .5, ch) * smoothstep(1., .5, ch); vec4 dark = vec4(vec3(.02, .012, .01) + vec3(1., .34, .06) * rim * (.35 + .5 * n2), 1.) * ch * .62; col = col + dark * (1. - col.a);
  // sparks
  for (float i = 0.; i < 3.; i++) { float s = 58. + i * 34.; vec2 g = vec2(b.x + sin(b.y * .013 + t * 2. + i) * 16., b.y + t * (150. + i * 90.)); vec2 id = floor(g / s), f = fract(g / s) - .5; float z = h1(id + i * 9. + seed), on = step(.80 - .12 * k, z) * life * spread * (full > .5 ? smoothstep(1.15, .15, up) : 1.); float dd = max(abs(f.x + (h1(id + 3.) - .5) * .6), abs(f.y + (h1(id + 8.) - .5) * .6)) * s; float sp = step(dd, 2.6) * on * (.5 + .5 * sin(t * 22. + z * 60.)); col += vec4(1., .72, .25, 1.) * sp * (1. - col.a * .5); }
  // a little smoke above it, soft and thin
  float sl = full > .5 ? ease(seg(.5, 1.8)) * (1. - ease(seg(dur - 1.3, dur))) : life * .6; vec2 sp = vec2(b.x / m * 2.1, b.y / m * 2.1 + t * .42); float sm = fbm(sp + fbm(sp * 1.7 - t * .12) * 1.1); sm = smoothstep(.50, .86, sm) * sl * spread * (full > .5 ? smoothstep(.10, .62, up) * .42 : .3 * k); col += vec4(mix(vec3(.30, .28, .27), vec3(.62), light) * sm, sm) * (1. - col.a);
  o = clamp(col, 0., 1.);
}` },
  // Gemini means twins: the window splits into two copies that dance around each other and fuse in a flash of stars.
  gemini: { ms: k => k < 1 ? 1100 + 700 * k : 5000, glsl: `
vec3 sky(vec2 p){ float m = min(res.x, res.y); float n = fbm(p / m * 2.4 + vec2(t * .06, seed)), n2 = fbm(p / m * 4.7 - t * .05); return mix(vec3(.018, .022, .06), vec3(.10, .13, .34), n * n * 1.5) + vec3(.30, .16, .52) * pow(n2, 3.) * .85 + stars(p + vec2(t * 9., 0), vec3(.7, .8, 1.)); }
void main(){
  vec2 p = here(); float m = min(res.x, res.y);
  if (full < .5) { // small: a ripple of two colors around the slider
    float e = sin(PI * seg(0., dur)), r = distance(p, at), reach = m * (.10 + .34 * k), w = exp(-r * r / (reach * reach)) * e; float sh = w * (4. + 22. * k); vec2 u = rot(t * 5.) * vec2(sh, 0.);
    vec3 A = px(p + u), B = px(p - u); vec3 col = max(A * vec3(.45, .72, 1.35), B * vec3(1.15, .55, 1.25)); col = mix(px(p), col, clamp(w * 2.2, 0., 1.)); vec2 z = p - at; float st = exp(-abs(z.x) / (3. + 12. * k)) * exp(-abs(z.y) / (30. + 200. * k)) + exp(-abs(z.y) / (3. + 5. * k)) * exp(-abs(z.x) / (40. + 260. * k)); col += vec3(.55, .68, 1.) * st * e * e * .8 + stars(p, vec3(.7, .8, 1.)) * w * 1.5; float a = min(1., e * 6.); o = vec4(col * a, a); return; }
  float open = ease(seg(.1, 1.2)) * (1. - ease(seg(dur - 1.35, dur - .6))), turn = 2. * PI * ease(seg(.35, dur - .75)) * 1.; vec2 c = res * .5; vec3 col = sky(p); float glow = 0.;
  for (int n = 0; n < 2; n++) { // the copy in the back is drawn first
    float front = cos(turn) >= 0. ? 1. : -1., s = n == 0 ? -front : front, ph = turn + (s > 0. ? 0. : PI), z = cos(ph) * open; vec2 off2 = vec2(sin(ph) * res.x * .25 + s * open * res.x * .0, -sin(ph * 2.) * res.y * .05) * open; float sc = mix(1., .46 + .10 * z, open), lean = (s * .10 + sin(t * 1.6 + s) * .03) * open;
    vec2 q = rot(lean) * (p - c - off2) / sc; q.x *= 1. + .16 * open * sin(ph) * q.y / res.y * s; vec2 u = q + c; if (s < 0. && open > .02) u.x = mix(u.x, res.x - u.x, smoothstep(.45, .55, open)); vec2 bx = abs(q) - res * .5; float ed = max(bx.x, bx.y), rim = exp(-max(ed, 0.) * sc / 15.) * open; vec3 tint = s > 0. ? vec3(.42, .66, 1.) : vec3(.78, .46, 1.);
    if (ed < 0.) { vec3 a = px(u); a = mix(a, a * tint * 1.55 + tint * .05, open * .62); a *= mix(1., .62 + .38 * (z * .5 + .5), open); a += tint * exp(ed * sc / 5.) * open * .9; col = a; } else col += tint * rim * .75; }
  // thread of stars between the twins
  if (open > .3) { vec2 A = c + vec2(sin(turn) * res.x * .25, 0.) * open, B = c - vec2(sin(turn) * res.x * .25, 0.) * open; for (float i = 0.; i < 26.; i++) { float f = i / 25.; vec2 q = mix(A, B, f) + vec2(cos(f * 9. + t * 3.), sin(f * 14. - t * 4.)) * m * .11; col += mix(vec3(.45, .7, 1.), vec3(.85, .5, 1.), f) * exp(-dot(p - q, p - q) / 14.) * open * .9; } }
  // fusion
  float f = t - (dur - .78), fl = exp(-pow(f * 5.2, 2.)); vec2 z = p - c; float ray = exp(-abs(z.x) / (6. + 60. * fl)) * exp(-abs(z.y) / (res.y * .55)) + exp(-abs(z.y) / (5. + 40. * fl)) * exp(-abs(z.x) / (res.x * .6)); col += (vec3(.7, .8, 1.) * ray * 1.5 + vec3(.85, .88, 1.) * exp(-length(z) / (m * .5)) * .9) * fl; if (f > 0.) col += vec3(.6, .65, 1.) * exp(-abs(length(z) - f * res.x * 1.5) / 20.) * (1. - seg(dur - .3, dur)) * .7;
  float a = seg(0., .12) * (1. - seg(dur - .18, dur)); o = vec4(col * a, a);
}` },
  // The interface dissolves into characters, rains down, shows the bot of OpenCode and is compiled again line by line.
  opencode: { ms: k => k < 1 ? 1100 + 700 * k : 5000, glsl: `
float glyph(vec2 f, float v, vec2 id){ float n = clamp(floor(v * 15.99), 0., 15.); if (f.x < 0. || f.x > 1.) return 0.; return texture(art, vec2((n + clamp(f.x, .02, .98)) / 16., clamp(f.y, .02, .98))).r; }
void main(){
  vec2 p = here(); float m = min(res.x, res.y); vec2 s = full > .5 ? vec2(9., 15.) : vec2(7., 12.), id = floor(p / s), f = fract(p / s), mid = (id + .5) * s; vec3 real = px(p); float rnd = h1(id + seed);
  float on = full > .5 ? smoothstep(0., 1., (seg(0., 1.) * length(res) * 1.2 - distance(mid, at)) / 190. - rnd * .5) : step(rnd * .55 + .12, exp(-pow(distance(mid, at) / (m * (.07 + .30 * k)), 2.)) * sin(PI * seg(0., dur)));
  float line = full > .5 ? (t - (dur - 1.55)) / 1.3 * (res.y + 60.) : -99., back = step(mid.y, line); // compiled from the top
  float L = dot(px(mid), vec3(.3, .59, .11)); L = light > .5 ? 1. - L : L; L = smoothstep(.07, .75, L); float col1 = h1(vec2(id.x, 3. + seed)), speed = 7. + col1 * 17., head = fract((id.y - t * speed) / 34. + col1 * 9.), rain = pow(1. - head, 7.) * -1. + pow(head, 9.);
  rain = max(0., rain) * (full > .5 ? ease(seg(.9, 1.7)) : .0); float drop = full > .5 ? ease(seg(1.1, 2.)) * (1. - ease(seg(dur - 1.8, dur - 1.5))) : 0.; float v = clamp(L * (1. - drop) + rain * .95, 0., 1.);
  // face out of the terminal: 11 by 8 cells
  float face = 0., eye = 0.; if (full > .5) { float fs = ease(seg(1.9, 2.4)) * (1. - ease(seg(dur - 1.9, dur - 1.6))); vec2 g = (mid - res * vec2(.5, .47)) / (m * .056) + vec2(5.5, 4.); if (g.x > 0. && g.y > 0. && g.x < 11. && g.y < 8.) { vec2 c = floor(g); bool frame = c.y < 7. && (c.x == 0. || c.x == 10. || c.y == 0. || c.y == 6.), eyes = (c.x == 2. || c.x == 8.) && (c.y == 2. || c.y == 3.) && !(lid > .5 && c.y == 2.), mouth = c.y == 5. && c.x > 3. && c.x < 7.; if (c.y < 7.) face = .16; if (frame) face = .82; if (eyes || mouth) { face = 1.; eye = 1.; } face *= fs * step(rnd, fs * 1.2); if (fs > .3 && c.y < 7.) v = face; } }
  v = max(v, face); float swap = floor(t * (5. + 9. * rnd)); float gl = glyph(f, clamp(v * .82 + h1(id + swap) * .18 * step(.06, v), 0., 1.), id) * smoothstep(.02, .16, v);
  vec3 ink = mix(vec3(.42, .27, .78), vec3(.80, .68, 1.), v); ink = mix(ink, vec3(1.), max(eye, smoothstep(.72, 1., rain))); vec3 bg = mix(vec3(.045, .032, .075), vec3(.075, .05, .13), noise(p / 90. + t * .4)); bg += vec3(.35, .22, .7) * v * .13; vec3 code = bg + ink * gl * 1.25; code *= .93 + .07 * sin(p.y * 2.1);
  float jit = step(.965, h1(vec2(floor(p.y / 7.), floor(t * 14.) + seed))) * on * (1. - back); code = mix(code, code.gbr + .05, jit); vec3 c = mix(real, code, clamp(on, 0., 1.) * (1. - back)); float beam = full > .5 ? exp(-abs(p.y - line) / 5.) + .35 * exp(-max(0., p.y - line) / 60.) * step(line, p.y) : 0.; c += vec3(.72, .56, 1.) * beam * step(-40., line) * step(line, res.y + 60.);
  float a = seg(0., .08) * (1. - seg(dur - .12, dur)); o = vec4(c * a, a);
}` },
};

const load = src => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = src; });
/** The face of the skin (8 by 8 pixels with the crown on top), or one row of 16 characters from thin to dense. */
async function artwork(kind) {
  const c = document.createElement('canvas'), g = c.getContext('2d');
  if (kind === 'opencode') { c.width = 16 * 18; c.height = 30; g.fillStyle = '#000'; g.fillRect(0, 0, c.width, 30); g.fillStyle = '#fff'; g.font = '600 25px "Cascadia Mono", Consolas, monospace'; g.textAlign = 'center'; g.textBaseline = 'middle'; [...' .:-;/+=<{x7#%8@'].forEach((x, i) => g.fillText(x, i * 18 + 9, 16)); return c; }
  c.width = c.height = 8; const i = await load('skin.png'); g.imageSmoothingEnabled = false; g.drawImage(i, 8, 8, 8, 8, 0, 0, 8, 8); g.drawImage(i, 40, 8, 8, 8, 0, 0, 8, 8); return c;
}

let current = null;
export const playing = () => !!current;
/** Skips the running show. */
export const stop = () => current?.end();

/** Plays the show of an AI. `x`, `y`: where it starts. Resolves when it is over; does nothing without WebGL or with animations off. */
export async function show(kind, k, x, y) {
  const def = SHOWS[kind]; if (!def || calm() || document.hidden) return; const busy = !!current; current?.end(); const me = current = { end: () => { me.dead = true; } };
  if (busy) await new Promise(r => requestAnimationFrame(() => setTimeout(r, 60))); // the picture must not show the previous show
  let shot; try { shot = await load(await call('snapshot')); } catch { if (current === me) current = null; return; } if (me.dead) return;
  const art = await artwork(kind).catch(() => null); if (me.dead || !art) return;
  const cv = document.createElement('canvas'), full = k >= 1, d = Math.min(1.5, devicePixelRatio || 1), W = innerWidth, H = innerHeight; cv.className = 'show'; cv.width = W * d; cv.height = H * d;
  const gl = cv.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false }); if (!gl) { current = null; return; }
  const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; }, pr = gl.createProgram();
  gl.attachShader(pr, sh(gl.VERTEX_SHADER, '#version 300 es\nvoid main(){ vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); gl_Position = vec4(p * 2. - 1., 0, 1); }')); const fs = sh(gl.FRAGMENT_SHADER, COMMON + def.glsl); gl.attachShader(pr, fs); gl.linkProgram(pr);
  if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) { console.error('show ' + kind, gl.getShaderInfoLog(fs) || gl.getProgramInfoLog(pr)); current = null; return; } gl.useProgram(pr);
  const tex = (n, src, near) => { gl.activeTexture(gl.TEXTURE0 + n); gl.bindTexture(gl.TEXTURE_2D, gl.createTexture()); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src); for (const [a, b] of [[gl.TEXTURE_MIN_FILTER, near ? gl.NEAREST : gl.LINEAR], [gl.TEXTURE_MAG_FILTER, near ? gl.NEAREST : gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, a, b); };
  tex(0, shot); tex(1, art, kind === 'codex'); const u = n => gl.getUniformLocation(pr, n), dur = def.ms(k) / 1000, T = u('t'), LID = u('lid');
  gl.uniform1i(u('page'), 0); gl.uniform1i(u('art'), 1); gl.uniform2f(u('res'), W, H); gl.uniform1f(u('dpr'), d); gl.uniform2f(u('at'), x, y); gl.uniform1f(u('k'), k); gl.uniform1f(u('full'), full ? 1 : 0); gl.uniform1f(u('dur'), dur); gl.uniform1f(u('seed'), Math.random() * 50); gl.uniform1f(u('light'), document.documentElement.dataset.theme === 'light' ? 1 : 0);
  gl.viewport(0, 0, cv.width, cv.height);
  document.getElementById('fx').append(cv); const app = document.getElementById('app'); if (!def.live && full) setTimeout(() => { if (!me.dead) app.style.opacity = 0; }, 130); if (full) sound('huge'); const smoke = { s: def.ms(k) / 1000 - 1, at: [-999, -999] }; if (full && kind === 'claude') dispatchEvent(new CustomEvent('smoke', { detail: smoke })); gl.uniform2f(u('bot'), ...smoke.at); // the bot stands in a gap of the fire
  const blink = at => { const q = me.t - at; return q < 0 || q > .24 ? 0 : Math.sin(q / .24 * Math.PI); }, t0 = performance.now();
  await new Promise(done => {
    let raf; const over = () => { cancelAnimationFrame(raf); app.style.opacity = ''; cv.remove(); gl.getExtension('WEBGL_lose_context')?.loseContext(); removeEventListener('keydown', skip, true); if (current === me) current = null; done(); };
    const skip = e => { if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); over(); } }; if (full && !def.live) { cv.classList.add('catch'); cv.onpointerdown = over; } me.end = () => { me.dead = true; over(); }; addEventListener('keydown', skip, true);
    const step = now => { raf = requestAnimationFrame(step); me.t = me.at ?? (now - t0) / 1000; if (me.t >= dur) return over(); gl.uniform1f(T, me.t); gl.uniform1f(LID, Math.min(1, blink(2.55) + blink(2.95))); gl.drawArrays(gl.TRIANGLES, 0, 3); if (!def.live && full && me.t > dur - .3) app.style.opacity = ''; }; raf = requestAnimationFrame(step);
  });
}
// Lets tests look at a fixed moment of a show.
export const freeze = t => { if (current) current.at = t; };
