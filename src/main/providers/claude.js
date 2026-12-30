'use strict';
const path = require('path'), fs = require('fs'), { randomUUID } = require('crypto');
const { lineProcess } = require('../rpc'), { envFor, findCli } = require('../cli'), limits = require('../limits');

const { t } = require('../i18n');
const MODES = { ask: 'manual', edits: 'acceptEdits', plan: 'plan', auto: 'auto', full: 'bypassPermissions' };
const IDLE_MS = 10 * 60000, LATE_MS = Number(process.env.JUMPCODE_LATE) || 5000; // a follow-up turn starts right away
const base = f => path.basename(String(f || ''));

function describe(name, i = {}) {
  const is = (kind, title) => ({ kind, title });
  switch (name) {
    case 'Read': return is('read', t`Reads ${base(i.file_path)}`);
    case 'Write': return is('edit', t`Writes ${base(i.file_path)}`);
    case 'Edit': case 'MultiEdit': return is('edit', t`Edits ${base(i.file_path)}`);
    case 'NotebookEdit': return is('edit', t`Edits ${base(i.notebook_path)}`);
    case 'Bash': case 'PowerShell': return is('run', i.description || i.command || name);
    case 'Glob': case 'Grep': return is('search', t`Searches ${i.pattern || ''}`);
    case 'WebSearch': return is('web', t`Searches the web: ${i.query || ''}`);
    case 'WebFetch': return is('web', t`Reads ${i.url || ''}`);
    case 'Task': case 'Agent': return is('agent', i.description || t('subagent'));
    case 'Workflow': return is('agent', i.description || t('Workflow with several agents'));
    case 'Skill': return is('skill', `Skill ${i.skill || i.command || ''}`);
    case 'AskUserQuestion': return is('ask', t('Asks you'));
    case 'ExitPlanMode': return is('plan', t('Presented a plan'));
  }
  const m = /^mcp__(.+?)__(.+)$/.exec(name);
  return m ? is('mcp', `${m[1].replace(/^plugin_/, '')}: ${m[2].replace(/_/g, ' ')}`) : is('other', name);
}
const resultText = c => typeof c === 'string' ? c : Array.isArray(c) ? c.map(x => x.type === 'text' ? x.text : x.type === 'image' ? '[image]' : '').join('\n') : '';
function diffOf(name, i, r) {
  const file = i.file_path || i.notebook_path;
  if (!file || !['Write', 'Edit', 'MultiEdit', 'NotebookEdit'].includes(name)) return undefined;
  if (r?.structuredPatch?.length) return [{ path: file, patch: r.structuredPatch.map(h => `@@ -${h.oldStart},${h.oldLines} +${h.newStart},${h.newLines} @@\n${h.lines.join('\n')}`).join('\n') }];
  if (name === 'Write') return [{ path: file, old: '', new: i.content || '' }];
  if (i.edits) return i.edits.map(e => ({ path: file, old: e.old_string, new: e.new_string }));
  return [{ path: file, old: i.old_string || '', new: i.new_string ?? i.new_source ?? '' }];
}

class Claude {
  constructor(account, hooks) { this.account = account; this.hooks = hooks; this.procs = new Map(); this.tasks = new Map(); }

