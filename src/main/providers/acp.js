'use strict';
// Agent Client Protocol: Gemini CLI, OpenCode and any other agent that speaks it.
const fs = require('fs'), path = require('path'), { randomUUID } = require('crypto');
const { Rpc } = require('../rpc'), { envFor, findCli, PROVIDERS } = require('../cli'), limits = require('../limits'), store = require('../store');

const { t } = require('../i18n');
const ARGS = { gemini: ['--acp', '--skip-trust'], opencode: ['acp'], acp: [] };
const LIMIT = /usage limit|quota|rate.?limit|resource.?exhausted|\b429\b|insufficient (credit|balance|funds)|out of credits|limit (reached|exceeded)/i;
const AUTH = /\bauth(entication|enticated?|orization)?\b|api key|unauthorized|\b401\b|\blog ?in\b/i;
const KIND = { read: 'read', edit: 'edit', delete: 'edit', move: 'edit', search: 'search', execute: 'run', think: 'other', fetch: 'web', switch_mode: 'plan' };
const GEMINI_MODE = { ask: 'default', edits: 'autoEdit', plan: 'plan', auto: 'autoEdit', full: 'yolo' };
const DAILY = { key: 250, google: 1000, pro: 1500, ultra: 2000 };

/** "reset after 5h12m30s" → point in time */
function resetFrom(text, now = Date.now()) {
  const m = /(?:reset|retry|again)[^0-9]{0,24}((?:\d+(?:\.\d+)?\s*[dhms]\w*\s*)+)/i.exec(text || ''); if (!m) return null;
  let sum = 0; for (const [, n, u] of m[1].matchAll(/(\d+(?:\.\d+)?)\s*([dhms])/gi)) sum += n * { d: 864e5, h: 36e5, m: 6e4, s: 1e3 }[u.toLowerCase()];
  return sum ? now + sum : null;
}

const thinking = r => r?.configOptions?.find(o => o.category === 'thought_level'), choices = o => (o.options || []).flatMap(x => x.options || [x]).map(x => x.value);

/** One running agent program. */
class Agent {
  constructor(account, hooks) { this.account = account; this.hooks = hooks; this.sessions = new Map(); this.info = new Map(); }

