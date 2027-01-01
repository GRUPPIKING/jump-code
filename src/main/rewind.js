'use strict';
// Rewind: puts files back to how they were before a message. Each folder has a hidden Git store under ~/.jumpcode/rewind, so the
// project's own Git is never touched and folders without Git work too. Only differences are stored.
// The rule for everything that writes here: a place is only changed if it holds exactly what the newest snapshot says. Anything else stays.
const fs = require('fs'), path = require('path'), { execFile } = require('child_process'), { createHash } = require('crypto');
const store = require('./store'), { exe } = require('./git'), { t } = require('./i18n');

const MAX_FILES = 20000, MAX_BYTES = 400e6, KEEP_DAYS = 30, NONE = /^0+$/, LINK = '160000';
const DEVICE = /(^|\/)(con|prn|aux|nul|com\d|lpt\d)(\.[^/]*)?$/i;
const SKIP = ['node_modules/', '.venv/', 'venv/', '__pycache__/', '.next/', '.gradle/', 'target/'];
const at = (id, ...x) => store.p('rewind', id, ...x), low = p => p.toLowerCase();
const big = () => Object.assign(new Error(t('This folder is too large for it.')), { code: 'BIG' });
/** All chats in one folder share a store, so the first and slowest snapshot happens only once. */
const idOf = dir => createHash('sha256').update(low(path.resolve(dir))).digest('hex').slice(0, 20);

const old = () => new Error(t('The earlier state of these files is no longer there.'));
function git(id, dir, args, { input, index = 'index', timeout = 120000 } = {}) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^GIT_/i.test(k)));
  Object.assign(env, { GIT_DIR: at(id), GIT_WORK_TREE: dir, GIT_INDEX_FILE: at(id, index), GIT_CONFIG_GLOBAL: 'NUL', GIT_CONFIG_NOSYSTEM: '1', GIT_TERMINAL_PROMPT: '0', LC_ALL: 'C' });
  return new Promise((resolve, reject) => {
    const c = execFile(exe(), args, { cwd: dir, env, windowsHide: true, maxBuffer: 64e6, timeout }, (e, out, err) => e ? reject(/bad object|not a tree object/.test(err) ? old() : new Error((err || e.message).trim().slice(0, 400))) : resolve(out));
    c.stdin.on('error', () => {}); c.stdin.end(input || '');
  });
}
async function ready(id, from) {
  if (fs.existsSync(at(id, 'info', 'attributes'))) return;
  fs.mkdirSync(at(id), { recursive: true });
  const env = { ...process.env, GIT_DIR: at(id), GIT_TEMPLATE_DIR: '', GIT_CONFIG_GLOBAL: 'NUL', GIT_CONFIG_NOSYSTEM: '1' }; delete env.GIT_WORK_TREE;
  await new Promise((ok, no) => execFile(exe(), ['init', '-q'], { cwd: at(id), env, windowsHide: true, timeout: 20000 }, e => e ? no(e) : ok()));
  fs.appendFileSync(at(id, 'config'), '[core]\n\tbare = false\n\tautocrlf = false\n\tlongpaths = true\n\tfilemode = false\n\tsymlinks = false\n\tquotepath = false\n\tfsync = none\n\tbigFileThreshold = 1\n\tcompression = 1\n[pack]\n\tpackSizeLimit = 0\n[gc]\n\tauto = 0\n[advice]\n\taddEmbeddedRepo = false\n');
  if (from) fs.writeFileSync(at(id, 'objects', 'info', 'alternates'), at(from, 'objects').replace(/\\/g, '/') + '\n'); // a copy of a folder does not store its files again
  fs.mkdirSync(at(id, 'info'), { recursive: true });
  fs.writeFileSync(at(id, 'info', 'exclude'), SKIP.join('\n') + '\n');
  fs.writeFileSync(at(id, 'info', 'attributes'), '* -text -filter -ident -working-tree-encoding\n'); // every byte stays as it is
}

// One job at a time per store
const queues = new Map();
function alone(id, job) { const p = (queues.get(id) || Promise.resolve()).then(job, job); queues.set(id, p.catch(() => {})); return p; }

