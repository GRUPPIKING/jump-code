'use strict';
const path = require('path');
const { Rpc } = require('../rpc'), { envFor, findCli } = require('../cli'), limits = require('../limits');

const { t } = require('../i18n');
const APPROVAL = { ask: ['on-request', 'read-only'], edits: ['on-request', 'workspace-write'], plan: ['never', 'read-only'], auto: ['on-request', 'workspace-write', 'auto_review'], full: ['never', 'danger-full-access'] };
const POLICY = { 'read-only': { type: 'readOnly', networkAccess: false }, 'workspace-write': { type: 'workspaceWrite', writableRoots: [], networkAccess: false, excludeTmpdirEnvVar: false, excludeSlashTmp: false }, 'danger-full-access': { type: 'dangerFullAccess' } };
const LIMIT = new Set(['usageLimitExceeded', 'apiKeySpendLimitExceeded', 'projectSpendLimitExceeded', 'organizationSpendLimitExceeded', 'gatewaySpendLimitExceeded', 'sessionBudgetExceeded']);
const STATUS = { inProgress: 'running', completed: 'done', failed: 'error', declined: 'error' };
const CLIENT = { name: 'jump-code', title: 'Jump Code', version: require('../../../package.json').version };
const shorten = c => { const m = /^"?[^"]*(?:powershell|pwsh|cmd|bash)(?:\.exe)?"?\s+(?:-\w+\s+)*(?:-Command|-c|-lc|\/c)\s+(['"]?)([\s\S]*)\1$/i.exec(c || ''); return m ? m[2] : c || ''; };

class Codex {
  constructor(account, hooks) { this.account = account; this.hooks = hooks; this.sessions = new Map(); this.loaded = new Set(); }

  connect() {
    if (this.ready) return this.ready;
    const cli = findCli('codex');
    if (!cli) return Promise.reject(Object.assign(new Error(t('Codex is not installed.')), { code: 'NOCLI' }));
    const rpc = this.rpc = new Rpc(cli, ['app-server'], { env: envFor(this.account), cwd: require('../store').HOME }, {
      onNotify: (m, p) => this.notify(m, p), onRequest: (m, p) => this.serverRequest(m, p),
      onExit: (why, err) => { if (this.rpc !== rpc) return; this.ready = null; this.loaded.clear(); for (const s of this.sessions.values()) s.done?.({ error: t('Codex ended.') + ' ' + (err || why).trim().slice(-400) }); },
    });
    this.ready = rpc.request('initialize', { clientInfo: CLIENT, capabilities: null }).then(() => { rpc.notify('initialized'); return rpc; });
    this.ready.catch(() => { this.ready = null; rpc.kill(); });
    return this.ready;
  }

  async probe() {
    const rpc = await this.connect(), { account } = await rpc.request('account/read', {});
    if (!account) return { loggedIn: false };
    const [rate, models] = await Promise.all([
      rpc.request('account/rateLimits/read', { excludeResetCreditDetails: true }).catch(() => null),
      rpc.request('model/list', {}).catch(() => null),
    ]);
    return {
      loggedIn: true, email: account.email, plan: account.planType || account.type, usage: rate && limits.fromCodex(rate),
      models: models?.data.filter(m => !m.hidden).map(m => ({ id: m.model, name: m.displayName, desc: m.description, efforts: m.supportedReasoningEfforts.map(e => e.reasoningEffort), effort: m.defaultReasoningEffort, isDefault: m.isDefault })),
    };
  }
  async login() {
    const rpc = await this.connect(), r = await rpc.request('account/login/start', { type: 'chatgpt' });
    return { url: r.authUrl, cancel: () => rpc.request('account/login/cancel', { loginId: r.loginId }).catch(() => {}), done: new Promise((res, rej) => { this.onLogin = p => p.success ? res() : rej(new Error(p.error || t('Sign-in canceled.'))); }) };
  }