  connect(skillRoots = this.skills || []) {
    const key = JSON.stringify(skillRoots);
    if (this.ready && (this.key === key || [...this.sessions.values()].some(s => s.done))) return this.ready;
    if (this.ready) this.dispose();
    this.key = key; this.skills = skillRoots;
    const a = this.account, cli = findCli(a.provider, a);
    if (!cli) return Promise.reject(Object.assign(new Error(t`${PROVIDERS[a.provider].name} is not installed.`), { code: 'NOCLI' }));
    const extra = {};
    // OpenCode never asks on its own. Here it always asks, and Jump Code answers according to the selected mode.
    if (a.provider === 'opencode') extra.OPENCODE_CONFIG_CONTENT = JSON.stringify({ autoupdate: false, permission: { '*': 'ask', ...Object.fromEntries(['read', 'glob', 'grep', 'list', 'lsp', 'skill', 'todowrite', 'todoread'].map(k => [k, 'allow'])) }, ...(skillRoots.length ? { skills: { paths: skillRoots } } : {}) });
    const rpc = this.rpc = new Rpc(cli, ARGS[a.provider], { env: envFor(a, extra), cwd: store.HOME }, {
      version: '2.0', onNotify: (m, p) => m === 'session/update' && this.update(p.sessionId, p.update), onRequest: (m, p) => this.serverRequest(m, p),
      onExit: (why, err) => { if (this.rpc !== rpc) return; this.ready = null; this.info.clear(); for (const s of this.sessions.values()) s.done?.(this.failure(why + ' ' + (err || ''))); },
    });
    this.ready = rpc.request('initialize', { protocolVersion: 1, clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false }, clientInfo: { name: 'jump-code', title: 'Jump Code', version: '1.0.0' } }).then(r => { this.caps = r.agentCapabilities || {}; return rpc; });
    this.ready.catch(() => { if (this.rpc === rpc) { this.ready = null; rpc.kill(); } });
    return this.ready;
  }

  failure(text) {
    text = String(text || '').trim();
    if (LIMIT.test(text)) return { limit: { until: resetFrom(text) }, error: text.slice(-600) };
    if (AUTH.test(text)) return { auth: true, error: text.slice(-600) };
    return { error: text.slice(-800) || 'Unknown error' };
  }

  async open(cwd, mcpServers = []) {
    const rpc = await this.connect(), r = await rpc.request('session/new', { cwd, mcpServers }, 120000);
    this.info.set(r.sessionId, r); return r;
  }
  modelsOf(r) {
    const opt = r.configOptions?.find(o => o.category === 'model' || o.id === 'model');
    if (opt) return { current: opt.currentValue, list: opt.options.flatMap(o => o.options || [o]).map(o => ({ id: o.value, name: o.name, desc: o.description || '', efforts: [] })) };
    return { current: r.models?.currentModelId, list: (r.models?.availableModels || []).map(m => ({ id: m.modelId, name: m.name, desc: m.description || '', efforts: [] })) };
  }

  /** Thinking levels exist per model and are only visible after selecting it, so every model is selected once. No request is sent to a model. */
  async levels(r) {
    const m = this.modelsOf(r); if (this.account.provider !== 'opencode' || !r.configOptions) return m;
    const end = Date.now() + 15000, ask = value => this.rpc.request('session/set_config_option', { sessionId: r.sessionId, configId: 'model', value }, 10000);
    for (const x of m.list) { if (Date.now() > end) break; try { const o = thinking(await ask(x.id)); if (o) { x.efforts = choices(o).filter(v => v !== 'default'); x.effort = o.currentValue; } } catch { break; } }
    return m;
  }

  /** Official usage endpoint of OpenCode Go. Gemini does not report what is left, so requests are counted instead. */
  async usage() {
    const a = this.account;
    if (a.provider === 'gemini') {
      const day = new Date().toDateString(), c = a.count?.day === day ? a.count.n : 0, max = DAILY[a.tier || (a.secret ? 'key' : 'google')];
      const reset = new Date(); reset.setHours(24, 0, 0, 0);
      return { plan: a.plan, windows: [{ id: 'day', kind: 'day', label: t`Today · about ${c} of ${max} requests`, used: Math.min(100, Math.round(c / max * 100)), resetsAt: c ? +reset : null, soft: true }] };
    }
    if (a.provider !== 'opencode' || !a.secret) return null;
    const r = await fetch('https://opencode.ai/inference/go/v1/usage', { headers: { Authorization: 'Bearer ' + a.secret() }, signal: AbortSignal.timeout(15000) });
    return r.ok ? limits.fromOpencodeGo(await r.json()) : null; // 403 = key without a Go plan: show no limits
  }
  async login() { const rpc = await this.connect(); return { done: rpc.request('authenticate', { methodId: 'oauth-personal' }, 300000), cancel: () => this.dispose() }; }

  async run({ session, thread, cwd, input, attachments, model, effort, mode, system, skillRoots, pc }, cb) {
    let rpc, id = thread.id, fresh = false;
    const mcp = pc ? [{ name: 'pc', command: pc.command, args: pc.args, env: Object.entries(pc.env).map(([name, value]) => ({ name, value })) }] : [];
    try {
      rpc = await this.connect(skillRoots);
      if (id && !this.info.has(id)) {
        this.sessions.set(id, { quiet: true }); // loading sends the old transcript once more
        try { this.info.set(id, (await rpc.request('session/load', { sessionId: id, cwd, mcpServers: mcp }, 120000)) || {}); }
        catch (e) { this.sessions.delete(id); const f = this.failure(e.message); return f.limit || f.auth ? f : { error: e.message, lostThread: true }; }
      } else if (!id) { id = (await this.open(cwd, mcp)).sessionId; fresh = true; }
    } catch (e) { if (e.code === 'NOCLI') throw e; return this.failure(e.message + ' ' + (e.data ? JSON.stringify(e.data) : '')); }
    cb.thread(id);
    const st = { cb, sid: session.id, id, tools: new Map(), mode, seg: null };
    this.sessions.set(id, st);
    const info = this.info.get(id) || {}, cur = this.modelsOf(info);
    try {
      if (model && model !== info._model && cur.list.some(m => m.id === model)) {
        const set = await rpc.request(...(info.configOptions ? ['session/set_config_option', { sessionId: id, configId: 'model', value: model }] : ['session/set_model', { sessionId: id, modelId: model }]));
        info._model = model; if (set?.configOptions) info.configOptions = set.configOptions;
      }
      const level = thinking(info);
      if (effort && level && level.currentValue !== effort && choices(level).includes(effort)) {
        const set = await rpc.request('session/set_config_option', { sessionId: id, configId: level.id, value: effort }); if (set?.configOptions) info.configOptions = set.configOptions;
      }
      await this.applyMode(id, mode);
    } catch (e) { cb.upsert({ id: randomUUID(), type: 'notice', text: t`Could not set the model or mode: ${e.message}` }); }
    const prompt = [{ type: 'text', text: (fresh ? system + '\n\n' : '') + input }];
    for (const a of attachments || []) if (/^image\//.test(a.mime)) try { prompt.push({ type: 'image', mimeType: a.mime, data: fs.readFileSync(a.path).toString('base64') }); } catch {}
    const t0 = Date.now();
    return new Promise(resolve => {
      st.done = r => { if (st.done) { this.flush(st); st.done = null; resolve({ threadId: id, ms: Date.now() - t0, ...r }); } };
      this.hooks.request?.();
      rpc.request('session/prompt', { sessionId: id, prompt }, 0).then(r => {
        if (r.stopReason === 'cancelled') return st.done?.({ interrupted: true });
        st.done?.({ ok: true, tokens: r.usage?.totalTokens, ...(r.stopReason === 'refusal' ? { ok: false, error: t('The AI refused the request.') } : {}) });
      }, e => st.done?.(this.failure(e.message + ' ' + (e.data ? JSON.stringify(e.data) : ''))));
    });
  }
  async applyMode(id, mode) {
    const info = this.info.get(id), modes = info?.modes?.availableModes || [], opt = info?.configOptions?.find(o => o.category === 'mode' || o.id === 'mode');
    const want = this.account.provider === 'gemini' ? GEMINI_MODE[mode] : mode === 'plan' ? 'plan' : 'build';
    if (modes.some(m => m.id === want)) await this.rpc.request('session/set_mode', { sessionId: id, modeId: want });
    else if (opt?.options.some(o => o.value === want)) await this.rpc.request('session/set_config_option', { sessionId: id, configId: opt.id, value: want });
  }

  // Text chunks have no id here: a section ends as soon as something else arrives.
  flush(st) { if (st.seg?.text.trim()) st.cb.upsert({ id: st.seg.id, type: st.seg.kind, text: st.seg.text }); st.seg = null; }
  update(id, u) {
    if (u.sessionUpdate === 'config_option_update' && this.info.has(id)) this.info.get(id).configOptions = u.configOptions;
    const st = this.sessions.get(id); if (!st || st.quiet) return;
    const cb = st.cb, chunk = { agent_message_chunk: 'text', agent_thought_chunk: 'thinking' }[u.sessionUpdate];
    if (chunk) {
      const text = u.content?.text; if (!text) return;
      if (st.seg?.kind !== chunk) { this.flush(st); st.seg = { id: randomUUID(), kind: chunk, text: '' }; }
      st.seg.text += text; return cb.delta(st.seg.id, chunk, text);
    }
    if (u.sessionUpdate === 'tool_call' || u.sessionUpdate === 'tool_call_update') {
      this.flush(st);
      const o = st.tools.get(u.toolCallId) || { id: u.toolCallId, type: 'tool', status: 'running', title: 'Tool' };
      const status = { pending: 'running', in_progress: 'running', completed: 'done', failed: 'error' }[u.status];
      const diff = (u.content || []).filter(c => c.type === 'diff').map(c => ({ path: c.path, old: c.oldText || '', new: c.newText || '' }));
      const text = (u.content || []).filter(c => c.type === 'content').map(c => c.content?.text || '').join('\n');
      Object.assign(o, { name: u.title || o.name || 'Tool', kind: KIND[u.kind] || o.kind || 'other', title: u.title || o.title, status: status || o.status, input: u.rawInput || o.input }, diff.length && { diff }, text && { output: text.slice(0, 20000) });
      const file = o.diff?.[0]?.path || u.locations?.[0]?.path || o.input?.filePath || o.input?.file_path || o.file;
      if (file) o.file = file;
      if (o.kind === 'run' && (o.input?.description || o.input?.command)) o.title = o.input.description || o.input.command;
      else if (file && (o.kind === 'edit' || o.kind === 'read')) o.title = o.kind === 'edit' ? t`Edits ${path.basename(file)}` : t`Reads ${path.basename(file)}`;
      st.tools.set(o.id, o); return cb.upsert({ ...o });
    }
    if (u.sessionUpdate === 'plan') return cb.upsert({ id: 'todo', type: 'todo', items: u.entries.map(e => ({ text: e.content, status: e.status })) });
    if (u.sessionUpdate === 'available_commands_update') return cb.commands?.(u.availableCommands.map(c => ({ name: c.name, desc: c.description, hint: c.input?.hint })));
    if (u.sessionUpdate === 'usage_update' && u.size) return cb.context?.({ used: u.used, max: u.size });
  }

  async serverRequest(method, p) {
    if (method !== 'session/request_permission') throw Object.assign(new Error('not supported'), { code: -32601 });
    const st = this.sessions.get(p.sessionId), pick = (...kinds) => kinds.map(k => p.options.find(o => o.kind === k)).find(Boolean);
    const answer = o => o ? { outcome: { outcome: 'selected', optionId: o.optionId } } : { outcome: { outcome: 'cancelled' } };
    if (!st?.cb) return answer(pick('reject_once'));
    const known = st.tools.get(p.toolCall.toolCallId) || {}, kind = KIND[p.toolCall.kind] || known.kind || 'other';
    if (st.mode === 'full' || (st.mode === 'edits' && kind === 'edit')) return answer(pick('allow_once', 'allow_always'));
    if (st.mode === 'plan' && kind === 'edit') return answer(pick('reject_once', 'reject_always'));
    const input = p.toolCall.rawInput || known.input || {}, diff = (p.toolCall.content || []).filter(c => c.type === 'diff').map(c => ({ path: c.path, old: c.oldText || '', new: c.newText || '' }));
    const a = await st.cb.ask({ kind: 'permission', tool: kind, title: p.toolCall.title || known.title || t('Action'), detail: input.command || (p.toolCall.locations || []).map(l => l.path).join('\n') || JSON.stringify(input, null, 2).slice(0, 3000), diff, always: !!pick('allow_always') });
    return answer(a?.allow ? (a.always ? pick('allow_always', 'allow_once') : pick('allow_once', 'allow_always')) : a ? pick('reject_once', 'reject_always') : null);
  }

  setMode(sid, mode) { for (const st of this.sessions.values()) if (st.sid === sid) { st.mode = mode; this.applyMode(st.id, mode).catch(() => {}); } }
  interrupt(sid) { for (const st of this.sessions.values()) if (st.sid === sid && st.done) { this.rpc.notify('session/cancel', { sessionId: st.id }); setTimeout(() => st.done?.({ interrupted: true }), 6000); } }
  dispose() { const r = this.rpc; this.rpc = this.ready = null; this.info.clear(); r?.kill(); }
}

