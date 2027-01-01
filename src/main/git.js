'use strict';
const { execFile } = require('child_process'), path = require('path'), fs = require('fs');
const store = require('./store'), { onPath } = require('./cli'), { t } = require('./i18n');
const exe = () => onPath('git.exe') || 'C:\\Program Files\\Git\\cmd\\git.exe';
const git = (cwd, args) => new Promise((resolve, reject) => execFile(exe(), args, { cwd, windowsHide: true, maxBuffer: 32e6, timeout: 30000 }, (e, out, err) => e ? reject(new Error((err || e.message).trim())) : resolve(out)));

async function status(cwd) {
  try {
    const root = (await git(cwd, ['rev-parse', '--show-toplevel'])).trim();
    const branch = (await git(cwd, ['branch', '--show-current']).catch(() => '')).trim();
    const files = (await git(cwd, ['-c', 'core.quotepath=off', 'status', '--porcelain=v1', '-z', '-uall'])).split('\0');
    const list = [];
    for (let i = 0; i < files.length; i++) { const f = files[i]; if (!f) continue; const code = f.slice(0, 2); list.push({ code: code.trim(), path: f.slice(3) }); if (/[RC]/.test(code)) i++; }
    return { repo: true, root, branch, files: list.slice(0, 500) };
  } catch { return { repo: false, files: [] }; }
}
async function diff(cwd, file, code) {
  const root = (await git(cwd, ['rev-parse', '--show-toplevel'])).trim();
  if (code === '??') {
    const f = path.resolve(root, file); if (!f.startsWith(path.resolve(root) + path.sep)) return '';
    if (fs.statSync(f).size > 400000) return t('(file is too large to preview)');
    const text = fs.readFileSync(f, 'utf8'); return text.includes('\0') ? t('(binary file)') : text.split('\n').map(l => '+' + l).join('\n');
  }
  const has = await git(root, ['rev-parse', '--verify', 'HEAD']).then(() => true, () => false);
  return (await git(root, ['-c', 'core.quotepath=off', 'diff', ...(has ? ['HEAD'] : ['--cached']), '--', file])).slice(0, 600000);
}
async function worktree(folder, id) {
  const root = (await git(folder, ['rev-parse', '--show-toplevel']).catch(() => { throw new Error(t('A worktree needs a Git project.')); })).trim();
  const branch = 'jump/' + id, dir = store.p('worktrees', path.basename(root) + '-' + id);
  fs.mkdirSync(path.dirname(dir), { recursive: true });
  await git(root, ['worktree', 'add', '-b', branch, dir]);
  return { dir, branch };
}
module.exports = { status, diff, worktree, exe };
