'use strict';
const { app, BrowserWindow, ipcMain, dialog, shell, safeStorage, Notification, Tray, Menu, powerSaveBlocker, globalShortcut, protocol, net, nativeTheme, clipboard } = require('electron');
const fs = require('fs'), path = require('path'), { pathToFileURL } = require('url'), { randomUUID } = require('crypto'), { spawn } = require('child_process');
const store = require('./store');
app.setPath('userData', store.p('app'));
const TEST = !!process.env.JUMPCODE_HIDDEN; // automated tests: the window sits outside the screen
if (TEST) app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
if (!app.requestSingleInstanceLock()) app.exit();

const { Engine } = require('./engine'), { Phone } = require('./phone'), plugins = require('./plugins'), git = require('./git'), login = require('./login'), cli = require('./cli'), { t, setLanguage, current } = require('./i18n');
const UI = path.join(__dirname, '..', 'ui'), ICON = path.join(UI, 'icon.ico');
const COLORS = { dark: { color: '#181818', symbolColor: '#c9c7c2' }, light: { color: '#faf9f5', symbolColor: '#3d3d3a' } };
let win, tray, engine, phone, blocker = null, quitting = false;
protocol.registerSchemesAsPrivileged([{ scheme: 'jump', privileges: { standard: true, secure: true, supportFetchAPI: true } }]);

const emit = (type, data) => { if (win && !win.isDestroyed()) win.webContents.send('ui', type, data); };
const theme = () => engine.config.theme === 'system' ? (nativeTheme.shouldUseDarkColors ? 'dark' : 'light') : engine.config.theme;
const web = url => { if (/^(https?|mailto):/i.test(url)) shell.openExternal(url); };
const show = () => { if (!win || win.isDestroyed()) return open(); if (win.isMinimized()) win.restore(); win.show(); win.focus(); };

function open() {
  const b = store.load('window.json', {});
  win = new BrowserWindow({ width: b.width || 1360, height: b.height || 860, x: b.x, y: b.y, minWidth: 720, minHeight: 520, show: false, icon: ICON, title: 'Jump Code', backgroundColor: COLORS[theme()].color, titleBarStyle: 'hidden', titleBarOverlay: { ...COLORS[theme()], height: 40 }, webPreferences: { preload: path.join(__dirname, '..', 'preload.js'), sandbox: true, contextIsolation: true, nodeIntegration: false, webviewTag: true, spellcheck: true } });
  if (b.max) win.maximize();
  win.once('ready-to-show', () => { if (TEST) { win.setBounds({ x: -5000, y: 0, width: 1400, height: 880 }); win.showInactive(); } else win.show(); });
  win.webContents.on('did-start-loading', () => { uiReady = false; });
  win.on('show', () => { if (uiReady) missed.splice(0).forEach(d => emit('reset', d)); });
  win.loadURL('jump://app/index.html');
  win.webContents.setWindowOpenHandler(({ url }) => { web(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('jump://app/')) { e.preventDefault(); web(url); } });
  win.webContents.on('will-attach-webview', (e, prefs, params) => { delete prefs.preload; Object.assign(prefs, { nodeIntegration: false, contextIsolation: true, sandbox: true }); if (!/^(https?:|about:blank)/.test(params.src || 'about:blank')) e.preventDefault(); });
  win.webContents.on('context-menu', (_e, p) => {
    const m = [];
    for (const s of p.dictionarySuggestions || []) m.push({ label: s, click: () => win.webContents.replaceMisspelling(s) });
    if (m.length) m.push({ type: 'separator' });
    if (p.isEditable) m.push({ role: 'cut', label: t('Cut') }, { role: 'copy', label: t('Copy') }, { role: 'paste', label: t('Paste') }, { role: 'selectAll', label: t('Select all') });
    else if (p.selectionText) m.push({ role: 'copy', label: t('Copy') });
    if (p.linkURL) m.push({ label: t('Copy link'), click: () => clipboard.writeText(p.linkURL) });
    if (m.length) Menu.buildFromTemplate(m).popup({ window: win });
  });
  const remember = () => { if (!win.isDestroyed() && !win.isMinimized()) store.saveSoon('window.json', () => ({ ...win.getNormalBounds(), max: win.isMaximized() })); };
  win.on('resize', remember); win.on('move', remember);
  // While something runs or waits for a limit, Jump Code stays in the background. Otherwise closing quits the app.
  win.on('close', e => {
    const busy = [...engine.sessions.values()].some(s => ['running', 'asking', 'waiting'].includes(s.state)) || engine.tasks.some(x => x.enabled) || engine.night.d.on || engine.config.phone;
    if (quitting || !busy) { quitting = true; return; }
    e.preventDefault(); win.hide(); makeTray();
    notify(t('Jump Code keeps running'), engine.config.phone ? t('Your phone can still reach this PC. Quit with the icon next to the clock.') : t('Your sessions and scheduled tasks run in the background. Quit with the icon next to the clock.'));
  });
}
function makeTray() {
  if (tray) return;
  tray = new Tray(ICON); tray.setToolTip('Jump Code'); tray.on('click', show);
  tray.setContextMenu(Menu.buildFromTemplate([{ label: t('Open'), click: show }, { label: t('Stop everything'), click: () => engine.stopAll() }, { type: 'separator' }, { label: t('Quit'), click: () => { quitting = true; app.quit(); } }]));
}
function notify(title, body, click) {
  if (!engine.config.notify || !Notification.isSupported()) return;
  const n = new Notification({ title, body: String(body).slice(0, 220), icon: path.join(UI, 'icon.png') }); n.on('click', () => { show(); click?.(); }); n.show();
}

