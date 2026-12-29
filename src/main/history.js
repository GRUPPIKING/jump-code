'use strict';
// Finds chats from Claude Code, the Claude app and Codex on this PC. The originals are only ever read.
const fs = require('fs'), path = require('path'), os = require('os');
const store = require('./store');
const { Claude } = require('./providers/claude'), { claudeAppRoots } = require('./cli');

const PROJECTS = path.join(process.env.JUMPCODE_CLAUDE_HOME || path.join(os.homedir(), '.claude'), 'projects');
const dirs = d => { try { return fs.readdirSync(d, { withFileTypes: true }).filter(x => x.isDirectory()).map(x => path.join(d, x.name)); } catch { return []; } };
const files = d => { try { return fs.readdirSync(d, { withFileTypes: true }).filter(x => x.isFile() && x.name.endsWith('.jsonl')).map(x => path.join(d, x.name)); } catch { return []; } };

/** Reads a transcript line by line without holding the whole file. Lines that only carry request logs are skipped unparsed. */
async function lines(file, onLine, start = 0) {
  let rest = null, offset = start;
  const take = b => {
    offset += b.length + 1;
    if (b.length < 2 || (b.subarray(0, 9).toString('latin1') === '{"type":"' && !/^(user|assistant|custom-title|summary)"/.test(b.subarray(9, 24).toString('latin1')))) return;
    let j; try { j = JSON.parse(b.toString('utf8')); } catch { return; }
    onLine(j);
  };
  for await (const chunk of fs.createReadStream(file, { start, highWaterMark: 1 << 20 })) {
    let from = 0, at;
    while ((at = chunk.indexOf(10, from)) >= 0) { const part = chunk.subarray(from, at); take(rest ? Buffer.concat([...rest, part]) : part); rest = null; from = at + 1; }
    if (from < chunk.length) (rest ||= []).push(Buffer.from(chunk.subarray(from)));
  }
  return offset; // an unfinished last line is read again next time
}

/** Titles, folders and the owning account, as noted by the Claude app. Keyed by the Claude Code session id. */
function appNotes() {
  const out = new Map();
  for (const root of claudeAppRoots()) for (const a of dirs(path.join(root, 'claude-code-sessions'))) for (const b of dirs(a)) {
    let list; try { list = fs.readdirSync(b); } catch { continue; }
    for (const f of list) if (/^local_.*\.json$/.test(f)) try {
      const j = JSON.parse(fs.readFileSync(path.join(b, f), 'utf8'));
      if (j.cliSessionId) out.set(j.cliSessionId, { title: j.title, cwd: j.cwd, archived: !!j.isArchived, email: /@/.test(path.basename(root)) ? path.basename(root) : null });
    } catch {}
  }
  return out;
}

/** Chats that Jump Code started itself. */
const own = cwd => /[\\/]\.jumpcode([\\/]|$)/i.test(cwd) || path.resolve(cwd).toLowerCase().startsWith(store.HOME.toLowerCase());
const SKIP = /^\s*<(command-name|command-message|local-command|task-notification|side-sessions-event|bash-(input|stdout|stderr))/;
const clean = s => String(s).replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, '').replace(/\[Image: source: [^\]]*\]/g, '').trim();
function userText(m) {
  const c = m.message?.content, t = typeof c === 'string' ? c : Array.isArray(c) ? c.filter(x => x.type === 'text').map(x => x.text).join('\n') : '';
  return m.isMeta || m.isCompactSummary || SKIP.test(t) ? '' : clean(t);
}

/** First look at a transcript that the Claude app knows nothing about: title and folder. */
async function peek(file) {
  const r = { title: null, cwd: null }; const fd = await fs.promises.open(file), b = Buffer.alloc(400000);
  try { const { bytesRead } = await fd.read(b, 0, b.length, 0); for (const l of b.toString('utf8', 0, bytesRead).split('\n')) { let j; try { j = JSON.parse(l); } catch { continue; } if (j.type === 'custom-title') r.title = j.customTitle; if (j.cwd) r.cwd ||= j.cwd; if (j.type === 'user' && !r.first) r.first = userText(j).split('\n')[0].slice(0, 60); } }
  finally { await fd.close(); }
  return { cwd: r.cwd, title: r.title || r.first };
}

async function claudeChats(known) {
  const notes = appNotes(), out = [];
  for (const d of dirs(PROJECTS)) for (const f of files(d)) {
    const id = path.basename(f, '.jsonl'); if (known.has(id)) continue;
    const st = fs.statSync(f); if (!st.size) continue;
    const n = notes.get(id) || await peek(f);
    if (!n.title || !n.cwd || own(n.cwd)) continue;
    out.push({ id, kind: 'claude', file: f, title: n.title, cwd: n.cwd, archived: n.archived || false, email: n.email || null, created: st.birthtimeMs, updated: st.mtimeMs, stamp: st.size });
  }
  return out;
}

/** Turns a Claude transcript into Jump Code events with the same code that handles live messages. */
async function claudeEvents(file) {
  const events = new Map(); let ts = 0, seq = 0;
  const upsert = e => { const old = events.get(e.id); events.set(e.id, { ...old, ...e, output: e.output?.slice(0, 4000), seq: old?.seq || ++seq, ts: old?.ts || ts }); };
  const st = { cb: { upsert }, tools: new Map(), live: new Map(), tasks: new Map() }, reader = new Claude({ provider: 'claude' }, {});
  await lines(file, m => {
    if (m.isSidechain) return;
    ts = Date.parse(m.timestamp) || ts;
    // messages the user sent while the AI was still working
    if (m.type === 'attachment') { const a = m.attachment, p = a?.type === 'queued_command' && a.prompt, text = typeof p === 'string' ? clean(p) : Array.isArray(p) ? clean(p.filter(x => x.type === 'text').map(x => x.text).join('\n')) : ''; if (text && !SKIP.test(text) && a.origin?.kind !== 'task-notification' && a.commandMode !== 'task-notification') upsert({ id: m.uuid, type: 'user', text }); return; }
    if (m.type === 'assistant' && m.message) reader.assistant(st, { ...m, error: null });
    else if (m.type === 'user') {
      const blocks = Array.isArray(m.message?.content) ? m.message.content : [];
      for (const c of blocks) if (c.type === 'tool_result') reader.toolResult(st, c, m.toolUseResult);
      const text = userText(m); if (text) upsert({ id: m.uuid, type: 'user', text });
    }
  });
  for (const e of events.values()) if (e.type === 'tool' && e.status === 'running') e.status = 'stopped';
  return [...events.values()];
}
module.exports = { own, claudeChats, claudeEvents, appNotes, lines, dirs, files, PROJECTS };
