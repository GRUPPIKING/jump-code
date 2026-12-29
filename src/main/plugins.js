'use strict';
// Shared plugin library for all accounts: take over plugins that are already on the PC, install new ones.
const fs = require('fs'), path = require('path'), os = require('os');
const fsp = fs.promises, { spawn } = require('child_process');
const store = require('./store'), { onPath, claudeAppRoots } = require('./cli'), { t } = require('./i18n');

const DIR = store.p('plugins'), home = os.homedir();
const OFFICIAL = 'https://github.com/anthropics/claude-plugins-official.git';
let state = store.load('plugins.json', { plugins: {}, seen: [] });
const commit = () => store.save('plugins.json', state);
const slug = s => String(s).toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^[-.]+|[-.]+$/g, '').slice(0, 80);
const json = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, '')); } catch { return null; } };
const dirs = d => { try { return fs.readdirSync(d, { withFileTypes: true }).filter(x => x.isDirectory()).map(x => path.join(d, x.name)); } catch { return []; } };
const has = (d, f) => fs.existsSync(path.join(d, f));

function inspect(dir) {
  const man = json(path.join(dir, '.claude-plugin', 'plugin.json')) || json(path.join(dir, '.codex-plugin', 'plugin.json')) || {};
  const md = d => { let n = 0; const walk = (x, deep) => { try { for (const f of fs.readdirSync(x, { withFileTypes: true })) f.isDirectory() ? deep < 4 && walk(path.join(x, f.name), deep + 1) : f.name.endsWith('.md') && n++; } catch {} }; walk(path.join(dir, d), 0); return n; };
  const skills = dirs(path.join(dir, 'skills')).filter(d => has(d, 'SKILL.md')).map(d => path.basename(d));
  const mcp = json(path.join(dir, '.mcp.json')) || {};
  return { name: man.name || path.basename(dir), title: man.interface?.displayName || null, version: man.version || null, description: man.description || man.interface?.shortDescription || '', author: typeof man.author === 'string' ? man.author : man.author?.name || '',
    skills, commands: md('commands'), agents: md('agents'), hooks: has(dir, 'hooks/hooks.json') || !!man.hooks, mcp: Object.keys(mcp.mcpServers || mcp).concat(typeof man.mcpServers === 'object' ? Object.keys(man.mcpServers) : []) };
}
const newer = (a, b) => { const x = String(a || '0').split('.').map(Number), y = String(b || '0').split('.').map(Number); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); return false; };

/** Finds installed plugins of Claude Code, the Claude app (all profiles) and Codex, plus the user's own skills. */
function scan() {
  const found = new Map();
  const add = (dir, source, extra = {}) => {
    const i = inspect(dir); if (!i.skills.length && !i.commands && !i.agents && !i.hooks && !i.mcp.length) return;
    const id = extra.id || slug(i.name), old = found.get(id);
    if (!old || newer(i.version, old.info.version)) found.set(id, { id, dir, source, info: i, for: null, ...extra });
  };
  const inst = json(path.join(home, '.claude', 'plugins', 'installed_plugins.json'));
  for (const list of Object.values(inst?.plugins || {})) for (const x of list) if (x.installPath && fs.existsSync(x.installPath)) add(x.installPath, 'Claude Code');

  for (const r of claudeAppRoots()) for (const a of dirs(path.join(r, 'rpm'))) for (const b of dirs(a)) for (const c of dirs(b)) if (has(c, '.claude-plugin/plugin.json')) add(c, 'Claude app');

  // Codex plugins use Codex-only tools, so they stay with the ChatGPT accounts.
  const cache = path.join(home, '.codex', 'plugins', 'cache');
  for (const market of dirs(cache)) for (const pl of dirs(market)) if (!/plugin-install-/.test(pl)) {
    const v = dirs(pl).filter(d => has(d, '.codex-plugin/plugin.json')).sort((a, b) => newer(path.basename(a), path.basename(b)) ? -1 : 1)[0];
    if (v) add(v, 'Codex', { id: 'codex-' + slug(path.basename(pl)), for: 'codex' });
  }
  const own = path.join(home, '.claude', 'skills'), mine = dirs(own).filter(d => has(d, 'SKILL.md'));
  if (mine.length) found.set('my-skills', { id: 'my-skills', dir: own, source: 'Own skills', for: null, ownSkills: mine, info: { name: 'my-skills', version: null, description: 'Your own skills from ~/.claude/skills', author: '', skills: mine.map(d => path.basename(d)), commands: 0, agents: 0, hooks: false, mcp: [] } });
  return [...found.values()];
}

