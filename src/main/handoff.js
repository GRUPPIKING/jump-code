'use strict';
// Protocol of a session: the request, every step, and where work stopped. It is built from the events as they
// happen and needs no model, because the old account is usually already empty when the switch comes.
const cut = (s, n) => { s = String(s || '').trim(); return s.length > n ? s.slice(0, n).trimEnd() + ' …' : s; };
const line = (s, n) => cut(String(s || '').replace(/\s+/g, ' '), n);
const time = ts => ts ? new Date(ts).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : '--:--';
const RESULT = { done: 'ok', error: 'failed', running: 'running', stopped: 'interrupted' };
const REASON = { limit: 'usage limit reached', auth: 'sign-in expired', manual: 'switched by the user', user: 'stopped by the user', error: 'error', done: 'finished', crash: 'the app was closed', now: 'the user sent a new message' };
const STEP = { plan: 'plans', build: 'builds', check: 'checks' };

function facts(events) {
  const files = new Map();
  let todo = null, lastText = null, stoppedTool = null, lastUser = null;
  for (const e of events) {
    if (e.type === 'user') { lastUser = e; stoppedTool = null; }
    else if (e.type === 'todo') todo = e.items;
    else if (e.type === 'text') lastText = e;
    else if (e.type === 'tool') {
      if (e.status === 'done') for (const d of e.diff || []) files.set(d.path, (files.get(d.path) || 0) + 1);
      stoppedTool = e.status === 'stopped' || e.status === 'running' ? e : stoppedTool;
    }
  }
  return { files, todo: todo || [], lastText, stoppedTool, lastUser };
}

function head(session, events) {
  const f = facts(events), s = session.stop, out = [`# Protocol: ${session.title || 'Session'}`, `Folder: ${session.cwd || '–'}`];
  const open = f.todo.filter(x => x.status !== 'completed');
  if (s && s.reason !== 'done') {
    out.push('', '## Work stopped here', `- ${time(s.ts)}, ${s.name || 'AI'}: ${REASON[s.reason] || s.reason}`);
    if (f.lastUser) out.push(`- Request in progress: "${line(f.lastUser.text, 400)}"`);
    if (f.stoppedTool) out.push(`- Interrupted in the middle of: ${line(f.stoppedTool.title || f.stoppedTool.name, 220)}`);
    if (f.lastText?.partial) out.push(`- Unfinished answer: "${line(f.lastText.text.slice(-500), 500)}"`);
    const next = open.find(x => x.status === 'in_progress') || open[0];
    out.push(`- Next step: ${next ? line(next.text, 220) : f.stoppedTool ? 'check the interrupted step and finish it' : 'finish the request'}`);
  }
  if (open.length) out.push('', '## Still open', ...open.map(x => `- ${x.status === 'in_progress' ? '(started) ' : ''}${line(x.text, 220)}`));
  if (f.files.size) out.push('', '## Changed files', ...[...f.files].slice(-40).map(([p, n]) => `- ${p}${n > 1 ? ` (${n}×)` : ''}`));
  return out.join('\n');
}

function steps(events, names = {}, long = 1500) {
  const rows = [];
  let n = 0;
  for (const e of events) {
    const who = names[e.acc] || 'AI';
    if (e.type === 'user') rows.push(`\n### Request ${++n} (${time(e.ts)}): ${cut(e.text, long)}`);
    else if (e.type === 'text') rows.push(`- ${time(e.ts)} ${who}: ${cut(e.text, long).replace(/\n+/g, '\n  ')}${e.partial ? ' [cut off]' : ''}`);
    else if (e.type === 'tool' && !e.parent) rows.push(`- ${time(e.ts)} ${who} → ${line(e.title || e.name, 200)}: ${RESULT[e.status] || e.status}${e.status === 'error' ? ` (${line(e.output, 240)})` : ''}`);
    else if (e.type === 'switch') rows.push(`- ${time(e.ts)} Switched: ${e.fromName} → ${e.toName} (${REASON[e.reason] || e.reason})`);
    else if (e.type === 'duo') rows.push(`- ${time(e.ts)} Duo mode: ${e.name} ${STEP[e.at]}${e.verdict ? e.verdict === 'ok' ? ' (result: all good)' : ' (result: has to be repaired)' : ''}`);
    else if (e.type === 'rewind') rows.push(`- ${time(e.ts)} ${e.what === 'battle' ? 'The user chose this result. Its changes were copied into the folder' : 'The user put files back to an earlier state'}${e.undone ? ' (taken back later)' : ''}: ${line(e.paths.join(', '), 600)}`);
    else if (e.type === 'stop') rows.push(`- ${time(e.ts)} ${who} stopped: ${REASON[e.reason] || e.reason}`);
  }
  return rows;
}

/** max only limits the history. The newest steps always stay in, and so does the first request. */
function protocol(session, events, names, max = Infinity, long = max === Infinity ? 20000 : 1500) {
  const rows = steps(events, names, long);
  let len = 0, i = rows.length;
  while (i > 0 && len + rows[i - 1].length < max) len += rows[--i].length;
  const kept = rows.slice(i);
  if (i > 0) kept.unshift(rows[0], `- … ${i - 1} older steps left out (they are in the protocol file) …`);
  return head(session, events) + '\n\n## History\n' + kept.join('\n').trim() + '\n';
}

/** Text for the account that takes over. missed = events this account has not seen yet. */
function compose({ session, events, missed, input, reason, returning, names, file }) {
  const past = missed.filter(e => !(input && e.seq === input.seq) && e.type !== 'stop' && e.type !== 'notice');
  if (!past.some(e => !['switch', 'duo', 'turn', 'rewind'].includes(e.type))) return input ? input.text : 'Please continue where you stopped.';
  const takeover = reason === 'limit' || reason === 'auth';
  const all = events.filter(e => !(input && e.seq === input.seq) || takeover);
  const parts = ['<handover>\n' + (takeover
    ? 'The previous AI had to stop in the middle of its work. You now take over seamlessly. It wrote everything down:'
    : 'So far this conversation ran (partly) with another AI. Now it is your turn. This was written down:')];
  if (session.aiNote?.text) parts.push('## Note left by the previous AI\n' + cut(session.aiNote.text, 4000));
  parts.push(protocol(session, returning ? past : all, names, session.src || session.step ? 40000 : 14000, session.step ? 12000 : undefined)); // a plan must not be cut off
  if (returning) parts.push('You already know the beginning of the conversation. The protocol above only covers what happened since then.');
  if (file) parts.push(`Full protocol, in case you need more detail: ${file}`);
  parts.push('Read this briefly. For code, check the real state of the folder, because the files take precedence over the protocol. Then continue exactly where work stopped. Do not repeat finished work, do not retell the protocol, and answer in the language of the user.\n</handover>');
  if (!input) parts.push('Continue where work stopped.');
  else if (takeover && past.some(e => e.seq > input.seq)) parts.push('This request was in progress and may already be partly done. Finish it:\n\n' + input.text);
  else parts.push(input.text);
  return parts.join('\n\n');
}

const NOTE_PROMPT = 'Your usage limit is almost reached and another AI will take over shortly. Write ONLY a short handover note for it, at most 12 lines, without using any tools: what was requested, what you did, where exactly you stop, what the next concrete step is, and which decisions and pitfalls it has to know.';
const WRITE_ALONG = 'You are working inside the app Jump Code. Your work is written down so that another AI can take over at any time. So before each larger step, say in one short sentence what you are doing and why, and keep your task list up to date for work with several steps. Answer in the language of the user.';

module.exports = { protocol, compose, facts, NOTE_PROMPT, WRITE_ALONG };