// ---------- Terminal ----------
const terms = new Map();
function openTerm({ cwd, account, cols = 100, rows = 28 }) {
  const pty = require('node-pty'), id = randomUUID().slice(0, 8);
  let file = 'powershell.exe', args = ['-NoLogo'], env = { ...process.env };
  if (account) { const a = engine.account(account); if (a?.provider !== 'opencode') throw new Error('OpenCode only'); const c = cli.findCli('opencode'); file = c.cmd; args = ['auth', 'login']; env = cli.envFor(a); }
  delete env.ELECTRON_RUN_AS_NODE;
  const term = pty.spawn(file, args, { name: 'xterm-256color', cols, rows, cwd: cwd && fs.existsSync(cwd) ? cwd : app.getPath('home'), env });
  terms.set(id, term);
  term.onData(d => emit('term', { id, data: d })); term.onExit(() => { terms.delete(id); emit('term', { id, exit: true }); if (account) engine.refresh(engine.account(account)).catch(() => {}); });
  return id;
}

// ---------- Files (only inside the session folder) ----------
const SKIP = new Set(['node_modules', '.git', 'dist', 'build', '.venv', '__pycache__', '.next', 'target']);
const within = (root, rel) => { const r = path.resolve(root), f = path.resolve(r, rel || '.'); if (f !== r && !f.startsWith(r + path.sep)) throw new Error('Outside of the folder'); return f; };
const IMG = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.bmp': 'image/bmp' };
const MIME = { ...IMG, '.pdf': 'application/pdf', '.txt': 'text/plain', '.md': 'text/markdown' };
function readFile(f) {
  const st = fs.statSync(f), ext = path.extname(f).toLowerCase();
  if (IMG[ext]) return st.size < 12e6 ? { image: `data:${IMG[ext]};base64,${fs.readFileSync(f).toString('base64')}` } : { note: t('The image is too large to preview.') };
  if (st.size > 1.5e6) return { note: t('The file is too large to preview.') };
  const b = fs.readFileSync(f); return b.includes(0) ? { note: t('There is no preview for this file.') } : { text: b.toString('utf8') };
}
function walk(root, max = 4000) {
  const out = [], queue = ['']; const start = Date.now();
  while (queue.length && out.length < max && Date.now() - start < 1500) {
    const d = queue.shift(); let list; try { list = fs.readdirSync(path.join(root, d), { withFileTypes: true }); } catch { continue; }
    for (const e of list) { const rel = d ? d + '/' + e.name : e.name; if (e.isDirectory()) { if (!SKIP.has(e.name) && !e.name.startsWith('.')) queue.push(rel); } else if (e.isFile()) out.push(rel); }
  }
  return out;
}
const cwdOf = sid => engine.get(sid).cwd;