/** Paths that Git could not read at some point, for example because they were locked. Their state is unknown, so they are never changed. */
const blind = id => { try { return new Set(JSON.parse(fs.readFileSync(at(id, 'blind.json'), 'utf8'))); } catch { return new Set(); } };
const open = async (id, dir, index) => [...new Set((await git(id, dir, ['ls-files', '-o', '-m', '--exclude-standard', '-z'], { index })).split('\0').filter(Boolean))];
/** The path as it is really written on the disk. */
function spelled(dir, p) { try { return path.relative(fs.realpathSync.native(dir), fs.realpathSync.native(path.join(dir, p))).replace(/\\/g, '/'); } catch { return null; } }
/** free: without the size limits, right after files were put back. */
async function take(id, dir, index = 'index', free = false) {
  await ready(id);
  for (const f of fs.readdirSync(at(id))) if (/^index.*\.lock$/.test(f)) fs.rmSync(at(id, f), { force: true }); // left over from a crash, nobody else uses this store
  const fresh = await open(id, dir, index), nested = fresh.filter(f => f.endsWith('/') || DEVICE.test(f)); // folders with a Git of their own are left out, and names like "nul" that Windows reserves
  let bytes = 0; if (!free && fresh.length > MAX_FILES) throw big();
  if (!free) for (const f of fresh) { try { bytes += fs.statSync(path.join(dir, f)).size; } catch {} if (bytes > MAX_BYTES) throw big(); }
  if (fresh.length) try { await git(id, dir, ['add', '-A', '--ignore-errors', '--', '.', ...nested.map(f => ':(exclude,literal)' + f.replace(/\/$/, ''))], { index }); }
  catch (e) {
    const left = (await open(id, dir, index)).filter(f => !f.endsWith('/') && !DEVICE.test(f)); if (!left.length || left.length > 200) throw e;
    fs.writeFileSync(at(id, 'blind.json'), JSON.stringify([...new Set([...blind(id), ...left.map(low)])]));
  }
  const all = (await git(id, dir, ['ls-files', '-s', '-z'], { index })).split('\0').filter(Boolean).map(x => [x.startsWith(LINK), x.slice(x.indexOf('\t') + 1)]), same = new Map();
  for (const [, p] of all) same.set(low(p), [...(same.get(low(p)) || []), p]);
  // For Git only A and a are the same name, for Windows also Ü and ü. Such a file would be listed twice after it was renamed.
  const links = all.filter(([l]) => l).map(([, p]) => p), twice = [...same.values()].filter(l => l.length > 1).flatMap(l => { const real = spelled(dir, l[0]); return l.includes(real) ? l.filter(p => p !== real) : []; }); links.push(...twice);
  if (links.length) await git(id, dir, ['update-index', '--force-remove', '-z', '--stdin'], { index, input: links.join('\0') + '\0' });
  return (await git(id, dir, ['write-tree'], { index })).trim();
}
/** → Map path → { from, to }, null where the file does not exist. link: it was a symbolic link */
async function diff(id, dir, a, b) {
  const out = new Map(); if (a === b) return out;
  const x = (await git(id, dir, ['diff-tree', '-r', '-z', '--no-renames', a, b])).split('\0');
  for (let i = 0; i + 1 < x.length; i += 2) { const [m1, m2, s1, s2] = x[i].slice(1).split(' '); if (m1 !== LINK && m2 !== LINK) out.set(x[i + 1], { from: NONE.test(s1) ? null : s1, to: NONE.test(s2) ? null : s2, link: m2 === '120000' }); }
  return out;
}
const look = f => { try { return fs.lstatSync(f); } catch { return null; } };
/** Is every folder on the way to this file a real folder without a Git of its own? */
function reachable(dir, p) {
  const parts = p.split('/').slice(0, -1); let d = dir;
  for (const x of parts) { d = path.join(d, x); const s = look(d); if (!s) return true; if (!s.isDirectory() || look(path.join(d, '.git'))) return false; }
  return true;
}
const hollow = d => fs.readdirSync(d, { withFileTypes: true }).every(e => e.isDirectory() && hollow(path.join(d, e.name)));
/** Removes a folder that holds no files at all. */
function prune(d) { for (const e of fs.readdirSync(d)) prune(path.join(d, e)); fs.rmdirSync(d); }
/** Does this file hold exactly this content, and did nobody write to it while it was read? */
async function holds(f, blob) {
  try {
    const s = fs.lstatSync(f), h = createHash('sha1').update(`blob ${s.size}\0`); if (!s.isFile()) return false; for await (const c of fs.createReadStream(f)) h.update(c);
    const e = fs.lstatSync(f); return e.size === s.size && e.mtimeMs === s.mtimeMs && h.digest('hex') === blob;
  } catch { return false; }
}

