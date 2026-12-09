// Pure money logic. All amounts are integer cents (minor units) to avoid float drift.

/** Distribute `total` cents across keys proportionally to `weights`, fixing rounding
 *  with the largest-remainder method so the parts always sum exactly to `total`. */
export function distribute(total, weights) {
  const keys = Object.keys(weights).filter((k) => weights[k] > 0);
  if (keys.length === 0) return {};
  const sumW = keys.reduce((s, k) => s + weights[k], 0);
  const sign = total < 0 ? -1 : 1;
  const abs = Math.abs(total);
  const raw = keys.map((k) => ({ k, exact: (abs * weights[k]) / sumW }));
  const out = {};
  let assigned = 0;
  for (const r of raw) {
    out[r.k] = Math.floor(r.exact);
    assigned += out[r.k];
  }
  // Hand out leftover cents to the largest fractional remainders (ties: stable key order).
  raw
    .map((r, i) => ({ ...r, frac: r.exact - Math.floor(r.exact), i }))
    .sort((a, b) => b.frac - a.frac || a.i - b.i)
    .slice(0, abs - assigned)
    .forEach((r) => (out[r.k] += 1));
  if (sign < 0) for (const k of keys) out[k] = -out[k];
  return out;
}

export const SPLIT_TYPES = ['equal', 'exact', 'percent', 'shares'];

/**
 * Turn a split definition into the cents each member owes.
 * split = { type, values: { memberId: number } }
 *   equal:   values[m] truthy => included
 *   exact:   values[m] = cents owed
 *   percent: values[m] = percentage (must total 100)
 *   shares:  values[m] = share weight (e.g. 1, 2, 0.5)
 * Throws an Error with a user-readable message when the split doesn't add up.
 */
export function computeShares(amount, split) {
  const values = split?.values || {};
  switch (split?.type) {
    case 'equal': {
      const w = {};
      for (const [m, v] of Object.entries(values)) if (v) w[m] = 1;
      if (!Object.keys(w).length) throw new Error('Pick at least one person to split with.');
      return distribute(amount, w);
    }
    case 'exact': {
      const out = {};
      let sum = 0;
      for (const [m, v] of Object.entries(values)) {
        const c = Math.round(Number(v) || 0);
        if (c) { out[m] = c; sum += c; }
      }
      if (sum !== amount) throw new Error(`Amounts add up to ${fmtPlain(sum)}, not ${fmtPlain(amount)}.`);
      return out;
    }
    case 'percent': {
      const w = {};
      let sum = 0;
      for (const [m, v] of Object.entries(values)) {
        const p = Number(v) || 0;
        if (p < 0) throw new Error('Percentages can’t be negative.');
        if (p) { w[m] = p; sum += p; }
      }
      if (Math.abs(sum - 100) > 1e-6) throw new Error(`Percentages add up to ${round2(sum)}%, not 100%.`);
      return distribute(amount, w);
    }
    case 'shares': {
      const w = {};
      for (const [m, v] of Object.entries(values)) {
        const s = Number(v) || 0;
        if (s < 0) throw new Error('Shares can’t be negative.');
        if (s) w[m] = s;
      }
      if (!Object.keys(w).length) throw new Error('Give at least one person a share.');
      return distribute(amount, w);
    }
    default:
      throw new Error(`Unknown split type: ${split?.type}`);
  }
}

/** Who paid what. Accepts { memberId: cents } and validates against the total. */
export function validatePaidBy(amount, paidBy) {
  const sum = Object.values(paidBy || {}).reduce((s, v) => s + Math.round(v), 0);
  if (!Object.keys(paidBy || {}).length) throw new Error('Say who paid.');
  if (sum !== amount) throw new Error(`Payments add up to ${fmtPlain(sum)}, not ${fmtPlain(amount)}.`);
  return paidBy;
}

function round2(n) { return Math.round(n * 100) / 100; }
function fmtPlain(c) { return (c / 100).toFixed(2); }