const api = {
  i18n: () => current(),
  state: () => ({ config: engine.config, theme: theme(), accounts: engine.publicAccounts(), sessions: [...engine.sessions.values()], projects: engine.projects, tasks: engine.tasks, plugins: plugins.list(), version: app.getVersion(), user: engine.config.name || require('os').userInfo().username, night: engine.night.d }),
  missed: () => { uiReady = true; return missed.splice(0); },
  config(p) {
    for (const [k, v] of Object.entries(p)) if (k in engine.config || k === 'autostart') engine.config[k] = v;
    if ('theme' in p) win.setTitleBarOverlay({ ...COLORS[theme()], height: 40 });
    if ('autostart' in p) app.setLoginItemSettings({ openAtLogin: !!p.autostart });
    if ('language' in p) setLanguage(p.language);
    if ('phone' in p) p.phone ? phone.start() : phone.stop();
    engine.save('config'); emit('config', { config: engine.config, theme: theme() });
  },
  // Sessions
  create: o => engine.create(o), send: (id, m) => engine.send(id, m), open: id => engine.open(id), update: (id, p) => engine.update(id, p), remove: id => engine.remove(id),
  answer: (sid, aid, a) => engine.answer(sid, aid, a), interrupt: id => engine.interrupt(id), stopAll: () => engine.stopAll(), resume: id => engine.resume(id), unqueue: (id, q) => engine.unqueue(id, q), sendNow: (id, q) => engine.sendNow(id, q),
  rewindPlan: (id, e) => engine.rewindPlan(id, e), rewind: (id, e, paths) => engine.rewind(id, e, paths), rewindUndo: (id, e) => engine.rewindUndo(id, e),
  battle: o => engine.battle.start(o), battlePick: id => engine.battle.pick(id),
  battleOpen: id => { const f = path.join(cwdOf(id), 'index.html'); return shell.openPath(fs.existsSync(f) ? f : cwdOf(id)); },
  nightSave: x => engine.night.save(x), nightRemove: id => engine.night.remove(id), nightOrder: ids => engine.night.order(ids), nightMode: m => engine.night.mode(m), nightClear: () => engine.night.clear(), nightStart: () => engine.night.start(), nightStop: () => engine.night.stop(),
  wrapped: y => engine.wrapped(y || null),
  async saveImage(buf, name) { const r = await dialog.showSaveDialog(win, { defaultPath: path.join(app.getPath('pictures'), path.basename(String(name))), filters: [{ name: 'PNG', extensions: ['png'] }] }); if (r.canceled) return null; fs.writeFileSync(r.filePath, Buffer.from(buf)); return r.filePath; },
  copyImage: buf => clipboard.writeImage(require('electron').nativeImage.createFromBuffer(Buffer.from(buf))),
  protocol: id => engine.protocol(id), search: q => engine.search(String(q || '')),
  // Accounts
  refresh: id => id ? engine.refresh(engine.account(id)).then(() => {}) : Promise.allSettled(engine.accounts.map(a => engine.refresh(a))).then(() => {}),
  updateAccount: (id, p) => engine.updateAccount(id, p), orderAccounts: ids => engine.orderAccounts(ids), removeAccount: id => engine.removeAccount(id),
  login: req => login.start(engine, req, emit, web), loginCode: (id, code) => login.code(id, code), loginCancel: id => login.cancel(id), openPrivate: url => cli.openPrivate(url) || web(url),
  // Plugins
  pluginCatalog: () => plugins.catalog(), pluginPrepare: r => plugins.prepare(r), pluginCancel: token => plugins.cancel(token),
  pluginConfirm: async token => { const id = await plugins.confirm(token); emit('plugins', plugins.list()); return id; },
  pluginToggle: (id, on) => { plugins.toggle(id, on); emit('plugins', plugins.list()); }, pluginRemove: id => { plugins.remove(id); emit('plugins', plugins.list()); },
  pluginScan: async force => { const r = await plugins.importAll({ force }); emit('plugins', plugins.list()); return r; },
  skills: () => require('./skills').list(), skillRead: id => require('./skills').read(id), skillSave: x => { const id = require('./skills').save(x); emit('plugins', plugins.list()); return id; },
  tokens: () => engine.tokenReport(), importChats: () => { engine.config.imports = true; engine.save('config'); return engine.syncChats(); },
  // Projects and tasks
  saveProject: p => engine.saveProject(p), removeProject: id => engine.removeProject(id), saveTask: x => engine.saveTask(x), removeTask: id => engine.removeTask(id), runTask: id => engine.runTask(engine.tasks.find(x => x.id === id)),
  // Jump Code Mobile
  phone: () => phone.info(), phonePair: () => phone.pair(), phoneRemove: id => phone.remove(id),
  // Folders and files
  async pickFolder() {
    const r = await dialog.showOpenDialog(win, { properties: ['openDirectory', 'createDirectory'], title: t('Choose a folder') }); if (r.canceled) return null;
    return api.trust(r.filePaths[0]);
  },
  async trust(f) {
    if (!fs.existsSync(f)) throw new Error(t('The folder no longer exists.'));
    if (!engine.config.trusted.includes(f)) {
      const a = await dialog.showMessageBox(win, { type: 'question', buttons: [t('Trust'), t('Cancel')], cancelId: 1, title: t('Trust this folder?'), message: t('Do you trust the files in this folder?'), detail: f + '\n\n' + t('The AIs can read and change files and run commands here. Projects from others can bring their own settings and hooks.') });
      if (a.response) return null; engine.config.trusted.push(f); engine.save('config');
    }
    return f;
  },
  async pickFiles() { const r = await dialog.showOpenDialog(win, { properties: ['openFile', 'multiSelections'] }); return r.canceled ? [] : r.filePaths.map(f => api.attach(f)); },
  attach: f => ({ name: path.basename(f), path: f, mime: MIME[path.extname(f).toLowerCase()] || 'application/octet-stream' }),
  paste(buf, mime) { const ext = Object.keys(IMG).find(k => IMG[k] === mime) || '.png', f = store.p('workspaces', 'attachments', randomUUID() + ext); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, Buffer.from(buf)); return { name: 'image' + ext, path: f, mime }; },
  thumb: f => IMG[path.extname(f).toLowerCase()] ? readFile(f).image : null,
  files: sid => walk(cwdOf(sid)), folderFiles: dir => engine.config.trusted.includes(dir) ? walk(dir) : [],
  tree: (sid, rel) => { const root = cwdOf(sid); return fs.readdirSync(within(root, rel), { withFileTypes: true }).filter(e => e.name !== '.git').map(e => ({ name: e.name, dir: e.isDirectory() })).sort((a, b) => b.dir - a.dir || a.name.localeCompare(b.name)).slice(0, 1000); },
  read: (sid, rel) => readFile(within(cwdOf(sid), rel)),
  git: sid => git.status(cwdOf(sid)), gitDiff: (sid, f, code) => git.diff(cwdOf(sid), f, code),
  reveal: f => { if (fs.existsSync(f)) shell.showItemInFolder(path.normalize(f)); else throw new Error(t('The file no longer exists.')); },
  revealSession: sid => shell.openPath(cwdOf(sid)), openProtocol: sid => { engine.writeProtocol(engine.get(sid)); shell.showItemInFolder(engine.protocolFile(engine.get(sid))); },
  library: () => [...engine.sessions.values()].flatMap(s => s.files.map(f => ({ path: f, name: path.basename(f), sid: s.id, title: s.title }))).map(x => { try { const st = fs.statSync(x.path); return { ...x, size: st.size, time: st.mtimeMs, image: !!IMG[path.extname(x.path).toLowerCase()] }; } catch { return null; } }).filter(Boolean).sort((a, b) => b.time - a.time).slice(0, 400),
  link: url => web(url), copy: text => clipboard.writeText(String(text)),
  // Terminal
  termOpen: o => openTerm(o), termWrite: (id, d) => terms.get(id)?.write(d), termSize: (id, c, r) => { if (c > 1 && r > 1) terms.get(id)?.resize(c, r); }, termClose: id => { terms.get(id)?.kill(); terms.delete(id); },
  // A picture of the window for the big animations of the effort slider. It never leaves the app.
  snapshot: async () => 'data:image/jpeg;base64,' + (await win.webContents.capturePage()).toJPEG(94).toString('base64'),
  // Windows voice typing (Win+H) writes straight into the active text field
  dictate: () => { spawn('powershell.exe', ['-NoProfile', '-Command', "$k=Add-Type -PassThru -Name K -Namespace J -MemberDefinition '[DllImport(\"user32.dll\")] public static extern void keybd_event(byte v,byte s,uint f,System.UIntPtr e);';$z=[UIntPtr]::Zero;$k::keybd_event(0x5B,0,0,$z);$k::keybd_event(0x48,0,0,$z);$k::keybd_event(0x48,0,2,$z);$k::keybd_event(0x5B,0,2,$z)"], { windowsHide: true, stdio: 'ignore' }); },
};

