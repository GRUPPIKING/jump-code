// Which season decorates the chat. Easter is calculated, everything else is a fixed date.
export function easter(y) { const a = y % 19, b = y / 100 | 0, c = y % 100, d = b >> 2, e = b % 4, g = (8 * b + 13) / 25 | 0, h = (19 * a + b - d - g + 15) % 30, i = c >> 2, k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = (a + 11 * h + 19 * l) / 433 | 0, mo = (h + l - 7 * m + 90) / 25 | 0; return new Date(y, mo - 1, (h + l - 7 * m + 33 * mo + 19) % 32); }
export function seasonOf(d = new Date()) {
  const m = d.getMonth() + 1, x = d.getDate(), e = Math.round((new Date(d.getFullYear(), m - 1, x) - easter(d.getFullYear())) / 864e5);
  if ((m === 12 && x >= 27) || (m === 1 && x <= 3)) return 'newyear';
  if (m === 12) return 'christmas'; if (m === 2 && x === 14) return 'valentine'; if (e >= -10 && e <= 1) return 'easter';
  if ((m === 10 && x >= 24) || (m === 11 && x === 1)) return 'halloween';
  return m <= 2 ? 'winter' : m <= 5 ? 'spring' : m <= 8 ? 'summer' : 'autumn';
}
