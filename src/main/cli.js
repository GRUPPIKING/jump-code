'use strict';
// Finds the providers' official programs, builds their environment per account and installs missing ones.
const fs = require('fs'), path = require('path'), os = require('os');
const { spawn } = require('child_process');
const store = require('./store'), { t } = require('./i18n');

const TOOLS = store.p('tools');
const PROVIDERS = {
  claude: { name: 'Claude', pkg: '@anthropic-ai/claude-code' },
  codex: { name: 'ChatGPT', pkg: '@openai/codex' },
  gemini: { name: 'Gemini', pkg: '@google/gemini-cli' },
  opencode: { name: 'OpenCode', pkg: 'opencode-ai' },
  acp: { name: 'Custom agent' },
};
const exists = f => { try { return fs.statSync(f).isFile(); } catch { return false; } };
const onPath = exe => (process.env.PATH || process.env.Path || '').split(path.delimiter).filter(Boolean).map(d => path.join(d.replace(/"/g, ''), exe)).find(exists);
const npmRoots = () => [path.join(TOOLS, 'node_modules'), path.join(process.env.APPDATA || '', 'npm', 'node_modules')];
const nodeExe = () => onPath('node.exe') || [path.join(process.env.ProgramFiles || 'C:\\Program Files', 'nodejs', 'node.exe')].find(exists);

function findCli(provider, account) {
  const over = process.env['JUMPCODE_CLI_' + provider.toUpperCase()]; // for tests only
  if (over) { const [cmd, ...args] = JSON.parse(over); return { cmd, args }; }
  if (provider === 'acp') return account?.command ? { cmd: account.command, args: account.args || [] } : null;
  const arch = process.arch === 'arm64' ? ['arm64', 'aarch64'] : ['x64', 'x86_64'];
  const exe = f => f && { cmd: f, args: [] };
  const inRoots = (...rel) => npmRoots().flatMap(r => rel.map(x => path.join(r, x))).find(exists);
  if (provider === 'claude') return exe([path.join(os.homedir(), '.local', 'bin', 'claude.exe')].find(exists) || onPath('claude.exe') || inRoots('@anthropic-ai/claude-code/bin/claude.exe', `@anthropic-ai/claude-code-win32-${arch[0]}/claude.exe`));
  if (provider === 'codex') {
    const bin = `codex-win32-${arch[0]}/vendor/${arch[1]}-pc-windows-msvc/bin/codex.exe`;
    return exe(inRoots('@openai/codex/node_modules/@openai/' + bin, '@openai/' + bin) || onPath('codex.exe'));
  }
  if (provider === 'gemini') { const js = inRoots('@google/gemini-cli/bundle/gemini.js'), node = nodeExe(); return js && node ? { cmd: node, args: ['--no-warnings', js] } : null; }
  if (provider === 'opencode') return exe(inRoots('opencode-ai/bin/opencode.exe') || onPath('opencode.exe'));
  return null;
}

// API keys from the Windows environment are removed so a subscription account never silently runs on a paid key.
const SECRET = /^(ANTHROPIC_|CLAUDECODE$|CLAUDE_(?!CODE_GIT_BASH_PATH$)|OPENAI_|CODEX_|GEMINI_|GOOGLE_(API_KEY|GENAI|GEMINI|CLOUD_PROJECT)|OPENCODE_|XDG_|ELECTRON_RUN_AS_NODE$)/i;
function envFor(account, extra = {}) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !SECRET.test(k)));
  const d = account.dir;
  if (d) fs.mkdirSync(d, { recursive: true });
  if (account.provider === 'claude' && d) env.CLAUDE_CONFIG_DIR = d;
  if (account.provider === 'codex' && d) env.CODEX_HOME = d;
  if (account.provider === 'gemini') { if (d) env.GEMINI_CLI_HOME = d; if (account.secret) env.GEMINI_API_KEY = account.secret(); }
  if (account.provider === 'opencode') {
    // shortcut: XDG_* also reaches commands started by OpenCode; only matters for programs that use XDG on Windows.
    for (const x of ['DATA', 'CONFIG', 'STATE', 'CACHE']) env[`XDG_${x}_HOME`] = path.join(d, x.toLowerCase());
    if (account.secret) env.OPENCODE_API_KEY = account.secret();
  }
  return { ...env, ...extra };
}

/** Installs a missing program with npm into ~/.jumpcode/tools (nothing global is changed). */
function install(provider, onLine) {
  return new Promise((resolve, reject) => {
    const pkg = PROVIDERS[provider]?.pkg, node = nodeExe();
    const npm = node && path.join(path.dirname(node), 'node_modules', 'npm', 'bin', 'npm-cli.js');
    if (!pkg) return reject(new Error('Unknown program'));
    if (!npm || !exists(npm)) return reject(new Error(t('Node.js is missing. Please install Node.js from nodejs.org first.')));
    fs.mkdirSync(TOOLS, { recursive: true });
    if (!exists(path.join(TOOLS, 'package.json'))) fs.writeFileSync(path.join(TOOLS, 'package.json'), '{"name":"jumpcode-tools","private":true}');
    const c = spawn(node, [npm, 'install', pkg + '@latest', '--no-audit', '--no-fund', '--loglevel=error'], { cwd: TOOLS, windowsHide: true, env: envFor({}) });
    let out = ''; const on = d => { out += d; onLine?.(String(d).trim()); };
    c.stdout.on('data', on); c.stderr.on('data', on);
    c.on('error', reject);
    c.on('close', code => code === 0 && findCli(provider) ? resolve() : reject(new Error(t('Installation failed:') + '\n' + out.slice(-800))));
  });
}

/** Opens a link in a private window so the user can sign in with a second account. */
function openPrivate(url) {
  if (!/^https:\/\//.test(url)) return false;
  const roots = [process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA].filter(Boolean);
  for (const [rel, flag] of [['Google\\Chrome\\Application\\chrome.exe', '--incognito'], ['BraveSoftware\\Brave-Browser\\Application\\brave.exe', '--incognito'], ['Mozilla Firefox\\firefox.exe', '-private-window'], ['Microsoft\\Edge\\Application\\msedge.exe', '--inprivate']]) {
    const exe = roots.map(r => path.join(r, rel)).find(exists);
    if (exe) { spawn(exe, [flag, url], { detached: true, stdio: 'ignore' }).unref(); return true; }
  }
  return false;
}
const subdirs = d => { try { return fs.readdirSync(d, { withFileTypes: true }).filter(x => x.isDirectory()).map(x => path.join(d, x.name)); } catch { return []; } };
/** Data folders of the Claude desktop app, including several profiles and the Microsoft Store version. */
function claudeAppRoots() {
  const L = process.env.LOCALAPPDATA || '', R = process.env.APPDATA || '';
  return [...subdirs(path.join(L, 'Claude-Profiles')), ...subdirs(path.join(L, 'Claude-Data')), path.join(R, 'Claude'), path.join(L, 'Claude'),
    ...subdirs(path.join(L, 'Packages')).filter(d => /[\\/]Claude_/.test(d)).flatMap(d => ['Local', 'Roaming'].flatMap(x => subdirs(path.join(d, 'LocalCache', x)).filter(y => /[\\/]Claude/.test(y))))];
}
module.exports = { claudeAppRoots, PROVIDERS, findCli, envFor, install, openPrivate, nodeExe, onPath };
