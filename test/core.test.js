import test from 'node:test';
import assert from 'node:assert/strict';
import { distribute, computeShares, validatePaidBy } from '../src/core/split.js';
import { netBalances, simplifyDebts, pairwiseDebts, makePayment, spendingByMember } from '../src/core/balances.js';
import { parseAmount } from '../src/core/money.js';

const sum = (o) => Object.values(o).reduce((a, b) => a + b, 0);

test('distribute is sum-exact with leftover cents', () => {
  const r = distribute(1000, { a: 1, b: 1, c: 1 });
  assert.equal(sum(r), 1000);
  assert.deepEqual(Object.values(r).sort(), [333, 333, 334]);
  assert.equal(sum(distribute(1, { a: 1, b: 1 })), 1);
  assert.equal(sum(distribute(-1001, { a: 1, b: 2 })), -1001);
});

test('equal split only includes checked members', () => {
  const r = computeShares(900, { type: 'equal', values: { a: true, b: true, c: false } });
  assert.deepEqual(r, { a: 450, b: 450 });
});

test('exact split must match total', () => {
  assert.deepEqual(computeShares(1000, { type: 'exact', values: { a: 300, b: 700 } }), { a: 300, b: 700 });
  assert.throws(() => computeShares(1000, { type: 'exact', values: { a: 300 } }), /add up/);
});

test('percent split must total 100', () => {
  const r = computeShares(1001, { type: 'percent', values: { a: 50, b: 25, c: 25 } });
  assert.equal(sum(r), 1001);
  assert.throws(() => computeShares(100, { type: 'percent', values: { a: 50 } }), /100%/);
});

test('shares split weights', () => {
  assert.deepEqual(computeShares(3000, { type: 'shares', values: { a: 2, b: 1 } }), { a: 2000, b: 1000 });
});

test('paidBy must match total', () => {
  assert.throws(() => validatePaidBy(100, { a: 50 }));
  assert.ok(validatePaidBy(100, { a: 50, b: 50 }));
});

const eq = (amount, paidBy, ms) => ({
  kind: 'expense', amount, paidBy,
  split: { type: 'equal', values: Object.fromEntries(ms.map((m) => [m, true])) },
});

test('net balances, simplification and settle-up', () => {
  const entries = [
    eq(3000, { a: 3000 }, ['a', 'b', 'c']), // b,c owe a 10 each
    eq(6000, { b: 6000 }, ['a', 'b', 'c']), // a,c owe b 20 each
    eq(1500, { c: 1500 }, ['a', 'c']),      // a owes c 7.50
  ];
  const net = netBalances(['a', 'b', 'c'], entries);
  assert.deepEqual(net, { a: -750, b: 3000, c: -2250 });
  assert.equal(sum(net), 0);
  const tx = simplifyDebts(net);
  assert.deepEqual(tx, [{ from: 'c', to: 'b', amount: 2250 }, { from: 'a', to: 'b', amount: 750 }]);
  // apply settle-ups → everyone at zero
  const settled = [...entries, ...tx.map((t) => makePayment(t))];
  assert.deepEqual(netBalances(['a', 'b', 'c'], settled), { a: 0, b: 0, c: 0 });
  assert.deepEqual(spendingByMember(settled), { a: 3750, b: 3000, c: 3750 });
});

test('simplify reduces chained debts', () => {
  // a owes b 10, b owes c 10  =>  a pays c 10 directly
  const entries = [eq(1000, { b: 1000 }, ['a']), eq(1000, { c: 1000 }, ['b'])];
  const net = netBalances(['a', 'b', 'c'], entries);
  assert.deepEqual(simplifyDebts(net), [{ from: 'a', to: 'c', amount: 1000 }]);
  assert.equal(pairwiseDebts(entries).length, 2);
});

test('pairwise nets opposite debts and handles multiple payers', () => {
  const entries = [eq(1000, { a: 1000 }, ['b']), eq(400, { b: 400 }, ['a'])];
  assert.deepEqual(pairwiseDebts(entries), [{ from: 'b', to: 'a', amount: 600 }]);
  const multi = [eq(900, { a: 600, b: 300 }, ['a', 'b', 'c'])];
  const pw = pairwiseDebts(multi);
  const net = netBalances(['a', 'b', 'c'], multi);
  // c's 300 share goes 200 to a and 100 to b; b also owes a... consistency check via net
  const fromPw = { a: 0, b: 0, c: 0 };
  for (const d of pw) { fromPw[d.from] -= d.amount; fromPw[d.to] += d.amount; }
  assert.deepEqual(fromPw, net);
});

test('deleted entries are ignored', () => {
  const e = { ...eq(1000, { a: 1000 }, ['a', 'b']), deleted: true };
  assert.deepEqual(netBalances(['a', 'b'], [e]), { a: 0, b: 0 });
});

test('parseAmount', () => {
  assert.equal(parseAmount('12'), 1200);
  assert.equal(parseAmount('12.5'), 1250);
  assert.equal(parseAmount('$1,234.56'), 123456);
  assert.equal(parseAmount('0.07'), 7);
  assert.ok(Number.isNaN(parseAmount('abc')));
  assert.ok(Number.isNaN(parseAmount('1.234')));
});
