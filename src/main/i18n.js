'use strict';
// English is the source language. Other languages live in src/locales/<code>.json as { "English text": "translation" }.
const fs = require('fs'), path = require('path');
const DIR = path.join(__dirname, '..', 'locales');
let lang = 'en', dict = {};
function setLanguage(l) {
  lang = /^[a-z]{2}$/.test(l || '') ? l : 'en'; dict = {};
  if (lang !== 'en') try { dict = JSON.parse(fs.readFileSync(path.join(DIR, lang + '.json'), 'utf8')); } catch { lang = 'en'; }
}
/** t('Text') or t`Hello ${name}`, which looks up "Hello {0}". */
function t(s, ...v) {
  if (typeof s === 'string') return dict[s] ?? s;
  const key = s.reduce((a, x, i) => a + `{${i - 1}}` + x);
  return (dict[key] ?? key).replace(/\{(\d+)\}/g, (_, i) => v[i]);
}
module.exports = { t, setLanguage, current: () => ({ lang, dict }) };
