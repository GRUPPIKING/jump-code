// Speaks the same protocol as Claude Code, without network and without quota.
// Behavior is controlled by <CLAUDE_CONFIG_DIR>/fake.json: { used, limitAfter, email }
const fs = require('fs'), path = require('path'), rl = require('readline');
const dir = process.env.CLAUDE_CONFIG_DIR, cfg = () => JSON.parse(fs.readFileSync(path.join(dir, 'fake.json'), 'utf8'));
const out = o => process.stdout.write(JSON.stringify(o) + '\n'), reset = Math.floor(Date.now() / 1000) + 3600;
const res = (m, response) => out({ type: 'control_response', response: { subtype: 'success', request_id: m.request_id, response } });
const text = (t, i = 0) => { out({ type: 'stream_event', event: { type: 'content_block_start', index: i, content_block: { type: 'text', text: '' } } }); out({ type: 'stream_event', event: { type: 'content_block_delta', index: i, delta: { type: 'text_delta', text: t } } }); };
const done = t => { out({ type: 'assistant', message: { model: 'fake', content: [{ type: 'text', text: t }] } }); out({ type: 'stream_event', event: { type: 'content_block_stop', index: 0 } }); };
let waitingPerm;
rl.createInterface({ input: process.stdin }).on('line', l => {
  const m = JSON.parse(l), c = cfg();
  if (m.type === 'control_request') {
    const s = m.request.subtype;
    if (s === 'initialize') return res(m, { account: { email: c.email, subscriptionType: 'pro' }, commands: [{ name: 'compact', description: 'x' }], models: [{ value: 'default', displayName: 'Default', description: 'Fake', supportedEffortLevels: ['low', 'medium', 'high', 'xhigh', 'max'] }] });
    if (s === 'get_usage') return res(m, { subscription_type: 'pro', rate_limits: { five_hour: { utilization: c.used, resets_at: c.used ? new Date((c.reset || reset) * 1000).toISOString() : null }, seven_day: { utilization: c.week || 10, resets_at: new Date((reset + 86400) * 1000).toISOString() } } });
    if (s === 'interrupt') { res(m, {}); return out({ type: 'result', subtype: 'error_during_execution', is_error: true, errors: [] }); }
    return res(m, {});
  }
  if (m.type === 'control_response') { const r = m.response.response; waitingPerm?.(r); return; }
  if (m.type !== 'user') return;
  const said = m.message.content.map(x => x.text || '').join('');
  fs.appendFileSync(path.join(dir, 'prompts.txt'), said + '\n=====\n');
  if (/\[Duo mode\]/.test(said) && c.duo) { // scripted answers, one per step
    const x = c.duo.shift() || 'nothing'; fs.writeFileSync(path.join(dir, 'fake.json'), JSON.stringify(c)); fs.appendFileSync(path.join(dir, 'args.txt'), process.argv.join(' ') + '\n');
    if (x === 'limit') return out({ type: 'rate_limit_event', rate_limit_info: { status: 'rejected', resetsAt: reset, rateLimitType: 'five_hour' } });
    if (x === 'hang') return text('working');
    if (x.startsWith('build')) { const id = 'd' + Date.now(); out({ type: 'assistant', message: { model: 'fake', content: [{ type: 'tool_use', id, name: 'Write', input: { file_path: 'game.js', content: '1' } }] } }); out({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id, content: 'ok' }] } }); }
    done(x); return out({ type: 'result', subtype: 'success', is_error: false, usage: { input_tokens: 5, output_tokens: 5 } });
  }
  if (c.limitAfter === 'middle') {
    text('I create the file.'); done('I create the file.');
    out({ type: 'assistant', message: { model: 'fake', content: [{ type: 'tool_use', id: 't1', name: 'Write', input: { file_path: 'one.txt', content: '1' } }] } });
    out({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't1', content: 'ok' }] } });
    out({ type: 'assistant', message: { model: 'fake', content: [{ type: 'tool_use', id: 't2', name: 'Bash', input: { command: 'npm test' } }] } });
    text('Now I am testi');
    fs.writeFileSync(path.join(dir, 'fake.json'), JSON.stringify({ ...c, used: 100 }));
    return out({ type: 'rate_limit_event', rate_limit_info: { status: 'rejected', resetsAt: reset, rateLimitType: 'five_hour' } });
  }
  if (/permission/i.test(said) && !/<handover>/.test(said)) {
    waitingPerm = r => { done(r.behavior === 'allow' ? 'allowed' : 'denied'); out({ type: 'result', subtype: 'success', is_error: false }); };
    return out({ type: 'control_request', request_id: 'p1', request: { subtype: 'can_use_tool', tool_name: 'Bash', input: { command: 'dir' }, tool_use_id: 'x', permission_suggestions: [{}] } });
  }
  if (/^workflow/.test(said.trim()) || /\nworkflow/.test(said)) { // answers at once, the result follows as a second turn
    const sys = o => out({ type: 'system', ...o }), ok = () => out({ type: 'result', subtype: 'success', is_error: false, usage: { input_tokens: 5, output_tokens: 5 } });
    sys({ subtype: 'background_tasks_changed', tasks: [{ task_id: 'w', task_type: 'local_workflow' }, { task_id: 'b', task_type: 'local_bash' }] }); if (/early/.test(said)) { sys({ subtype: 'task_notification' }); sys({ subtype: 'background_tasks_changed', tasks: [] }); } done('Started. ' + process.argv.join(' ')); ok();
    if (/early/.test(said)) return void setTimeout(() => { sys({ subtype: 'init', model: 'fake' }); done('Both agents are done.'); ok(); }, 200);
    if (/forever/.test(said)) return;
    return void setTimeout(() => { sys({ subtype: 'task_notification' }); sys({ subtype: 'background_tasks_changed', tasks: [{ task_id: 'b', task_type: 'local_bash' }] }); sys({ subtype: 'init', model: 'fake' }); done('Both agents are done.'); ok(); }, 300);
  }
  const job = said.split('\n').findLast(x => x.startsWith('FILES '));
  if (job) { // really changes files: "edit" with its own tool, "shell" the way a command would. null deletes
    const { edit = {}, shell = {}, hang } = JSON.parse(job.slice(6)), put = ([f, v]) => { const p = path.join(process.cwd(), f); if (v === null) fs.rmSync(p); else { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, v); } };
    for (const [i, x] of Object.entries(edit).entries()) { put(x); const id = 'f' + Date.now() + i; out({ type: 'assistant', message: { model: 'fake', content: [{ type: 'tool_use', id, name: 'Write', input: { file_path: path.join(process.cwd(), x[0]), content: String(x[1]) } }] } }); out({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id, content: 'ok' }] } }); }
    Object.entries(shell).forEach(put); if (hang) return text('working');
    done('Files done.'); return out({ type: 'result', subtype: 'success', is_error: false, usage: { input_tokens: 5, output_tokens: 5 } });
  }
  if (/slowly/.test(said)) return text('working');
  text('Done by ' + c.email); done('Done by ' + c.email); out({ type: 'result', subtype: 'success', is_error: false, usage: { input_tokens: 5, output_tokens: 5 } });
}).on('close', () => process.exit(0));
