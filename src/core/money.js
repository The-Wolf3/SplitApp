/** Parse a user-typed amount ("12", "12.5", "1,234.56") into integer cents, or NaN. */
export function parseAmount(str) {
  if (typeof str === 'number') return Math.round(str * 100);
  const s = String(str || '').trim().replace(/[\s,]/g, '').replace(/^[^\d.-]+/, '');
  if (!/^-?\d*(\.\d{0,2})?$/.test(s) || s === '' || s === '.' || s === '-') return NaN;
  const neg = s.startsWith('-');
  const [i, f = ''] = s.replace('-', '').split('.');
  const cents = Number(i || 0) * 100 + Number((f + '00').slice(0, 2));
  return neg ? -cents : cents;
}

const fmtCache = new Map();
export function formatMoney(cents, currency = 'USD') {
  if (!fmtCache.has(currency)) {
    let f;
    try { f = new Intl.NumberFormat(undefined, { style: 'currency', currency }); }
    catch { f = new Intl.NumberFormat(undefined, { style: 'currency', currency: 'USD' }); }
    fmtCache.set(currency, f);
  }
  return fmtCache.get(currency).format(cents / 100);
}

export const toInput = (cents) => (cents / 100).toFixed(2);