/** Brings the chosen paths from the state `now`, which was just taken, to the state `tree`. failed = what was left alone. */
async function move(id, dir, now, tree, paths) {
  const d = await diff(id, dir, now, tree), dark = blind(id), want = paths.filter(p => d.has(p)), moved = [], failed = [], done = (p, ok) => (ok ? moved : failed).push(p);
  const back = want.filter(p => d.get(p).to), tmp = at(id, 'out'); store.wipe(tmp); // nothing is deleted before the old files lie ready
  if (back.length) {
    fs.mkdirSync(tmp, { recursive: true }); await git(id, dir, ['read-tree', tree], { index: 'index-out' });
    await git(id, dir, ['checkout-index', '-f', '-q', '-z', `--prefix=${tmp.replace(/\\/g, '/')}/`, '--stdin'], { index: 'index-out', input: back.join('\0') + '\0', timeout: 900000 }).catch(() => {}); // what is missing or cut off is found below
  }
  // First delete, then write: a file whose name only changed between upper and lower case is the same file for Windows.
  for (const p of want.filter(p => !d.get(p).to)) { const f = path.join(dir, p); let ok = false; try { if (!dark.has(low(p)) && await holds(f, d.get(p).from) && reachable(dir, p)) { fs.unlinkSync(f); ok = true; } } catch {} done(p, ok); }
  for (const p of back) {
    const f = path.join(dir, p); let ok = false;
    try {
      const { from, to, link } = d.get(p), good = !link && !dark.has(low(p)) && await holds(path.join(tmp, p), to) && (!from || await holds(f, from)) && reachable(dir, p);
      let s = look(f); if (good && !from && s?.isDirectory() && hollow(f)) { prune(f); s = null; }
      // Something at a place that should be empty is unknown to the snapshot, for example an ignored file. It stays.
      if (good && (from || !s)) { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.copyFileSync(path.join(tmp, p), f, from ? 0 : fs.constants.COPYFILE_EXCL); ok = true; }
    } catch {}
    done(p, ok);
  }
  store.wipe(tmp); return { moved, failed };
}

const snapshot = (id, dir, index) => alone(id, () => take(id, dir, index));
const changed = (id, dir, a, b) => alone(id, async () => (await diff(id, dir, a, b)).size);
/**
 * What going back would change. steps = [{ b, a, t }] in order: state before and after each time an AI worked (a = null: unknown).
 * edited = paths the AI changed with its own tools, in lower case.
 * ai: the AI used its tools on it. unsure: changed while it worked, by a command or by the user. mine: changed by the user, never touched.
 */