/** An account. Every session gets its own program: OpenCode can hang when one process serves several folders, and a crash stays local. */
class Acp {
  constructor(account, hooks) { this.account = account; this.hooks = hooks; this.pool = new Map(); }

  async probe() {
    const a = this.account, agent = this.asking || new Agent(a, this.hooks), usage = await agent.usage().catch(() => null);
    if (!this.models) {
      try { this.models = await agent.levels(await agent.open(store.HOME)); }
      catch (e) { if (e.code === 'NOCLI') throw e; return { loggedIn: false, error: e.message }; }
      finally { agent.dispose(); }
    }
    return { loggedIn: true, email: a.email, plan: usage?.plan || a.plan, usage, models: this.models.list.map(x => ({ ...x, isDefault: x.id === this.models.current })) };
  }
  /** The agent stays connected after signing in, so the first probe can reuse it. */
  login() { this.asking = new Agent(this.account, this.hooks); return this.asking.login(); }

  async run(job, cb) {
    const sid = job.session.id;
    if (this.account.provider === 'gemini') this.linkSkills(job.skillRoots);
    let e = this.pool.get(sid); if (!e) this.pool.set(sid, e = { agent: new Agent(this.account, this.hooks) });
    clearTimeout(e.idle);
    try { return await e.agent.run(job, cb); }
    finally { if (this.pool.get(sid) === e) { e.idle = setTimeout(() => this.close(sid), 10 * 60000); e.idle.unref?.(); } }
  }