async function copy(from, id) {
  const to = path.join(DIR, id), tmp = to + '.new';
  store.wipe(tmp);
  await fsp.cp(from, tmp, { recursive: true, dereference: true, filter: s => !/[\\/]\.git([\\/]|$)/.test(s.slice(from.length)) });
  if (!store.wipe(to)) throw new Error(t('The old plugin is in use right now. Please try again later.'));
  // virus scanners hold on to fresh files for a moment
  for (let i = 0; ; i++) try { await fsp.rename(tmp, to); break; } catch (e) { if (i > 9) throw e; await new Promise(r => setTimeout(r, 200)); }
  return to;
}
function record(id, dir, source, extra = {}) {
  const { name, title, version, description, author, skills, commands, agents, hooks, mcp } = inspect(dir), old = state.plugins[id];
  state.plugins[id] = { id, name: title || name, version, description, author, skills, commands, agents, hooks, mcp, source, enabled: old?.enabled ?? true, for: extra.for || null, added: old?.added || Date.now(), ...(extra.origin ? { origin: extra.origin } : {}) };
  if (!state.seen.includes(id)) state.seen.push(id);
}

/** Imports everything not seen before, so removed plugins do not come back by themselves. */
async function importAll({ force = false } = {}) {
  const result = { added: [], failed: [] };
  for (const f of scan()) {
    const cur = state.plugins[f.id];
    if (!force && state.seen.includes(f.id) && !(cur && cur.source === f.source && newer(f.info.version, cur.version))) continue;
    if (cur && cur.origin) continue; // installed by the user, do not overwrite
    try {
      let dir;
      if (f.ownSkills) {
        dir = path.join(DIR, f.id);
        for (const s of f.ownSkills) await copy(s, path.join(f.id, 'skills', path.basename(s)));
        fs.mkdirSync(path.join(dir, '.claude-plugin'), { recursive: true });
        fs.writeFileSync(path.join(dir, '.claude-plugin', 'plugin.json'), JSON.stringify({ name: 'my-skills', description: f.info.description }));
      } else dir = await copy(f.dir, f.id);
      record(f.id, dir, f.source, { for: f.for }); if (!cur) result.added.push(f.info.name);
    } catch (e) { result.failed.push(`${f.info.name}: ${e.message}`); }
  }
  commit(); return result;
}

