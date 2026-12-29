const test = require('node:test'), assert = require('node:assert'), { spawn } = require('child_process'), path = require('path'), rl = require('readline');
test('PC control: tools, screenshot and windows (read only)', { skip: process.platform !== 'win32' || !!process.env.CI, timeout: 40000 }, async () => {
  const p = spawn(process.execPath, [path.join(__dirname, '../src/pc/server.js')], { stdio: ['pipe', 'pipe', 'inherit'] }), wait = new Map(); let n = 0;
  rl.createInterface({ input: p.stdout }).on('line', l => { const m = JSON.parse(l); wait.get(m.id)?.(m); });
  const call = (method, params) => new Promise(r => { const id = ++n; wait.set(id, r); p.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n'); });
  try {
    assert.equal((await call('initialize', { protocolVersion: '2025-06-18' })).result.serverInfo.name, 'pc');
    assert.ok((await call('tools/list')).result.tools.some(t => t.name === 'click'));
    const s = (await call('tools/call', { name: 'screenshot', arguments: {} })).result;
    assert.ok(!s.isError, s.content[0].text);
    const png = Buffer.from(s.content[0].data, 'base64');
    assert.equal(png.toString('latin1', 1, 4), 'PNG'); assert.ok(png.readUInt32BE(16) <= 1568);
    assert.match((await call('tools/call', { name: 'windows', arguments: {} })).result.content[0].text, /^\d+: /);
    assert.equal((await call('tools/call', { name: 'click', arguments: { x: 99999, y: 5 } })).result.isError, true, 'points outside are rejected');
    assert.equal((await call('tools/call', { name: 'key', arguments: { keys: 'nonsense' } })).result.isError, true);
  } finally { p.kill(); }
});