  /** Gemini reads skills from its profile folder: links instead of copies. */
  linkSkills(roots) {
    const key = JSON.stringify(roots); if (!this.account.dir || key === this.linked) return; this.linked = key;
    const dir = path.join(this.account.dir, '.gemini', 'skills'); fs.mkdirSync(dir, { recursive: true });
    for (const f of fs.readdirSync(dir, { withFileTypes: true })) if (f.isSymbolicLink()) fs.unlinkSync(path.join(dir, f.name)); // links only, never content
    for (const r of roots) for (const f of fs.readdirSync(r, { withFileTypes: true })) {
      const to = path.join(dir, f.name);
      if (f.isDirectory() && !fs.existsSync(to)) try { fs.symlinkSync(path.join(r, f.name), to, 'junction'); } catch {}
    }
  }
  setMode(sid, mode) { this.pool.get(sid)?.agent.setMode(sid, mode); }
  interrupt(sid) { this.pool.get(sid)?.agent.interrupt(sid); }
  close(sid) { const e = this.pool.get(sid); if (e) { clearTimeout(e.idle); this.pool.delete(sid); e.agent.dispose(); } }
  dispose() { this.asking?.dispose(); for (const sid of [...this.pool.keys()]) this.close(sid); }
}
module.exports = { Acp, resetFrom };
