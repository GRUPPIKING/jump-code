// Cases in which going back could hurt files of the user. Each one went wrong once.
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path'), { execFileSync, spawn } = require('child_process');
const HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'jump-r-')); process.env.JUMPCODE_HOME = HOME;
const rw = require('../src/main/rewind'), sleep = ms => new Promise(r => setTimeout(r, ms));
let n = 0; const world = files => { const d = path.join(HOME, 'w' + ++n), f = p => path.join(d, p); fs.mkdirSync(d); const w = { d, id: rw.idOf(d), put: (p, v) => { fs.mkdirSync(path.dirname(f(p)), { recursive: true }); fs.writeFileSync(f(p), v); }, get: p => { try { return fs.readFileSync(f(p), 'utf8'); } catch { return null; } }, rm: p => fs.rmSync(f(p), { recursive: true }), f, snap: () => rw.snapshot(w.id, d) }; for (const [p, v] of Object.entries(files)) w.put(p, v); return w; };
/** One turn of the AI, then the user does something, then everything that can be selected goes back. */
async function round(files, ai, user = () => {}, edited = []) {
  const w = world(files), b = await w.snap(), t = Date.now(); await sleep(15); await ai(w); const a = await w.snap(); await user(w);
  const p = await rw.plan(w.id, w.d, [{ b, a, t }], new Set(edited)), state = Object.fromEntries(p.files.map(f => [f.path, f.state])), r = await rw.go(w.id, w.d, b, p.files.filter(f => f.state !== 'mine').map(f => f.path)); return { w, state, r, b };
}
const git = (d, ...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd: d, stdio: 'pipe' });

