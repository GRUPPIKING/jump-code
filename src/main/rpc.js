'use strict';
const { spawn } = require('child_process'), readline = require('readline');
const { t } = require('./i18n');

function killTree(child) {
  if (!child || child.exitCode !== null || !child.pid) return;
  if (process.platform === 'win32') spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }).on('error', () => child.kill());
  else child.kill();
}

/** Starts a program that speaks line-delimited JSON. */
function lineProcess(cli, args, opts, onMessage, onExit) {
  const child = spawn(cli.cmd, [...cli.args, ...args], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], ...opts });
  let err = '', gone = false;
  const exit = why => { if (!gone) { gone = true; onExit(why, err.slice(-2000)); } };
  child.stderr.on('data', d => { err = (err + d).slice(-8000); });
  child.stdin.on('error', () => {}); // process already gone, onExit reports it
  child.on('error', e => exit(e.message));
  readline.createInterface({ input: child.stdout }).on('line', l => {
    let m; try { m = JSON.parse(l); } catch { return; }
    if (m && typeof m === 'object') onMessage(m);
  });
  child.on('close', code => exit(t`Program ended (code ${code})`));
  return { child, send: o => { if (!gone) child.stdin.write(JSON.stringify(o) + '\n'); }, kill: () => killTree(child), get alive() { return !gone; } };
}

class Rpc {
  constructor(cli, args, opts, { onNotify, onRequest, onExit, version }) {
    this.pending = new Map(); this.next = 1; this.version = version ? { jsonrpc: version } : {};
    this.proc = lineProcess(cli, args, opts, m => {
      // The other side numbers its own requests: only messages without "method" are responses.
      if (m.method && m.id !== undefined) {
        Promise.resolve().then(() => onRequest(m.method, m.params || {}))
          .then(result => this.proc.send({ ...this.version, id: m.id, result: result ?? {} }),
            e => this.proc.send({ ...this.version, id: m.id, error: { code: e.code || -32603, message: String(e.message || e) } }));
      } else if (m.method) onNotify(m.method, m.params || {});
      else { const q = this.pending.get(m.id); if (q) { this.pending.delete(m.id); clearTimeout(q.t); m.error ? q.reject(Object.assign(new Error(m.error.message || 'Error'), { code: m.error.code, data: m.error.data })) : q.resolve(m.result); } }
    }, (why, stderr) => {
      for (const q of this.pending.values()) { clearTimeout(q.t); q.reject(new Error(why + (stderr ? '\n' + stderr.trim().slice(-600) : ''))); }
      this.pending.clear(); onExit(why, stderr);
    });
  }
  request(method, params, timeout = 60000) {
    return new Promise((resolve, reject) => {
      if (!this.proc.alive) return reject(new Error(t('The program is no longer running')));
      const id = this.next++;
      const timer = timeout ? setTimeout(() => { this.pending.delete(id); reject(new Error(t`No response to ${method}`)); }, timeout) : null;
      this.pending.set(id, { resolve, reject, t: timer });
      this.proc.send({ ...this.version, id, method, params });
    });
  }
  notify(method, params) { this.proc.send({ ...this.version, method, ...(params ? { params } : {}) }); }
  kill() { this.proc.kill(); }
}
module.exports = { Rpc, lineProcess, killTree };