const plan = (id, dir, steps, edited) => alone(id, async () => {
  const now = await take(id, dir), want = await diff(id, dir, now, steps[0].b), ai = new Set(), mine = blind(id), unsure = new Set(), born = new Map(), add = async (set, a, b, ts) => { for (const [p, d] of await diff(id, dir, a, b)) { set.add(low(p)); if (ts && !d.from && !born.has(low(p))) born.set(low(p), ts); } };
  for (const [i, x] of steps.entries()) { const next = steps[i + 1]?.b || now; if (!x.a) { await add(unsure, x.b, next, x.t); continue; } await add(ai, x.b, x.a, x.t); await add(mine, x.a, next); }
  const gone = new Set([...want].filter(([, d]) => !d.to).map(([p]) => low(p))), lost = new Set([...want].filter(([, d]) => !d.from).map(([, d]) => d.to));
  const files = [...want].map(([p, d]) => {
    const k = low(p), f = path.join(dir, p), action = !d.to ? 'delete' : !d.from ? 'restore' : 'change'; let state = mine.has(k) ? 'mine' : ai.has(k) && !unsure.has(k) && edited.has(k) ? 'ai' : 'unsure';
    // A file that is older than the message after which it appeared was not made by the AI, for example when it only dropped out of .gitignore. A renamed one is older too, but its content comes back under the old name.
    if (action === 'delete' && state !== 'mine' && !lost.has(d.from)) try { if (fs.statSync(f).birthtimeMs < (born.get(k) ?? steps[0].t)) state = 'mine'; } catch {}
    if (d.link || action === 'restore' && ((look(f)?.isFile() && !gone.has(k)) || !reachable(dir, p))) state = 'mine';
    return { path: p, action, state };
  });
  return { now, files: files.sort((x, y) => x.path.localeCompare(y.path)) };
});
/** The state after files were put back. If it cannot be read, their target state says the same about exactly these files. Undo must always stay possible. */
const state = (id, dir, tree) => take(id, dir, 'index', true).catch(() => tree);
const go = (id, dir, tree, paths) => alone(id, async () => { const before = await take(id, dir), r = await move(id, dir, before, tree, paths); return { ...r, before, after: await state(id, dir, tree) }; });
/** Takes back a rewind, except for files that were changed since. */
const undo = (id, dir, { before, after, paths }) => alone(id, async () => {
  const now = await take(id, dir), since = new Set([...(await diff(id, dir, after, now)).keys()].map(low)), r = await move(id, dir, now, before, paths.filter(p => !since.has(low(p))));
  return { ...r, kept: paths.filter(p => since.has(low(p))), before: now, after: await state(id, dir, before) };
});

// ---------- For battles: copies of a folder and the way back ----------
const copy = (id, from, tree, to) => alone(id, async () => {
  fs.mkdirSync(to, { recursive: true }); const index = 'index-copy'; await git(id, to, ['read-tree', tree], { index }); await git(id, to, ['checkout-index', '-a', '-f', '-q'], { index });
  await ready(idOf(to), id);
});
/** Projects that got a Git of their own inside a copy: it is put aside, otherwise their files would be invisible. */
function strip(dir, aside, deep = 0) {
  const put = d => { fs.mkdirSync(aside, { recursive: true }); fs.renameSync(d, path.join(aside, String(Date.now()) + Math.random().toString(36).slice(2, 7))); };
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) { if (e.name === '.git' && !e.isDirectory() && deep) { put(path.join(dir, e.name)); continue; } if (!e.isDirectory() || SKIP.includes(e.name + '/')) continue; const d = path.join(dir, e.name); if (e.name === '.git') { if (deep) put(d); } else strip(d, aside, deep + 1); }
}
/** Brings what changed in a copy into the folder. Files that changed in the folder meanwhile are left alone. */
const merge = (id, dir, base, side, index) => alone(id, async () => {
  strip(side, side + '-git'); await git(id, side, ['read-tree', base], { index }); // starting from the base, a file that is only ignored now does not look deleted
  const won = await take(id, side, index), changes = [...(await diff(id, dir, base, won)).keys()], before = await take(id, dir), since = new Set([...(await diff(id, dir, base, before)).keys()].map(low)), same = await diff(id, dir, before, won);
  const r = await move(id, dir, before, won, changes.filter(p => !since.has(low(p))));
  return { ...r, kept: changes.filter(p => since.has(low(p)) && same.has(p)), before, after: await state(id, dir, won) };
});

const drop = id => { queues.delete(id); store.wipe(at(id)); };
/** A store lives for a month, then the folder starts a new one. keep: stores that an open battle still needs. */
function tidy(keep = new Set()) {
  let l = []; try { l = fs.readdirSync(store.p('rewind')); } catch {}
  for (const id of l) try { if (!keep.has(id) && Date.now() - fs.statSync(at(id, 'info', 'attributes')).mtimeMs > KEEP_DAYS * 864e5) alone(id, async () => drop(id)); } catch {}
}
module.exports = { idOf, snapshot, changed, plan, go, undo, copy, merge, drop, tidy, has: id => fs.existsSync(at(id, 'info', 'attributes')) };