  /** Chats made with Codex elsewhere on this PC. */
  async chats() {
    const rpc = await this.connect(), out = []; let cursor = null;
    do { const r = await rpc.request('thread/list', { limit: 100, cursor }); out.push(...r.data); cursor = r.nextCursor; } while (cursor && out.length < 2000);
    return out.filter(x => !x.parentThreadId && !x.ephemeral).map(x => ({ id: x.id, kind: 'codex', title: (x.name || x.preview || '').split('\n')[0].slice(0, 80), cwd: x.cwd, created: x.createdAt * 1000, updated: x.updatedAt * 1000, stamp: x.updatedAt, archived: false }));
  }
  async chatEvents(id) {
    const rpc = await this.connect(), turns = []; let cursor = null;
    do { const r = await rpc.request('thread/turns/list', { threadId: id, limit: 50, cursor, sortDirection: 'asc', itemsView: 'full' }); turns.push(...r.data); cursor = r.nextCursor; } while (cursor && turns.length < 3000);
    const events = new Map(); let ts = 0, seq = 0;
    const st = { items: new Map(), cb: { upsert: e => { const old = events.get(e.id); events.set(e.id, { ...old, ...e, output: e.output?.slice(0, 4000), seq: old?.seq || ++seq, ts: old?.ts || ts }); } } };
    for (const turn of turns) for (const i of turn.items) {
      ts = i.startedAtMs || (turn.startedAt || 0) * 1000 || ts;
      if (i.type === 'userMessage') { const text = i.content.filter(c => c.type === 'text').map(c => c.text).join('\n').trim(); if (text && !/^<(environment_context|user_instructions|permissions)/.test(text)) st.cb.upsert({ id: i.id, type: 'user', text }); }
      else this.item(st, i, true);
    }
    return [...events.values()];
  }
  async tokenUsage() { return (await this.connect()).request('account/usage/read', {}); }

