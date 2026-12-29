'use strict';
// The skill library: every skill of every enabled plugin, the user's own ones and the starter set that ships with the app.
const fs = require('fs'), path = require('path');
const plugins = require('./plugins'), { t } = require('./i18n');

function front(file) {
  let s; try { s = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''); } catch { return null; }
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(s), out = { body: m ? s.slice(m[0].length) : s };
  if (m) { const rows = m[1].split(/\r?\n/); for (let i = 0; i < rows.length; i++) { const x = /^(name|description):\s*(.*)$/.exec(rows[i]); if (!x) continue; let v = x[2]; if (/^[>|][+-]?$/.test(v) || !v) { const more = []; while (/^\s+\S/.test(rows[i + 1] || '')) more.push(rows[++i].trim()); v = more.join(' '); } out[x[1]] = v.replace(/^(["'])([\s\S]*)\1$/, '$2').replace(/\\"/g, '"'); } }
  return out;
}
let cache = null, key = '';
/** [{ id: 'plugin:skill', skill, plugin, pluginId, source, description, file, for }] */
function list() {
  const on = plugins.list().filter(p => p.enabled), k = JSON.stringify(on.map(p => [p.id, p.version, p.skills, p.edited]));
  if (k === key) return cache;
  key = k;
  return cache = on.flatMap(p => p.skills.map(s => { const file = path.join(plugins.DIR, p.id, 'skills', s, 'SKILL.md'), f = front(file); return f && { id: `${p.name}:${f.name || s}`, skill: f.name || s, plugin: p.name, pluginId: p.id, source: p.source, description: (f.description || '').slice(0, 600), file, for: p.for || null }; })).filter(Boolean);
}
const read = id => { const s = list().find(x => x.id === id); if (!s) throw new Error('Skill not found'); return { ...s, body: front(s.file).body }; };
/** Own skills live in the plugin "my-skills", so they reach every account like any other plugin. */
function save({ name, description, body }) {
  const id = plugins.slug(name); if (!id || !String(body || '').trim()) throw new Error(t('Please enter a name and instructions.'));
  const dir = path.join(plugins.DIR, 'my-skills'), man = path.join(dir, '.claude-plugin', 'plugin.json');
  fs.mkdirSync(path.join(dir, 'skills', id), { recursive: true });
  if (!fs.existsSync(man)) { fs.mkdirSync(path.dirname(man), { recursive: true }); fs.writeFileSync(man, JSON.stringify({ name: 'my-skills', description: 'Your own skills' })); }
  fs.writeFileSync(path.join(dir, 'skills', id, 'SKILL.md'), `---\nname: ${id}\ndescription: ${JSON.stringify(String(description || name).replace(/\s+/g, ' ').trim())}\n---\n\n${String(body).trim()}\n`);
  plugins.touch('my-skills', 'Own skills'); return `my-skills:${id}`;
}
/** "/plugin:skill rest" → { skill, rest } */
function parse(text) { const m = /^\/([\w.-]+:[\w.-]+)(?:\s+([\s\S]*))?$/.exec(text.trim()); const s = m && list().find(x => x.id === m[1]); return s ? { skill: s, rest: m[2] || '' } : null; }
module.exports = { list, read, save, parse, front };