// Resets that happened before the window was ready, for example overnight
const missed = [];
let uiReady = false;
function wire() {
  engine.on('ui', (type, d) => {
    if (type === 'reset' && (!uiReady || !win || win.isDestroyed() || !win.isVisible())) missed.push(d);
    else emit(type, d);
    const away = !win || win.isDestroyed() || !win.isFocused();
    if (type === 'reset' && away) notify(t`${d.account.name} is back to full!`, d.label.split(' · ').map(x => t(x)).join(' · '));
    if (type === 'switched') { if (away) notify(t('Account switched'), `${d.title}: ${d.from?.name || 'AI'} → ${d.to.name}`); }
    if (type === 'nightDone' && away) notify(t('The night shift is finished'), t`${d.done} of ${d.all} tasks done`, () => emit('page', 'night'));
    if (type === 'ask' && away) notify(t('Jump Code needs you'), `${d.title}: ${d.ask.title || t('Answer a question')}`, () => emit('goto', d.sid));
    if (type === 'finished' && away) notify(d.title, d.state === 'waiting' ? t('All accounts are empty. It continues by itself.') : d.state === 'error' ? t('Something went wrong.') : 'FINISHED', () => emit('goto', d.sid));
    if (type === 'session' || type === 'night') {
      const busy = engine.runs.size > 0 || engine.night.d.on || [...engine.sessions.values()].some(s => s.state === 'waiting');
      if (busy && blocker === null) blocker = powerSaveBlocker.start('prevent-app-suspension');
      if (!busy && blocker !== null) { powerSaveBlocker.stop(blocker); blocker = null; }
    }
  });
}