  spawn(args, cwd, onMessage, onExit) {
    const cli = findCli('claude');
    if (!cli) throw Object.assign(new Error(t('Claude Code is not installed.')), { code: 'NOCLI' });
    const proc = lineProcess(cli, ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', ...args], { cwd, env: envFor(this.account) }, m => {
      if (m.type === 'control_response') {
        const q = proc.pending.get(m.response.request_id);
        if (q) { proc.pending.delete(m.response.request_id); clearTimeout(q.t); m.response.subtype === 'success' ? q.resolve(m.response.response) : q.reject(new Error(m.response.error || 'Error')); }
      } else onMessage(m, proc);
    }, (why, err) => { for (const q of proc.pending.values()) { clearTimeout(q.t); q.reject(new Error(why)); } onExit(why, err); });
    proc.pending = new Map();
    proc.control = (request, timeout = 30000) => new Promise((resolve, reject) => {
      const id = randomUUID();
      proc.pending.set(id, { resolve, reject, t: setTimeout(() => { proc.pending.delete(id); reject(new Error('No response')); }, timeout) });
      proc.send({ type: 'control_request', request_id: id, request });
    });
    return proc;
  }

  /** Reads limits and models. This sends nothing to a model and uses no quota. */
  async probe() {
    const proc = this.spawn(['--safe-mode', '--no-session-persistence'], require('../store').HOME, () => {}, () => {});
    try {
      const init = await proc.control({ subtype: 'initialize' });
      const usage = await proc.control({ subtype: 'get_usage', skip_behaviors: true });
      return {
        loggedIn: !!init.account?.email || !!init.account?.subscriptionType, email: init.account?.email,
        plan: usage.subscription_type, usage: limits.fromClaude(usage),
        models: init.models.map(m => ({ id: m.value, name: m.value === 'default' ? 'Default' : m.displayName, desc: m.description, efforts: m.supportedEffortLevels || [], more: !!m.overflow })),
      };
    } finally { proc.kill(); }
  }

  run({ session, thread, cwd, input, attachments, model, effort, ultra, mode, look, system, plugins, addDir, pc }, cb) {
    const st = { cb, tools: new Map(), live: new Map(), tasks: this.tasks.get(session.id) || new Map(), done: null };
    this.tasks.set(session.id, st.tasks);
    const args = ['--include-partial-messages', '--permission-prompt-tool', 'stdio', '--allow-dangerously-skip-permissions', '--append-system-prompt', system];
    if (model && model !== 'default') args.push('--model', model);
    if (effort) args.push('--effort', effort);
    // Only for this process: the settings of the user stay as they are.
    if (ultra) args.push('--settings', JSON.stringify({ enableWorkflows: true, ultracode: true }));
    if (look) args.push('--disallowedTools', 'Edit,Write,NotebookEdit,EnterPlanMode,ExitPlanMode');
    if (addDir) args.push('--add-dir', addDir);
    // A plain chat gets web search only: no files, commands, plugins, hooks or MCP servers.
    if (session.kind === 'chat') args.push('--safe-mode', '--strict-mcp-config', '--tools', 'WebSearch,WebFetch', '--allowedTools', 'WebSearch,WebFetch');
    for (const d of plugins) args.push('--plugin-dir', d);
    if (pc) args.push('--mcp-config', JSON.stringify({ mcpServers: { pc } }));
    const key = JSON.stringify([args, cwd]);

    let entry = this.procs.get(session.id);
    if (entry && (entry.key !== key || !entry.proc.alive || entry.thread !== thread.id)) { this.close(session.id); entry = null; }
    return new Promise((resolve, reject) => {
      st.done = r => { if (!st.done) return; st.done = null; if (entry) { entry.idle = setTimeout(() => this.close(session.id), IDLE_MS); entry.idle.unref?.(); } resolve({ threadId: entry?.thread, ...r }); };
      try {
        if (!entry) {
          const id = thread.id || randomUUID();
          entry = { key, thread: id, st };
          entry.proc = this.spawn([...args, '--permission-mode', MODES[mode], ...(thread.id ? ['--resume', id, '--allow-account-switch'] : ['--session-id', id])], cwd,
            m => this.message(entry, m), (why, err) => {
              if (this.procs.get(session.id) === entry) this.procs.delete(session.id);
              clearTimeout(entry.idle);
              entry.st.done?.({ error: (err || why).trim().slice(-800), lostThread: /No conversation found|not found/i.test(err || '') });
            });
          this.procs.set(session.id, entry);
          entry.mode = mode;
          entry.proc.control({ subtype: 'initialize' }, 90000).then(r => cb.commands?.((r.commands || []).map(c => ({ name: c.name, desc: c.description, hint: c.argumentHint }))), () => {});
        } else {
          clearTimeout(entry.idle); entry.st = st;
          if (entry.mode !== mode) { entry.mode = mode; entry.proc.control({ subtype: 'set_permission_mode', mode: MODES[mode] }).catch(() => {}); }
        }
      } catch (e) { return reject(e); }
      cb.thread(entry.thread);
      const content = [{ type: 'text', text: input }];
      for (const a of attachments || []) {
        if (/^image\/(png|jpeg|gif|webp)$/.test(a.mime)) try { content.unshift({ type: 'image', source: { type: 'base64', media_type: a.mime, data: fs.readFileSync(a.path).toString('base64') } }); } catch {}
      }
      entry.proc.send({ type: 'user', session_id: '', parent_tool_use_id: null, message: { role: 'user', content } });
    });
  }

  message(entry, m) {
    const st = entry.st, cb = st.cb;
    if (m.type === 'stream_event') {
      if (m.parent_tool_use_id) return;
      const e = m.event;
      if (e.type === 'content_block_start') {
        const kind = e.content_block.type === 'text' ? 'text' : e.content_block.type === 'thinking' ? 'thinking' : null;
        st.live.set(e.index, kind && { id: randomUUID(), kind });
        if (e.content_block.type === 'tool_use') cb.status?.(describe(e.content_block.name).title);
      } else if (e.type === 'content_block_delta') {
        const l = st.live.get(e.index), text = e.delta.text ?? e.delta.thinking;
        if (l && text) cb.delta(l.id, l.kind, text);
      } else if (e.type === 'content_block_stop') st.live.delete(e.index);
      return;
    }
    if (m.type === 'assistant') return this.assistant(st, m);
    if (m.type === 'user' && Array.isArray(m.message?.content)) {
      for (const c of m.message.content) if (c.type === 'tool_result') this.toolResult(st, c, m.tool_use_result);
      return;
    }
    if (m.type === 'control_request' && m.request.subtype === 'can_use_tool') return void this.permission(entry, m);
    if (m.type === 'control_request') return entry.proc.send({ type: 'control_response', response: { subtype: 'error', request_id: m.request_id, error: 'not supported' } });
    if (m.type === 'rate_limit_event') {
      const r = m.rate_limit_info;
      cb.windows?.(r.unifiedWindows);
      if (r.status === 'rejected' && !r.isUsingOverage) this.hitLimit(entry, r.resetsAt, r.rateLimitType);
      return;
    }
    if (m.type === 'system') {
      // Newer versions wait for the limit for hours. Here the next account takes over instead.
      if (m.subtype === 'api_retry' && m.usage_limit) return this.hitLimit(entry, m.usage_limit.resets_at, m.usage_limit.rate_limit_type);
      if (m.subtype === 'api_retry') cb.status?.(t`Retrying the connection (${m.attempt}/${m.max_retries})`);
      if (m.subtype === 'compact_boundary') cb.upsert({ id: randomUUID(), type: 'notice', text: t('The conversation was compacted to make room.') });
      if (m.subtype === 'init') { clearTimeout(st.wait); st.news = false; if (m.model) cb.model?.(m.model); }
      // Workflows and agents can keep working after the answer. Their result arrives as another turn of the same request.
      if (m.subtype === 'background_tasks_changed') { st.background = (m.tasks || []).filter(x => /workflow|agent/.test(x.task_type)).length; if (st.held && !st.background) { clearTimeout(st.wait); st.wait = setTimeout(() => st.done?.(st.held), LATE_MS); } }
      if (m.subtype === 'task_notification') st.news = true; // Claude Code reports it in a new turn, even if it finished while the answer was still being written
      if (m.subtype === 'task_progress' && m.description) cb.status?.(m.description);
      return;
    }
    if (m.type === 'result') {
      if (!st.done) return;
      if (st.limit) return st.done({ limit: st.limit });
      if (st.auth) return st.done({ auth: true, error: st.auth });
      entry.proc.control({ subtype: 'get_context_usage', mode: 'summary' }).then(c => cb.context?.({ used: c.totalTokens, max: c.maxTokens }), () => {});
      const err = m.is_error && !st.interrupted ? (m.errors?.join('\n') || m.result || 'Unknown error') : null;
      const end = { ok: !err && !st.interrupted, error: err, interrupted: st.interrupted, ms: m.duration_ms, tokens: (st.held?.tokens || 0) + (m.usage?.input_tokens || 0) + (m.usage?.output_tokens || 0) };
      if (end.ok && (st.background || st.news)) { st.held = end; if (!st.background) st.wait = setTimeout(() => st.done?.(end), LATE_MS); return cb.status?.(t('Agents are working in the background')); }
      clearTimeout(st.wait); st.done(end);
    }
  }

  hitLimit(entry, resetsAt, type) {
    const st = entry.st;
    st.limit = { until: resetsAt ? resetsAt * 1000 : null, scope: /opus|sonnet/.exec(type || '')?.[0] || null, type };
    this.drop(entry); // hand over right away instead of waiting
    st.done?.({ limit: st.limit });
  }
  drop(entry) { for (const [sid, e] of this.procs) if (e === entry) this.procs.delete(sid); clearTimeout(entry.idle); entry.proc.kill(); }

  assistant(st, m) {
    const cb = st.cb;
    if (m.error === 'rate_limit') { st.limit ||= { until: null, scope: null }; return; }
    if (['authentication_failed', 'oauth_org_not_allowed', 'account_on_hold', 'billing_error'].includes(m.error)) { st.auth = resultText(m.message.content) || m.error; return; }
    if (m.context_usage) cb.context?.({ used: m.context_usage.total_tokens, max: m.context_usage.max_tokens });
    for (const [i, c] of (m.message.content || []).entries()) {
      const live = [...st.live.values()].find(l => l && l.kind === c.type);
      if (c.type === 'text' && c.text.trim() && !m.parent_tool_use_id) cb.upsert({ id: live?.id || (m.uuid ? `${m.uuid}:${i}` : randomUUID()), type: 'text', text: c.text, model: m.message.model });
      else if (c.type === 'thinking' && c.thinking?.trim() && !m.parent_tool_use_id) cb.upsert({ id: live?.id || (m.uuid ? `${m.uuid}:${i}` : randomUUID()), type: 'thinking', text: c.thinking });
      else if (c.type === 'tool_use') {
        if (this.todo(st, c)) continue;
        const ev = { id: c.id, type: 'tool', name: c.name, ...describe(c.name, c.input), input: c.input, status: 'running', diff: diffOf(c.name, c.input), ...(m.parent_tool_use_id ? { parent: m.parent_tool_use_id } : {}) };
        st.tools.set(c.id, ev); cb.upsert(ev);
      }
    }
  }
  todo(st, c) {
    const i = c.input || {}, emit = items => st.cb.upsert({ id: 'todo', type: 'todo', items });
    if (c.name === 'TodoWrite' && Array.isArray(i.todos)) { emit(i.todos.map(x => ({ text: x.content, status: x.status }))); return true; }
    if (c.name === 'TaskCreate') { st.tools.set(c.id, { task: i.subject || i.description || '' }); return true; }
    if (c.name === 'TaskUpdate') {
      const task = st.tasks.get(String(i.taskId));
      if (task) { if (i.status === 'deleted') st.tasks.delete(String(i.taskId)); else { if (i.status) task.status = i.status; if (i.subject) task.text = i.subject; } emit([...st.tasks.values()]); }
      return true;
    }
    return ['TaskList', 'TaskGet', 'ToolSearch'].includes(c.name);
  }
  toolResult(st, c, detail) {
    const ev = st.tools.get(c.tool_use_id), text = resultText(c.content);
    if (!ev) return;
    st.tools.delete(c.tool_use_id);
    if (ev.task !== undefined) {
      const id = /#(\w+)/.exec(text)?.[1] || String(st.tasks.size + 1);
      st.tasks.set(id, { text: ev.task, status: 'pending' });
      return st.cb.upsert({ id: 'todo', type: 'todo', items: [...st.tasks.values()] });
    }
    st.cb.upsert({ ...ev, status: c.is_error ? 'error' : 'done', output: text.slice(0, 20000), diff: diffOf(ev.name, ev.input, detail) });
  }

  async permission(entry, m) {
    const r = m.request, st = entry.st;
    const reply = response => entry.proc.send({ type: 'control_response', response: { subtype: 'success', request_id: m.request_id, response: { ...response, toolUseID: r.tool_use_id } } });
    const deny = message => reply({ behavior: 'deny', message: message || 'The user denied this.' });
    if (r.tool_name === 'AskUserQuestion') {
      const a = await st.cb.ask({ kind: 'question', questions: (r.input.questions || []).map(q => ({ id: q.question, header: q.header, question: q.question, multi: !!q.multiSelect, options: (q.options || []).map(o => ({ label: o.label, desc: o.description })) })) });
      return a?.answers ? reply({ behavior: 'allow', updatedInput: { ...r.input, answers: Object.fromEntries(Object.entries(a.answers).map(([k, v]) => [k, v.join(', ')])) } }) : deny('The user skipped the question.');
    }
    if (r.tool_name === 'ExitPlanMode') {
      const a = await st.cb.ask({ kind: 'plan', plan: r.input.plan || '' });
      if (!a?.allow) return deny(a?.text ? 'Please change the plan: ' + a.text : 'Please keep planning.');
      st.cb.mode?.(a.mode || 'edits'); entry.mode = a.mode || 'edits';
      reply({ behavior: 'allow', updatedInput: r.input });
      return entry.proc.control({ subtype: 'set_permission_mode', mode: MODES[entry.mode] }).catch(() => {});
    }
    const d = describe(r.tool_name, r.input);
    const a = await st.cb.ask({ kind: 'permission', tool: d.kind, title: d.title, reason: r.decision_reason, detail: r.input.command || r.input.file_path || r.input.url || JSON.stringify(r.input, null, 2).slice(0, 3000), diff: diffOf(r.tool_name, r.input), always: !r.suppress_always_allow_rule && !!r.permission_suggestions?.length });
    if (!a?.allow) return deny(a?.text);
    reply({ behavior: 'allow', updatedInput: r.input, ...(a.always ? { updatedPermissions: r.permission_suggestions } : {}) });
  }

  setMode(sid, mode) { const e = this.procs.get(sid); if (e && e.mode !== mode) { e.mode = mode; e.proc.control({ subtype: 'set_permission_mode', mode: MODES[mode] }).catch(() => {}); } }
  interrupt(sid) {
    const e = this.procs.get(sid); if (!e?.st.done) return;
    e.st.interrupted = true;
    if (e.st.held) { clearTimeout(e.st.wait); this.drop(e); return e.st.done({ interrupted: true }); } // nothing answers between two turns
    e.proc.control({ subtype: 'interrupt' }).catch(() => {});
    setTimeout(() => { if (e.st.interrupted && e.st.done) { this.drop(e); e.st.done?.({ interrupted: true }); } }, 6000);
  }
  close(sid) { const e = this.procs.get(sid); if (e) this.drop(e); }
  dispose() { for (const sid of [...this.procs.keys()]) this.close(sid); }
}
module.exports = { Claude };
