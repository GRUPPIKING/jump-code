// Same rules as src/main/i18n.js. Text written directly in html`` templates is translated by localize(),
// strings inside JavaScript expressions use t().
export const { lang, dict } = await window.jump.call('i18n');
export const locale = { en: 'en-GB', de: 'de-DE', pt: 'pt-BR' }[lang] || lang;
export function t(s, ...v) {
  if (typeof s === 'string') return dict[s] ?? s;
  const key = s.reduce((a, x, i) => a + `{${i - 1}}` + x);
  return (dict[key] ?? key).replace(/\{(\d+)\}/g, (_, i) => v[i]);
}
const cache = new Map(), swap = s => { const k = s.trim(); return k && dict[k] ? s.replace(k, () => dict[k]) : s; };
/** Translates only the fixed parts of a template, so messages and file names are never touched. */
export function localize(strings) {
  if (lang === 'en') return strings;
  if (!cache.has(strings)) cache.set(strings, strings.map(s => s
    .replace(/(^|>)([^<>]+)(?=<|$)/g, (_, a, x) => a + swap(x))
    .replace(/([\w-]+)="([^"]+)"/g, (m, k, x) => /^(class|n|type|role|p|k|page|id)$/.test(k) ? m : `${k}="${swap(x)}"`)));
  return cache.get(strings);
}
