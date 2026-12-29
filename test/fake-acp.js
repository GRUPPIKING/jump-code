// Speaks ACP like OpenCode: thinking levels exist per model and only show up once the model is selected.
const rl = require('readline'), out = o => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...o }) + '\n');
let model = 'plain', effort = 'low'; const LEVELS = { plain: null, smart: ['low', 'high', 'max', 'default'] };
const opt = (id, category, currentValue, list) => ({ id, category, name: id, currentValue, options: list.map(value => ({ value, name: value })) });
const config = () => [opt('model', 'model', model, Object.keys(LEVELS)), opt('mode', 'mode', 'build', ['build', 'plan']), ...(LEVELS[model] ? [opt('effort', 'thought_level', effort, LEVELS[model])] : [])];
rl.createInterface({ input: process.stdin }).on('line', l => {
  const { id, method, params: p } = JSON.parse(l);
  if (method === 'initialize') return out({ id, result: { protocolVersion: 1, agentCapabilities: {} } });
  if (method === 'session/new') return out({ id, result: { sessionId: 's1', configOptions: config() } });
  if (method === 'session/set_config_option') { if (p.configId === 'model') model = p.value; if (p.configId === 'effort') effort = p.value; return out({ id, result: { configOptions: config() } }); }
  if (method === 'session/prompt') { out({ method: 'session/update', params: { sessionId: 's1', update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: `${model} ${effort}` } } } }); return out({ id, result: { stopReason: 'end_turn' } }); }
  if (id !== undefined) out({ id, result: {} });
}).on('close', () => process.exit(0));
