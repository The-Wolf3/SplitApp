import { computeShares } from './split.js';

/**
 * An "entry" is either an expense or a payment (settle-up); both share one shape:
 *   { id, kind: 'expense'|'payment', amount, paidBy: {m: cents}, split: {...}, deleted? }
 * A payment from A to B is stored as paidBy {A: x}, split exact {B: x}.
 */
export function entryShares(entry) {
  return computeShares(entry.amount, entry.split);
}

/** Net balance per member: positive = is owed money, negative = owes money. */
export function netBalances(memberIds, entries) {
  const net = Object.fromEntries(memberIds.map((m) => [m, 0]));
  for (const e of entries) {
    if (e.deleted) continue;
    for (const [m, c] of Object.entries(e.paidBy)) net[m] = (net[m] || 0) + c;
    for (const [m, c] of Object.entries(entryShares(e))) net[m] = (net[m] || 0) - c;
  }
  return net;
}

/**
 * Raw who-owes-whom without simplification: for each entry, every participant owes
 * each payer in proportion to what that payer covered. Returns netted pairs
 * [{ from, to, amount }] where from owes to.
 */
export function pairwiseDebts(entries) {
  const owe = new Map(); // "a|b" => cents a owes b (a<b ordering handled at netting)
  const add = (from, to, c) => {
    if (from === to || !c) return;
    const k = `${from}|${to}`;
    owe.set(k, (owe.get(k) || 0) + c);
  };
  for (const e of entries) {
    if (e.deleted) continue;
    const shares = entryShares(e);
    const payers = Object.entries(e.paidBy).filter(([, c]) => c);
    const payTotal = payers.reduce((s, [, c]) => s + c, 0);
    for (const [debtor, share] of Object.entries(shares)) {
      if (payers.length === 1) { add(debtor, payers[0][0], share); continue; }
      // Split this debtor's share across payers proportionally (sum-exact).
      let left = share;
      payers.forEach(([p, c], i) => {
        const part = i === payers.length - 1 ? left : Math.round((share * c) / payTotal);
        left -= part;
        add(debtor, p, part);
      });
    }
  }
  const out = [];
  const seen = new Set();
  for (const [k, c] of owe) {
    const [a, b] = k.split('|');
    const pk = a < b ? `${a}|${b}` : `${b}|${a}`;
    if (seen.has(pk)) continue;
    seen.add(pk);
    const net = c - (owe.get(`${b}|${a}`) || 0);
    if (net > 0) out.push({ from: a, to: b, amount: net });
    else if (net < 0) out.push({ from: b, to: a, amount: -net });
  }
  return out.sort((x, y) => y.amount - x.amount);
}

/**
 * Simplify debts: given net balances, produce a small set of transfers that settles
 * everyone (greedy largest-debtor pays largest-creditor; at most n-1 transfers).
 */
export function simplifyDebts(net) {
  const debtors = [];
  const creditors = [];
  for (const [m, c] of Object.entries(net)) {
    if (c < 0) debtors.push({ m, c: -c });
    else if (c > 0) creditors.push({ m, c });
  }
  const byAmt = (a, b) => b.c - a.c || (a.m < b.m ? -1 : 1);
  const out = [];
  while (debtors.length && creditors.length) {
    debtors.sort(byAmt);
    creditors.sort(byAmt);
    const d = debtors[0];
    const cr = creditors[0];
    const x = Math.min(d.c, cr.c);
    out.push({ from: d.m, to: cr.m, amount: x });
    d.c -= x;
    cr.c -= x;
    if (!d.c) debtors.shift();
    if (!cr.c) creditors.shift();
  }
  return out;
}

/** Total each member spent (their share of expenses, excluding payments). */
export function spendingByMember(entries) {
  const out = {};
  for (const e of entries) {
    if (e.deleted || e.kind === 'payment') continue;
    for (const [m, c] of Object.entries(entryShares(e))) out[m] = (out[m] || 0) + c;
  }
  return out;
}

export function makePayment({ from, to, amount, date, note }) {
  return {
    kind: 'payment',
    description: note || 'Payment',
    amount,
    date,
    paidBy: { [from]: amount },
    split: { type: 'exact', values: { [to]: amount } },
  };
}