async function firstStart() {
  const os = require('os'), has = (...x) => fs.existsSync(path.join(os.homedir(), ...x));
  // Use sign-ins that already exist on this PC (the files stay where they are).
  for (const [provider, file] of [['claude', ['.claude', '.credentials.json']], ['codex', ['.codex', 'auth.json']]]) {
    if (engine.accounts.some(a => a.provider === provider && a.dir === null) || engine.config['skip_' + provider] || !has(...file) || !cli.findCli(provider)) continue;
    engine.addAccount({ provider, dir: null }); engine.config['skip_' + provider] = true; engine.save('config');
  }
  await plugins.starter(app.getVersion()); emit('plugins', plugins.list());
  const r = await plugins.importAll();
  if (r.added.length) { emit('plugins', plugins.list()); emit('toast', { level: 'ok', text: t`Added ${r.added.length} plugins from your PC.` }); }
}

app.on('second-instance', show);
app.whenReady().then(() => {
  app.setAppUserModelId('at.jumpingerrr.jumpcode'); Menu.setApplicationMenu(null);
  protocol.handle('jump', req => {
    const u = new URL(req.url), f = path.normalize(path.join(UI, decodeURIComponent(u.pathname)));
    return u.host === 'app' && f.startsWith(UI + path.sep) ? net.fetch(pathToFileURL(f).toString()) : new Response('', { status: 404 });
  });
  const seal = s => { if (!safeStorage.isEncryptionAvailable()) throw new Error(t('Windows encryption is not available.')); return safeStorage.encryptString(s).toString('base64'); };
  engine = new Engine({ seal, open: s => safeStorage.decryptString(Buffer.from(s, 'base64')) });
  phone = new Phone({ engine, api, notify: d => emit('phone', d) }); if (engine.config.phone) phone.start();
  ipcMain.handle('api', async (e, method, args) => {
    if (e.senderFrame !== win?.webContents.mainFrame || !Object.hasOwn(api, method)) return { error: 'Not allowed' };
    try { return { value: await api[method](...(Array.isArray(args) ? args : [])) }; } catch (x) { return { error: x.message || String(x) }; }
  });
  wire(); open(); engine.start(); nativeTheme.on('updated', () => emit('config', { config: engine.config, theme: theme() }));
  globalShortcut.register('Control+Alt+Escape', () => { engine.stopAll(); emit('toast', { level: 'ok', text: t('Everything stopped.') }); });
  win.webContents.once('did-finish-load', () => firstStart().catch(e => emit('toast', { level: 'error', text: 'Plugins: ' + e.message })));
});
app.on('window-all-closed', () => app.quit());
app.on('before-quit', () => { quitting = true; });
app.on('will-quit', () => { globalShortcut.unregisterAll(); for (const x of terms.values()) try { x.kill(); } catch {} phone?.stop(); engine?.stop(); });
