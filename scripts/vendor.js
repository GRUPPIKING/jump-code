// Copies ready-made browser files from node_modules and builds the icon set. Runs before every build.
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..'), nm = (...x) => path.join(root, 'node_modules', ...x), out = path.join(root, 'src', 'ui', 'vendor');
fs.rmSync(out, { recursive: true, force: true }); fs.mkdirSync(out, { recursive: true });
const cp = (from, to) => /\.(m?js|css)$/.test(from) ? fs.writeFileSync(path.join(out, to), fs.readFileSync(from, 'utf8').replace(/\n?\/\/# sourceMappingURL=.*$/gm, '')) : fs.copyFileSync(from, path.join(out, to));
cp(nm('htm/preact/standalone.module.js'), 'preact.js');
cp(nm('marked/lib/marked.esm.js'), 'marked.js');
cp(nm('dompurify/dist/purify.es.mjs'), 'purify.js');
cp(nm('@highlightjs/cdn-assets/es/highlight.min.js'), 'hljs.js');
cp(nm('@xterm/xterm/lib/xterm.mjs'), 'xterm.js'); cp(nm('@xterm/xterm/css/xterm.css'), 'xterm.css'); cp(nm('@xterm/addon-fit/lib/addon-fit.mjs'), 'fit.js');
cp(nm('qrcode-generator/dist/qrcode.mjs'), 'qr.js');
cp(nm('@fontsource-variable/source-serif-4/files/source-serif-4-latin-opsz-normal.woff2'), 'serif.woff2');
const names = `menu panel-left panel-right chevron-left chevron-right chevron-down chevron-up plus search archive library plug ellipsis settings message-circle code arrow-up arrow-right mic square x check pin pin-off pencil trash-2 folder folder-open laptop git-branch file file-text file-code image terminal globe eye list-todo circle circle-check circle-dot loader clock calendar-clock user users key-round lock lock-open refresh-cw download external-link copy square-pen shield shield-check shield-alert hand play zap sparkles brain wrench bot message-circle-question-mark map mouse-pointer-2 monitor triangle-alert info bell volume-2 sun moon party-popper grip-vertical log-in undo-2 paperclip corner-down-left history scroll-text gauge arrow-left-right star package skip-forward infinity book-open snowflake chart-column table-2 upload smartphone flag swords trophy gift`.split(/\s+/);
const icons = {};
for (const n of names) { const f = nm('lucide-static/icons', n + '.svg'); if (!fs.existsSync(f)) { console.error('Missing icon:', n); process.exitCode = 1; continue; } icons[n] = fs.readFileSync(f, 'utf8').replace(/<!--[\s\S]*?-->/g, '').replace(/^[\s\S]*?<svg[^>]*>/, '').replace('</svg>', '').replace(/\s+/g, ' ').trim(); }
fs.writeFileSync(path.join(out, 'licenses.txt'), ['preact', 'htm', 'marked', 'dompurify', '@highlightjs/cdn-assets', '@xterm/xterm', '@xterm/addon-fit', 'lucide-static', '@fontsource-variable/source-serif-4'].map(n => `===== ${n} =====\n${fs.readFileSync(nm(n, 'LICENSE'), 'utf8').trim()}\n`).join('\n')
  // This package ships without a license file, its README and source name the MIT license.
  + `\n===== qrcode-generator =====\nMIT License\n\nCopyright (c) 2009 Kazuhiko Arase\n\n${fs.readFileSync(nm('preact', 'LICENSE'), 'utf8').replace(/^[\s\S]*?(?=Permission is hereby)/, '').trim()}\n`);
fs.writeFileSync(path.join(out, 'icons.js'), 'export default ' + JSON.stringify(icons));
console.log('vendor ok', fs.readdirSync(out).length, 'files');