  async run({ session, thread, cwd, input, attachments, model, effort, mode, look, system, skillRoots, pc, skill }, cb) {
    const rpc = await this.connect(), [approvalPolicy, sandbox, reviewer] = APPROVAL[session.kind === 'chat' ? 'plan' : mode];
    const roots = JSON.stringify(skillRoots);
    if (roots !== this.roots) { this.roots = roots; await rpc.request('skills/extraRoots/set', { extraRoots: skillRoots }).catch(() => {}); }
    const developerInstructions = system + (mode === 'plan' && !look && session.kind !== 'chat' ? '\nYou are in plan mode: change nothing, only investigate, and present a clear plan at the end.' : '') + (session.kind === 'chat' ? '\nThis is a plain chat without a project folder. Do not work on files.' : '');
    const common = { cwd, approvalPolicy, sandbox, approvalsReviewer: reviewer || 'user', developerInstructions, ...(model ? { model } : {}), ...(pc ? { config: { 'mcp_servers.pc': pc } } : {}) };
    let id = thread.id;
    if (id && !this.loaded.has(id)) {
      try { await rpc.request('thread/resume', { threadId: id, excludeTurns: true, ...common }); }
      catch (e) { return { error: e.message, lostThread: true }; }
    } else if (!id) id = (await rpc.request('thread/start', common)).thread.id;
    this.loaded.add(id); cb.thread(id);
    const st = { cb, sid: session.id, threadId: id, mode, items: new Map() };
    this.sessions.set(id, st);
    const items = [{ type: 'text', text: input, text_elements: [] }];
    if (skill) items.unshift({ type: 'skill', name: skill.skill, path: skill.file });
    for (const a of attachments || []) if (/^image\//.test(a.mime)) items.push({ type: 'localImage', path: a.path });
    return new Promise((resolve, reject) => {
      st.done = r => { if (st.done) { st.done = null; resolve({ threadId: id, ...r }); } };
      rpc.request('turn/start', { threadId: id, input: items, cwd, approvalPolicy, approvalsReviewer: reviewer || 'user', sandboxPolicy: POLICY[sandbox], ...(model ? { model } : {}), ...(effort ? { effort } : {}) })
        .then(r => { st.turnId = r.turn.id; if (st.stop) this.interrupt(session.id); }, e => LIMIT.has(e.data?.codexErrorInfo) ? st.done({ limit: { until: null } }) : reject(e));
    });
  }

  notify(method, p) {
    if (method === 'account/rateLimits/updated') return this.hooks.usage?.(limits.fromCodex(p));
    if (method === 'account/login/completed') return this.onLogin?.(p);
    const st = this.sessions.get(p.threadId); if (!st) return;
    const cb = st.cb;
    if (method === 'item/agentMessage/delta') cb.delta(p.itemId, 'text', p.delta);
    else if (method === 'item/reasoning/summaryTextDelta') cb.delta(p.itemId, 'thinking', p.delta);
    else if (method === 'item/started' || method === 'item/completed') this.item(st, p.item, method === 'item/completed');
    else if (method === 'turn/plan/updated') cb.upsert({ id: 'todo', type: 'todo', items: p.plan.map(s => ({ text: s.step, status: s.status === 'inProgress' ? 'in_progress' : s.status })) });
    else if (method === 'thread/tokenUsage/updated') { if (p.tokenUsage.modelContextWindow) cb.context?.({ used: p.tokenUsage.last.totalTokens, max: p.tokenUsage.modelContextWindow }); st.tokens = p.tokenUsage.last.totalTokens; }
    else if (method === 'error' && p.willRetry) cb.status?.(t('Retrying the connection'));
    else if (method === 'error') st.error = p.error;
    else if (method === 'turn/completed' && (!st.turnId || p.turn.id === st.turnId)) {
      const e = p.turn.error || (p.turn.status === 'failed' ? st.error : null), info = e?.codexErrorInfo;
      if (!st.done) return;
      if (LIMIT.has(info)) st.done({ limit: { until: null } });
      else if (info === 'unauthorized') st.done({ auth: true, error: e.message });
      else if (p.turn.status === 'interrupted') st.done({ interrupted: true });
      else st.done({ ok: p.turn.status === 'completed', error: e ? e.message : null, ms: p.turn.durationMs, tokens: st.tokens });
    }
  }

  item(st, i, done) {
    const up = o => st.cb.upsert({ id: i.id, ...o }), status = STATUS[i.status] || (done ? 'done' : 'running');
    switch (i.type) {
      case 'agentMessage': if (done && i.text.trim()) up({ type: 'text', text: i.text }); break;
      case 'reasoning': if (done && i.summary.length) up({ type: 'thinking', text: i.summary.join('\n\n') }); break;
      case 'plan': if (done) up({ type: 'text', text: i.text }); break;
      case 'commandExecution': up({ type: 'tool', name: 'command', kind: 'run', title: shorten(i.command), input: { command: shorten(i.command) }, output: (i.aggregatedOutput || '').slice(0, 20000), status: done && i.exitCode ? 'error' : status }); break;
      case 'fileChange': {
        const names = i.changes.map(c => path.basename(c.path)).join(', ');
        st.items.set(i.id, i);
        up({ type: 'tool', name: 'file', kind: 'edit', title: i.changes.every(c => c.kind.type === 'add') ? t`Writes ${names}` : t`Edits ${names}`, status, diff: i.changes.map(c => c.kind.type === 'add' ? { path: c.path, old: '', new: c.diff } : { path: c.path, patch: c.diff }) }); break;
      }
      case 'mcpToolCall': up({ type: 'tool', name: i.tool, kind: 'mcp', title: `${i.server}: ${i.tool.replace(/_/g, ' ')}`, input: i.arguments, output: i.error?.message || (i.result?.content || []).map(c => c.text || '').join('\n').slice(0, 20000), status }); break;
      case 'webSearch': up({ type: 'tool', name: 'web search', kind: 'web', title: t`Searches the web: ${i.query || ''}`, status }); break;
      case 'imageGeneration': up({ type: 'tool', name: 'image', kind: 'image', title: t('Creates an image'), status, ...(i.savedPath ? { diff: [{ path: i.savedPath, old: '', new: '' }] } : {}) }); break;
      case 'collabAgentToolCall': up({ type: 'tool', name: i.tool, kind: 'agent', title: t('subagent') + ': ' + (i.prompt || i.tool).slice(0, 120), status }); break;
      case 'contextCompaction': if (done) up({ type: 'notice', text: t('The conversation was compacted to make room.') }); break;
    }
  }

  async serverRequest(method, p) {
    const st = this.sessions.get(p.threadId);
    if (!st) throw Object.assign(new Error('unknown session'), { code: -32602 });
    if (method === 'item/commandExecution/requestApproval') {
      const a = await st.cb.ask({ kind: 'permission', tool: 'run', title: shorten(p.command) || t('Network access'), detail: shorten(p.command) || p.networkApprovalContext?.host || '', reason: p.reason, always: true });
      return { decision: a?.allow ? a.always ? 'acceptForSession' : 'accept' : a?.stop ? 'cancel' : 'decline' };
    }
    if (method === 'item/fileChange/requestApproval') {
      const c = st.items.get(p.itemId)?.changes || [];
      const a = await st.cb.ask({ kind: 'permission', tool: 'edit', title: t`Change files: ${c.map(x => path.basename(x.path)).join(', ')}`, detail: c.map(x => x.path).join('\n'), reason: p.reason, always: true, diff: c.map(x => x.kind.type === 'add' ? { path: x.path, old: '', new: x.diff } : { path: x.path, patch: x.diff }) });
      return { decision: a?.allow ? a.always ? 'acceptForSession' : 'accept' : a?.stop ? 'cancel' : 'decline' };
    }
    if (method === 'item/permissions/requestApproval') {
      const a = await st.cb.ask({ kind: 'permission', tool: 'other', title: t('Additional permissions'), detail: JSON.stringify(p.permissions, null, 2), reason: p.reason });
      return { permissions: a?.allow ? p.permissions : {}, scope: 'turn' };
    }
    if (method === 'item/tool/requestUserInput') {
      const a = await st.cb.ask({ kind: 'question', questions: p.questions.map(q => ({ id: q.id, header: q.header, question: q.question, options: (q.options || []).map(o => ({ label: o.label, desc: o.description })) })) });
      return { answers: Object.fromEntries(Object.entries(a?.answers || {}).map(([k, v]) => [k, { answers: v }])) };
    }
    if (method === 'mcpServer/elicitation/request') {
      // Codex asks for tool permission this way. Jump Code cannot fill in forms with required fields or links.
      if (p.mode === 'url' || p.requestedSchema?.required?.length) return { action: 'decline', content: null, _meta: null };
      const a = await st.cb.ask({ kind: 'permission', tool: p.serverName === 'pc' ? 'pc' : 'mcp', title: t`Use tool: ${p.serverName}`, detail: p.message });
      return { action: a?.allow ? 'accept' : 'decline', content: a?.allow ? {} : null, _meta: null };
    }
    throw Object.assign(new Error('not supported'), { code: -32601 });
  }

  setMode() {} // applies from the next message on, every message carries its permissions
  interrupt(sid) {
    for (const st of this.sessions.values()) if (st.sid === sid && st.done) {
      if (!st.turnId) { st.stop = true; continue; }
      this.rpc.request('turn/interrupt', { threadId: st.threadId, turnId: st.turnId }).catch(() => {});
      setTimeout(() => st.done?.({ interrupted: true }), 6000);
    }
  }
  close() {}
  dispose() { const r = this.rpc; this.rpc = this.ready = null; r?.kill(); }
}
module.exports = { Codex };
