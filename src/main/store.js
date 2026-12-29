'use strict';
const fs = require('fs'), path = require('path'), os = require('os');

// Deliberately not in %APPDATA%: it sits next to ~/.claude and ~/.codex and is easy to back up.
const HOME = process.env.JUMPCODE_HOME || path.join(os.homedir(), '.jumpcode');
const p = (...x) => path.join(HOME, ...x);
fs.mkdirSync(p('sessions'), { recursive: true });

function load(name, def) {
  try { return JSON.parse(fs.readFileSync(p(name), 'utf8')); }
  catch (e) {
    // Never overwrite a damaged file, move it aside instead.
    if (e.code !== 'ENOENT') try { fs.renameSync(p(name), p(name + '.broken-' + Date.now())); } catch {}
    return def;
  }
}
function save(name, data) {
  const tmp = p(name + '.tmp');
  fs.writeFileSync(tmp, JSON.stringify(data, null, 1));
  fs.renameSync(tmp, p(name));
}
const timers = new Map();
function saveSoon(name, get) {
  if (timers.has(name)) return;
  timers.set(name, { get, t: setTimeout(() => { timers.delete(name); save(name, get()); }, 400) });
}
function flush() {
  for (const [name, { get, t }] of timers) { clearTimeout(t); save(name, get()); }
  timers.clear();
}

// Transcript: one JSON line per event, later lines with the same id replace earlier ones.
const logFile = sid => p('sessions', sid + '.jsonl');
const appendEvent = (sid, ev) => fs.appendFileSync(logFile(sid), JSON.stringify(ev) + '\n');
function readEvents(sid) {
  let raw; try { raw = fs.readFileSync(logFile(sid), 'utf8'); } catch { return []; }
  const map = new Map();
  for (const line of raw.split('\n')) {
    if (!line) continue;
    try { const e = JSON.parse(line); map.set(e.id, e); } catch {} // torn last line after a crash
  }
  return [...map.values()];
}
function deleteSession(sid) { fs.rmSync(logFile(sid), { force: true }); }

/** Deletes a folder. Git creates read-only files that make fs.rm fail on Windows. Never follows links. */
function wipe(dir) {
  try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 2 }); return true; } catch {}
  const free = d => { for (const f of fs.readdirSync(d, { withFileTypes: true })) { const x = path.join(d, f.name); if (f.isSymbolicLink()) continue; if (f.isDirectory()) free(x); else try { fs.chmodSync(x, 0o666); } catch {} } };
  try { free(dir); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 4, retryDelay: 150 }); return true; } catch { return false; }
}

module.exports = { HOME, p, load, save, saveSoon, flush, appendEvent, readEvents, deleteSession, wipe };