function git(args, cwd) {
  return new Promise((resolve, reject) => {
    const exe = onPath('git.exe') || 'C:\\Program Files\\Git\\cmd\\git.exe';
    const c = spawn(exe, args, { cwd, windowsHide: true, env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' } }); let err = '';
    c.stderr.on('data', d => { err += d; }); c.stdout.resume();
    const timer = setTimeout(() => c.kill(), 180000);
    c.on('error', () => reject(new Error(t('Git is missing. Please install Git for Windows.'))));
    c.on('close', code => { clearTimeout(timer); code ? reject(new Error(t('Download failed:') + ' ' + err.trim().slice(-300))) : resolve(); });
  });
}
const repoUrl = s => { s = String(s).trim(); if (/^[\w.-]+\/[\w.-]+$/.test(s)) return `https://github.com/${s}.git`; return /^https:\/\/[^\s]+$/.test(s) ? s : null; };
const inside = (root, rel) => { const f = path.resolve(root, rel || '.'); if (f !== path.resolve(root) && !f.startsWith(path.resolve(root) + path.sep)) throw new Error('Invalid path in the plugin catalog'); return f; };
async function clone(url, sha) {
  const to = store.p('tmp', 'p' + Date.now() + Math.random().toString(36).slice(2, 6));
  fs.mkdirSync(path.dirname(to), { recursive: true });
  await git(['clone', '--depth', '1', '--', url, to]);
  if (sha && /^[0-9a-f]{40}$/.test(sha)) await git(['fetch', '--depth', '1', 'origin', sha], to).then(() => git(['checkout', '-q', sha], to));
  return to;
}
const entry = (p, market) => ({ name: p.name, description: p.description || '', author: typeof p.author === 'string' ? p.author : p.author?.name || '', category: p.category || '', homepage: p.homepage || '', source: p.source, market, installed: !!state.plugins[slug(p.name)], supported: typeof p.source === 'string' || ['url', 'github', 'git-subdir'].includes(p.source?.source) });

let catalogCache;
async function catalog() {
  if (catalogCache && Date.now() - catalogCache.time < 3600e3) return catalogCache.list.map(p => ({ ...p, installed: !!state.plugins[slug(p.name)] }));
  const r = await fetch('https://raw.githubusercontent.com/anthropics/claude-plugins-official/main/.claude-plugin/marketplace.json', { signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error(t('The catalog cannot be reached right now.'));
  const list = (await r.json()).plugins.map(p => entry(p, OFFICIAL)).filter(p => p.supported);
  catalogCache = { time: Date.now(), list }; return list;
}

/** Step 1: fetch it and show what is inside. Step 2 (confirm) installs only after the user agreed. */
const staged = new Map();
async function prepare(req) {
  let root, tmp = null, origin;
  if (req.folder) { root = req.folder; origin = req.folder; }
  else if (req.entry) {
    const s = req.entry.source;
    if (typeof s === 'string') { tmp = await clone(req.entry.market); root = inside(tmp, s); }
    else if (s.source === 'github') { tmp = await clone(repoUrl(s.repo) || '', s.sha); root = inside(tmp, s.path); }
    else { const u = repoUrl(s.url); if (!u) throw new Error('Unknown source'); tmp = await clone(u, s.sha); root = inside(tmp, s.path); }
    origin = typeof s === 'string' ? req.entry.market : s.url || s.repo;
  } else {
    const u = repoUrl(req.url); if (!u) throw new Error(t('Please enter “name/repo” from GitHub or an https link.'));
    tmp = await clone(u); root = tmp; origin = u;
  }
  const market = json(path.join(root, '.claude-plugin', 'marketplace.json'));
  if (market?.plugins && !has(root, '.claude-plugin/plugin.json')) {
    if (tmp) store.wipe(tmp);
    return { list: market.plugins.map(p => entry(p, req.folder ? null : origin)).filter(p => p.supported && p.market) };
  }
  const info = inspect(root);
  if (req.entry?.name && !has(root, '.claude-plugin/plugin.json')) info.name = req.entry.name;
  if (!info.skills.length && !info.commands && !info.agents && !info.hooks && !info.mcp.length) { if (tmp) store.wipe(tmp); throw new Error(t('There is no plugin in there (no skills, commands, agents, hooks or MCP servers).')); }
  const token = Math.random().toString(36).slice(2); staged.set(token, { root, tmp, info, origin });
  return { token, info, origin };
}
async function confirm(token) {
  const s = staged.get(token); if (!s) throw new Error(t('Please try again.'));
  staged.delete(token);
  try { const id = slug(s.info.name), dir = await copy(s.root, id); record(id, dir, 'Installed', { origin: s.origin }); commit(); return id; }
  finally { if (s.tmp) store.wipe(s.tmp); }
}
function cancel(token) { const s = staged.get(token); staged.delete(token); if (s?.tmp) store.wipe(s.tmp); }

const list = () => Object.values(state.plugins).sort((a, b) => a.name.localeCompare(b.name));
function toggle(id, on) { if (state.plugins[id]) { state.plugins[id].enabled = !!on; commit(); } }
function remove(id) { const pl = state.plugins[id]; if (!pl) return; store.wipe(path.join(DIR, slug(id))); delete state.plugins[id]; commit(); }

/** What an account gets at start. The default account already knows its own skills and Codex plugins. */
function forAccount(account) {
  const on = list().filter(p => p.enabled && (!p.for || p.for === account.provider) && !(account.dir === null && (p.id === 'my-skills' || p.for)));
  const d = on.map(p => path.join(DIR, p.id)).filter(x => fs.existsSync(x));
  return { dirs: d, skillRoots: d.map(x => path.join(x, 'skills')).filter(x => fs.existsSync(x)) };
}
/** Reads a plugin folder again after its content changed. */
function touch(id, source) { record(id, path.join(DIR, id), state.plugins[id]?.source || source); state.plugins[id].edited = Date.now(); commit(); }

/** The starter skills ship with the app. They come back with a new app version, unless the user removed them. */
async function starter(version) {
  const from = path.join(__dirname, '..', 'skills'), id = 'jump-skills', cur = state.plugins[id];
  if (cur ? cur.version === version : state.seen.includes(id)) return;
  await copy(from, id); record(id, path.join(DIR, id), 'Jump Code'); state.plugins[id].version = version; commit();
}
module.exports = { touch, starter, scan, importAll, list, toggle, remove, catalog, prepare, confirm, cancel, forAccount, inspect, slug, DIR };
