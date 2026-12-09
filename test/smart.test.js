const test = require('node:test');
const assert = require('node:assert/strict');
const { splitByItems, whoPaysNext, outstanding, forecastBudget, upiLink, isUpiId } = require('../src/shared/smart.mjs');
const { quickParse, findAmount } = require('../src/shared/quickparse.mjs');
const { settlePlan } = require('../src/balance');

const total = (splits) => splits.reduce((a, s) => a + s.share_cents, 0);

test('itemised bill: each item is shared by who had it, tax follows what you ordered', () => {
  // 1 had the lobster alone, everyone shared fries; 13% tax+service on top
  const r = splitByItems([
    { name: 'Lobster', price_cents: 2000, member_ids: [1] },
    { name: 'Fries', price_cents: 600, member_ids: [1, 2, 3] },
  ], 338);
  assert.equal(r.total, 2938);
  assert.equal(total(r.splits), 2938);
  assert.deepEqual(r.subtotals, { 1: 2200, 2: 200, 3: 200 });
  const by = Object.fromEntries(r.splits.map((s) => [s.member_id, s.share_cents]));
  assert.equal(by[2], by[3]);
  assert.ok(by[1] > 8 * by[2], 'the lobster eater carries most of the tax too');
});

test('itemised bill: a discount is spread the same way and shares still add up', () => {
  for (let seed = 1; seed < 200; seed++) {
    const rnd = (n) => ((seed * 9301 + n * 49297) % 233280) / 233280;
    const items = Array.from({ length: 1 + (seed % 7) }, (_, i) => ({
      name: 'x' + i, price_cents: 1 + Math.floor(rnd(i) * 5000),
      member_ids: [1, 2, 3, 4].filter((_, k) => rnd(i * 10 + k) > 0.4).concat(1 + (i % 4)),
    }));
    const sum = items.reduce((a, it) => a + it.price_cents, 0);
    const extras = Math.floor((rnd(99) - 0.5) * sum * 0.5);
    const r = splitByItems(items, extras);
    assert.equal(total(r.splits), sum + extras);
    assert.ok(r.splits.every((s) => s.share_cents > 0));
  }
  assert.throws(() => splitByItems([{ name: 'a', price_cents: 100, member_ids: [1] }], -100), /discount/);
  assert.throws(() => splitByItems([{ name: 'a', price_cents: 100, member_ids: [] }]), /who had/);
});

test('who pays next: the person most in debt is suggested and it saves a payment', () => {
  const net = { 1: 5000, 2: -3000, 3: -2000 };
  const [best, , worst] = whoPaysNext(net, [1, 2, 3], 3000);
  assert.equal(best.id, 3);
  assert.equal(best.deltaPayments, -1);
  assert.ok(best.outstanding < outstanding(net));
  assert.equal(worst.id, 1, 'the person already owed the most should not pay again');
  // whatever is suggested, the simulated plan is consistent with settlePlan
  assert.equal(best.payments, settlePlan({ 1: 4000, 2: -4000, 3: 0 }).payments.length);
});

test('budget forecast: burn rate, projection, band and status', () => {
  const ex = [
    { amount_cents: 12000, spent_on: '2026-12-01' },
    { amount_cents: 3000, spent_on: '2026-12-02' },
    { amount_cents: 5000, spent_on: '2026-12-04' },
  ];
  const f = forecastBudget(ex, { budget: 40000, start: '2026-12-01', end: '2026-12-10', today: '2026-12-05' });
  assert.equal(f.spent, 20000);
  assert.equal(f.days.length, 5);
  assert.equal(f.projected, f.spent + f.rate * 5);
  assert.ok(f.low <= f.projected && f.projected <= f.high);
  assert.equal(f.status, 'over');
  assert.ok(f.runsOutOn > '2026-12-05' && f.runsOutOn <= '2026-12-10');

  assert.equal(forecastBudget(ex, { budget: 500000, start: '2026-12-01', end: '2026-12-10', today: '2026-12-05' }).status, 'on-track');
  assert.equal(forecastBudget(ex, { today: '2026-12-05' }).status, 'none');
  assert.equal(forecastBudget([], { today: '2026-12-05' }), null);
});

test('UPI links follow the upi://pay format and reject bad IDs', () => {
  assert.equal(
    upiLink({ vpa: 'isha@okaxis', name: 'Isha R', amount_cents: 570000, note: 'Goa Trip' }),
    'upi://pay?pa=isha@okaxis&pn=Isha%20R&am=5700.00&cu=INR&tn=Goa%20Trip',
  );
  assert.ok(isUpiId('rohan.k-1@ybl'));
  assert.ok(!isUpiId('rohan@'));
  assert.ok(!isUpiId('not an id'));
  assert.throws(() => upiLink({ vpa: 'nope', amount_cents: 1 }));
});

test('sentence parser: amounts, payer, who shares, dates and categories', () => {
  const M = ['Aarav', 'Meera', 'Rohan', 'Isha', 'Kabir'].map((name, i) => ({ id: i + 1, name }));
  const p = (s) => quickParse(s, M, { today: '2026-12-09' });

  let d = p('Dinner 2.4k paid by Isha, split with Rohan and Kabir');
  assert.deepEqual([d.description, d.amount_cents, d.paidBy, d.among, d.category], ['Dinner', 240000, 4, [4, 3, 5], 'food']);
  d = p('Rohan paid ₹1,200 for the cab yesterday');
  assert.deepEqual([d.amount_cents, d.paidBy, d.date, d.category, d.among.length], [120000, 3, '2026-12-08', 'travel', 5]);
  d = p('Groceries 850 between Meera and Kabir');
  assert.deepEqual([d.paidBy, d.among], [null, [2, 5]]);
  d = p('Club tickets $96 paid by aarav for everyone except Kabir');
  assert.deepEqual([d.amount_cents, d.paidBy, d.among], [9600, 1, [1, 2, 3, 4]]);
  d = p('Snacks 120 paid by Zoe');
  assert.deepEqual(d.unknown, ['Zoe']);
  assert.equal(findAmount('no numbers here'), null);
});
