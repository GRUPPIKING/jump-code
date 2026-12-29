'use strict';
// Sign-in always runs through the provider's official program. Jump Code never sees passwords or tokens.
const fs = require('fs'), { spawn } = require('child_process'), { randomUUID } = require('crypto');
const store = require('./store'), cli = require('./cli'), { killTree } = require('./rpc'), { t } = require('./i18n');
const active = new Map();

async function start(engine, req, emit, openUrl) {
  const id = randomUUID().slice(0, 8), dir = store.p('accounts', id), p = req.provider;
  const say = x => emit('login', { id, provider: p, ...x });
  const draft = { id, provider: p, dir, name: req.name || undefined, key: req.key || undefined, tier: req.tier || undefined, plan: req.plan || undefined };
  let cancelled = false, stopNow = () => {};
  active.set(id, { cancel() { cancelled = true; stopNow(); }, code() {} });
  (async () => {
    if (p === 'acp') { draft.command = req.command; draft.args = req.args || []; }
    else if (!cli.findCli(p)) { say({ step: 'install', text: t`Installing ${cli.PROVIDERS[p].name} (only once) …` }); await cli.install(p, x => say({ step: 'install', text: x.split('\n').pop().slice(0, 160) })); }
    if (cancelled) throw new Error(t('Canceled'));
    const probe = engine.arm({ ...draft, enabled: true, loggedIn: true, ...(req.key ? { secretEnc: engine.crypt.seal(req.key) } : {}) });
    fs.mkdirSync(dir, { recursive: true });
    if (p === 'claude') await claude(probe, req, say, id, f => { stopNow = f; });
    else if (p === 'codex') {
      const l = await engine.provider(probe).login(); stopNow = l.cancel;
      say({ step: 'url', url: l.url }); req.private ? cli.openPrivate(l.url) || openUrl(l.url) : openUrl(l.url);
      await l.done;
    } else if (p === 'gemini' && !req.key) { const l = await engine.provider(probe).login(); stopNow = l.cancel; say({ step: 'url' }); await l.done; }
    if (cancelled) throw new Error(t('Canceled'));
    say({ step: 'check', text: t('Checking the account …') });
    const r = await engine.provider(probe).probe(); engine.dropProvider(id);
    if (!r.loggedIn) throw new Error(r.error || t('Signing in did not work.'));
    const twin = r.email && engine.accounts.find(a => a.provider === p && a.email === r.email);
    if (twin) throw new Error(t`${r.email} is already connected as “${twin.name}”. Sign in with the other account in a private window.`);
    const a = engine.addAccount({ ...draft, email: r.email, plan: r.plan || draft.plan });
    say({ step: 'done', account: a.id, text: t`${a.name} is connected.` });
  })().catch(e => {
    engine.dropProvider(id);
    setTimeout(() => store.wipe(dir), 1500); // the program releases its files shortly after it ends
    say({ step: 'error', text: cancelled ? t('Sign-in canceled.') : e.message });
  }).finally(() => active.delete(id));
  return id;
}

function claude(account, req, say, id, onStop) {
  return new Promise((resolve, reject) => {
    const c = cli.findCli('claude');
    // With a private window, Claude Code should not open the normal browser as well.
    const env = cli.envFor(account, req.private ? { BROWSER: 'C:\\Windows\\System32\\HOSTNAME.EXE' } : {});
    const child = spawn(c.cmd, [...c.args, 'auth', 'login', req.console ? '--console' : '--claudeai'], { env, windowsHide: true });
    let out = '', shown = false;
    const on = d => {
      out += d; const url = /https:\/\/\S+/.exec(out)?.[0];
      if (url && !shown) { shown = true; say({ step: 'url', url, code: true }); if (req.private) cli.openPrivate(url); }
      else if (shown && /invalid|error|failed/i.test(String(d))) say({ step: 'url', url, code: true, text: String(d).trim().slice(0, 200) });
    };
    child.stdout.on('data', on); child.stderr.on('data', on); child.stdin.on('error', () => {});
    active.get(id).code = x => child.stdin.write(String(x).trim() + '\n');
    onStop(() => killTree(child));
    child.on('error', reject);
    child.on('close', code => code === 0 ? resolve() : reject(new Error(/code wasn't accepted/i.test(out) ? t('The code was not accepted. Please start the sign-in again.') : out.split('\n').filter(l => l.trim() && !/https:|browser|Paste/i.test(l)).pop() || t('Sign-in canceled.'))));
  });
}
module.exports = { start, code: (id, x) => active.get(id)?.code(x), cancel: id => active.get(id)?.cancel() };
