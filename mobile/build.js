// Puts the web part of the phone app together: the interface of the desktop app (src/ui) plus mobile/app. Run "npm run vendor" in the main folder first.
import fs from 'node:fs'; import path from 'node:path';
const here = import.meta.dirname, ui = path.join(here, '..', 'src', 'ui'), www = path.join(here, 'www'), to = (...x) => path.join(www, ...x);
if (!fs.existsSync(path.join(ui, 'vendor', 'icons.js'))) throw new Error('Run "npm install" and "npm run vendor" in the main folder first.');
fs.rmSync(www, { recursive: true, force: true });
fs.cpSync(ui, www, { recursive: true, filter: f => !/index\.html$|\.ico$|xterm\.(js|css)$|fit\.js$/.test(f) });
fs.cpSync(path.join(here, 'app'), www, { recursive: true });
fs.mkdirSync(to('locales')); fs.copyFileSync(path.join(here, '..', 'src', 'locales', 'de.json'), to('locales', 'de.json'));
// The phone has no terminal, so the library for it stays out.
fs.writeFileSync(to('vendor', 'xterm.js'), 'export class Terminal {}'); fs.writeFileSync(to('vendor', 'fit.js'), 'export class FitAddon {}');
const jsqr = path.join(here, 'node_modules', 'jsqr');
fs.writeFileSync(to('vendor', 'jsqr.js'), `const module = { exports: {} }, exports = module.exports;\n${fs.readFileSync(path.join(jsqr, 'dist', 'jsQR.js'), 'utf8')}\nexport default module.exports.default || module.exports;\n`);
fs.appendFileSync(to('vendor', 'licenses.txt'), ['jsqr', '@capacitor/core', '@capacitor/android', '@capacitor/app'].map(n => `\n===== ${n} =====\n${fs.readFileSync(path.join(here, 'node_modules', n, 'LICENSE'), 'utf8').trim()}\n`).join(''));
console.log('www ok', fs.readdirSync(www).length, 'entries');