test('a new file of the user at the place of a deleted, ignored one stays', async () => {
  const { w, state } = await round({ 'cfg.json': 'old', 'a.txt': '1' }, w => { w.rm('cfg.json'); w.put('.gitignore', 'cfg.json'); }, w => w.put('cfg.json', 'mine'), ['cfg.json']);
  assert.equal(w.get('cfg.json'), 'mine'); assert.equal(state['cfg.json'], 'mine');
});
test('file and folder with the same name: nothing of the user disappears', async () => {
  const one = await round({ data: 'file' }, w => { w.rm('data'); w.put('data/x.txt', 'ai'); }, w => w.put('data/mine.txt', 'me')); assert.equal(one.w.get('data/mine.txt'), 'me'); assert.ok(one.r.failed.includes('data'));
  const two = await round({ target: 'file' }, w => w.rm('target'), w => w.put('target/debug/mine.db', 'me')); assert.equal(two.w.get('target/debug/mine.db'), 'me');
  const three = await round({ 'lib/a.txt': '1' }, w => w.rm('lib'), w => w.put('lib', 'me')); assert.equal(three.w.get('lib'), 'me');
  const four = await round({ data: 'file' }, w => { w.rm('data'); w.put('data/x.txt', 'ai'); }); assert.equal(four.w.get('data'), 'file', 'without files of the user it goes back');
});
test('names that only differ in upper and lower case', async () => {
  const { w } = await round({ 'Readme.md': 'old' }, w => w.rm('Readme.md'), w => w.put('README.md', 'mine'), ['readme.md']); assert.equal(w.get('README.md'), 'mine');
});
test('projects with a Git of their own inside the folder are never touched', async () => {
  const w0 = { 'app/x.txt': '1', 'a.txt': '1' }, { w } = await round(w0, w => { w.put('a.txt', '2'); w.put('new/main.rs', 'x'); git(w.f('new').replace(/new$/, 'new'), 'init', '-q'); git(w.f('app'), 'init', '-q'); git(w.f('app'), 'add', '.'); git(w.f('app'), 'commit', '-qm', 'x'); w.put('app/x.txt', 'mine'); });
  assert.deepEqual([w.get('a.txt'), w.get('app/x.txt'), w.get('new/main.rs')], ['1', 'mine', 'x']);
});
test('a name Git cannot read, a leftover lock and a locked file do not break it', async () => {
  const w = world({ 'a.txt': '1', 'b.txt': '1' }); fs.writeFileSync('\\\\?\\' + w.f('nul'), 'x'); const b = await w.snap(), t = Date.now(); w.put('a.txt', '2'); w.put('b.txt', '2'); fs.writeFileSync(path.join(HOME, 'rewind', w.id, 'index.lock'), ''); const a = await w.snap(); assert.notEqual(a, b);
  const lock = spawn('powershell', ['-NoProfile', '-Command', `$f=[IO.File]::Open('${w.f('a.txt')}','Open','Read','Read');'ok';Start-Sleep 60`]); await new Promise(r => lock.stdout.once('data', r));
  const r = await rw.go(w.id, w.d, b, ['a.txt', 'b.txt']); assert.deepEqual([r.moved, r.failed, w.get('a.txt'), w.get('b.txt')], [['b.txt'], ['a.txt'], '2', '1']); lock.kill(); await new Promise(r => lock.once('close', r));
  assert.ok((await rw.plan(w.id, w.d, [{ b, a, t }], new Set())).files.every(f => f.path !== 'nul')); fs.rmSync('\\\\?\\' + w.f('nul'));
});
test('a folder the AI renamed comes back under its old name only', async () => {
  const { w, state } = await round({ 'src/a.txt': 'aaa', 'src/b.txt': 'bbb' }, w => fs.renameSync(w.f('src'), w.f('lib'))); assert.equal(state['lib/a.txt'], 'unsure'); assert.deepEqual([w.get('src/a.txt'), w.get('lib/a.txt')], ['aaa', null]);
});
test('battle: ignored files, nested projects and a new project inside the copy', async () => {
  const w = world({ '.env': 'KEY', 'a.txt': '1', 'sub/u.txt': 'u', 'app/index.html': 'mine' }); git(w.f('app'), 'init', '-q'); const base = await w.snap(), side = path.join(HOME, 'side'); await rw.copy(w.id, w.d, base, side); const s = (p, v) => { fs.mkdirSync(path.dirname(path.join(side, p)), { recursive: true }); fs.writeFileSync(path.join(side, p), v); };
  s('.gitignore', '.env'); s('a.txt', '2'); s('app/index.html', 'ai'); s('tool/main.rs', 'x'); for (const d of ['tool', 'sub']) { git(path.join(side, d), 'init', '-q'); git(path.join(side, d), 'add', '.'); git(path.join(side, d), 'commit', '-qm', 'x'); }
  const r = await rw.merge(w.id, w.d, base, side, 'index-side'); assert.deepEqual([w.get('.env'), w.get('a.txt'), w.get('sub/u.txt'), w.get('app/index.html'), w.get('tool/main.rs')], ['KEY', '2', 'u', 'mine', 'x']); assert.deepEqual(r.failed, ['app/index.html']);
});
test('what is saved while files go back stays', async () => {
  const files = Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`f/${i}.txt`, 'old ' + i])), w = world(files), b = await w.snap(); for (let i = 0; i < 40; i++) { w.put(`f/${i}.txt`, 'ai ' + i); w.put(`n/${i}.txt`, 'new ' + i); } await w.snap();
  const out = path.join(HOME, 'rewind', w.id, 'out'), job = rw.go(w.id, w.d, b, Array.from({ length: 40 }, (_, i) => [`f/${i}.txt`, `n/${i}.txt`]).flat()); let over = false; job.finally(() => { over = true; }); while (!over && !fs.existsSync(out)) await new Promise(r => setImmediate(r)); w.put('f/39.txt', 'me'); w.put('n/39.txt', 'me');
  const r = await job; assert.deepEqual([w.get('f/39.txt'), w.get('n/39.txt'), w.get('f/0.txt'), w.get('n/0.txt')], ['me', 'me', 'old 0', null]); assert.deepEqual(r.failed.sort(), ['f/39.txt', 'n/39.txt']);
  await rw.undo(w.id, w.d, { ...r, paths: r.moved }); assert.deepEqual([w.get('f/0.txt'), w.get('n/0.txt'), w.get('f/39.txt')], ['ai 0', 'new 0', 'me']);
});
test('going back over the size limit still can be undone', async () => {
  const w = world({ 'keep.txt': '1' }), part = k => { for (let i = 0; i < 2; i++) fs.writeFileSync(w.f(k + i), Buffer.alloc(105e6, k + i)); }; part('a'); await w.snap(); part('b'); const b = await w.snap(); for (const k of ['a0', 'a1', 'b0', 'b1']) w.rm(k); w.put('keep.txt', '2'); await w.snap();
  const r = await rw.go(w.id, w.d, b, ['a0', 'a1', 'b0', 'b1', 'keep.txt']); assert.equal(r.moved.length, 5); await w.snap(); await rw.undo(w.id, w.d, { ...r, paths: r.moved }); assert.deepEqual([w.get('keep.txt'), fs.existsSync(w.f('a0'))], ['2', false]);
});
test('a file that came back incomplete is not used', async () => {
  const w = world({ 'a.txt': 'old' }), b = await w.snap(); w.put('a.txt', 'new'); await w.snap(); const copy = fs.copyFileSync, read = fs.createReadStream, cut = f => path.join(HOME, 'rewind', w.id, 'out', 'a.txt') === f && fs.writeFileSync(f, 'o');
  fs.createReadStream = (f, ...x) => { cut(f); return read(f, ...x); }; const r = await rw.go(w.id, w.d, b, ['a.txt']).finally(() => { fs.createReadStream = read; }); assert.deepEqual([r.failed, w.get('a.txt'), copy === fs.copyFileSync], [['a.txt'], 'new', true]);
});
test('umlauts in names that only differ in upper and lower case', async () => {
  const same = await round({ 'Übung.md': 'x' }, w => fs.renameSync(w.f('Übung.md'), w.f('übung.md'))); assert.equal(same.w.get('Übung.md'), 'x'); assert.deepEqual(fs.readdirSync(same.w.d), ['Übung.md']);
  const other = await round({ 'Übung.md': 'old' }, w => { fs.renameSync(w.f('Übung.md'), w.f('übung.md')); w.put('übung.md', 'new'); }); assert.ok(['old', 'new'].includes(other.w.get('Übung.md')));
});
test('an ignored file the user made between two messages stays', async () => {
  const w = world({ '.gitignore': '.env', 'a.txt': '1' }), s1 = { b: await w.snap(), t: Date.now() }; await sleep(15); w.put('a.txt', '2'); s1.a = await w.snap(); w.put('.env', 'KEY'); await sleep(30); const s2 = { b: await w.snap(), t: Date.now() }; await sleep(15); w.put('.gitignore', ''); s2.a = await w.snap();
  const p = await rw.plan(w.id, w.d, [s1, s2], new Set()); assert.equal(p.files.find(f => f.path === '.env').state, 'mine');
});
test('empty folders, links and a store that was renewed', async () => {
  const one = await round({ data: 'file' }, w => w.rm('data'), w => { fs.mkdirSync(w.f('data/a/deep'), { recursive: true }); w.put('data/z.txt', 'me'); }), r = await rw.go(one.w.id, one.w.d, one.b, ['data']); assert.deepEqual(r.failed, ['data']); assert.ok(fs.existsSync(one.w.f('data/a/deep')));
  const w = world({ 'real.txt': 'x' }); let link = true; try { fs.symlinkSync('real.txt', w.f('ln'), 'file'); } catch { link = false; } // needs the developer mode of Windows
  if (link) { const b = await w.snap(); fs.unlinkSync(w.f('ln')); assert.deepEqual((await rw.go(w.id, w.d, b, ['ln'])).failed, ['ln']); assert.equal(w.get('ln'), null); }
  const b = await w.snap(), t = Date.now(); rw.drop(w.id); w.put('real.txt', 'y'); await w.snap(); w.put('real.txt', 'z'); await assert.rejects(rw.plan(w.id, w.d, [{ b: b.replace(/^./, c => c === 'a' ? 'b' : 'a'), a: null, t }], new Set()), /no longer there/);
});
test('battle: a project whose Git lies somewhere else', async () => {
  const w = world({ 'a.txt': '1' }), base = await w.snap(), side = path.join(HOME, 'side2'); await rw.copy(w.id, w.d, base, side); fs.mkdirSync(path.join(side, 'tool')); fs.writeFileSync(path.join(side, 'tool/main.rs'), 'x'); git(path.join(side, 'tool'), 'init', '-q', '--separate-git-dir', path.join(HOME, 'far')); git(path.join(side, 'tool'), 'add', '.'); git(path.join(side, 'tool'), 'commit', '-qm', 'x');
  await rw.merge(w.id, w.d, base, side, 'index-side2'); assert.equal(w.get('tool/main.rs'), 'x');
});
test.after(async () => { await fs.promises.rm(HOME, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }).catch(() => {}); });
