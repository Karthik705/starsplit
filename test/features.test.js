// API tests for itemised bills, foreign currency, budgets, UPI IDs and the AI assists.
// Gemini and the exchange-rate service are replaced with fakes, so this runs offline.
const os = require('os');
const path = require('path');
const fs = require('fs');
process.env.NODE_ENV = 'test';
process.env.GEMINI_API_KEY = 'test-key';
process.env.DB_FILE = path.join(os.tmpdir(), `starsplit-feat-${process.pid}.db`);
const test = require('node:test');
const assert = require('node:assert/strict');
const ai = require('../src/ai');
const fx = require('../src/fx');
const app = require('../src/app');

let geminiReply = null;
const geminiCalls = [];
ai.callGemini = async (parts) => { geminiCalls.push(parts); if (geminiReply instanceof Error) throw geminiReply; return geminiReply; };
fx.fetchRate = async (from, to) => ({ 'USD>INR': 83.5, 'EUR>INR': 90 })[`${from}>${to}`];

let base, server, cookie = '', code, ids;
const call = async (p, method = 'GET', body) => {
  const res = await fetch(base + p, { method, headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) }, body: body && JSON.stringify(body) });
  const set = res.headers.get('set-cookie');
  if (set) cookie = set.split(';')[0];
  return { status: res.status, data: await res.json() };
};

test.before(async () => {
  server = app.listen(0);
  base = `http://localhost:${server.address().port}/api`;
  await call('/auth/signup', 'POST', { name: 'Tess', email: 'tess@example.com', password: 'long enough' });
  code = (await call('/groups', 'POST', { name: 'Feat', currency: 'INR', members: ['Ana', 'Ben', 'Cy'] })).data.code;
  ids = (await call('/groups/' + code)).data.members.map((m) => m.id);
});
test.after(() => {
  server.close();
  for (const f of fs.readdirSync(os.tmpdir()).filter((f) => f.startsWith(`starsplit-feat-${process.pid}`))) { try { fs.rmSync(path.join(os.tmpdir(), f), { force: true }); } catch { /* open on Windows */ } }
});

test('an itemised bill is split per item on the server, with tax shared by what you ordered', async () => {
  const [a, b, c] = ids;
  const r = await call(`/groups/${code}/expenses`, 'POST', {
    description: 'Shack dinner', paidBy: a, category: 'food', splitType: 'items',
    items: [{ name: 'Lobster', price: 20, members: [a] }, { name: 'Fries', price: 6, members: [a, b, c] }],
    extras: 3.38,
  });
  assert.equal(r.status, 201);
  const e = r.data.expenses.find((x) => x.description === 'Shack dinner');
  assert.equal(e.amount_cents, 2938);
  assert.equal(e.splits.reduce((s, x) => s + x.share_cents, 0), 2938);
  assert.equal(e.details.items.length, 2);
  assert.equal(e.details.extras_cents, 338);
  // the client can't sneak a different total in: it is always recomputed from the items
  const bad = await call(`/groups/${code}/expenses`, 'POST', { description: 'x', paidBy: a, splitType: 'items', items: [{ name: 'a', price: 5, members: [] }] });
  assert.equal(bad.status, 400);
});

test('an expense in another currency is converted at that day’s rate and still adds up', async () => {
  const [a, b] = ids;
  const r = await call(`/groups/${code}/expenses`, 'POST', {
    description: 'Duty free', amount: 10, currency: 'USD', paidBy: b, splitType: 'exact', split: { [a]: 3.33, [b]: 6.67 }, date: '2026-11-02',
  });
  assert.equal(r.status, 201);
  const e = r.data.expenses.find((x) => x.description === 'Duty free');
  assert.equal(e.amount_cents, 83500);
  assert.deepEqual(e.details.fx, { currency: 'USD', amount_cents: 1000, rate: 83.5 });
  assert.equal(e.splits.reduce((s, x) => s + x.share_cents, 0), 83500);
  assert.equal((await call(`/groups/${code}/expenses`, 'POST', { description: 'x', amount: 1, currency: 'XYZ', paidBy: a, splitAmong: [a] })).status, 400);
});

test('trip budget and dates can be set and cleared', async () => {
  let r = await call(`/groups/${code}`, 'PATCH', { budget: 50000, start_on: '2026-11-01', end_on: '2026-11-10' });
  assert.equal(r.status, 200);
  assert.deepEqual([r.data.group.budget_cents, r.data.group.start_on, r.data.group.end_on], [5000000, '2026-11-01', '2026-11-10']);
  assert.equal(r.data.group.name, 'Feat', 'a partial update leaves the name alone');
  assert.equal((await call(`/groups/${code}`, 'PATCH', { end_on: '2026-10-01' })).status, 400);
  r = await call(`/groups/${code}`, 'PATCH', { budget: '' });
  assert.equal(r.data.group.budget_cents, 0);
});

test('people can save a UPI ID, and bad ones are refused', async () => {
  const [a] = ids;
  assert.equal((await call(`/groups/${code}/members/${a}`, 'PATCH', { upi: 'not-an-id' })).status, 400);
  const r = await call(`/groups/${code}/members/${a}`, 'PATCH', { upi: 'Ana.K@okaxis' });
  assert.equal(r.status, 200);
  const m = r.data.members.find((x) => x.id === a);
  assert.deepEqual([m.name, m.upi], ['Ana', 'ana.k@okaxis']);
});

test('sentence parsing: Gemini proposes, the server checks names, rules are the fallback', async () => {
  const [a, b, c] = ids;
  geminiReply = { description: 'Pizza night', amount: 1250, payer: 'ben', participants: ['Ana', 'Ben', 'Zed'], category: 'food', days_ago: 1 };
  let r = await call(`/groups/${code}/parse`, 'POST', { text: 'pizza 1250 ben paid, me ana and zed', today: '2026-12-09' });
  assert.equal(r.data.source, 'gemini');
  assert.deepEqual([r.data.draft.amount_cents, r.data.draft.paidBy, r.data.draft.among, r.data.draft.date], [125000, b, [a, b], '2026-12-08']);
  assert.deepEqual(r.data.draft.unknown, ['Zed'], 'a name that is not in the group is flagged, not invented');

  geminiReply = new Error('quota');
  r = await call(`/groups/${code}/parse`, 'POST', { text: 'Cab 300 paid by Cy', today: '2026-12-09' });
  assert.equal(r.data.source, 'rules');
  assert.deepEqual([r.data.draft.amount_cents, r.data.draft.paidBy, r.data.draft.among.length], [30000, c, 3]);
});

test('receipt reading returns items in cents and checks them against the printed total', async () => {
  geminiReply = { merchant: 'Shack', items: [{ name: 'Fish thali', price: 450 }, { name: 'Lime soda', price: 120 }, { name: '', price: 9 }], tax: 28.5, service: 0, discount: 50, total: 548.5 };
  const r = await call('/receipts/parse', 'POST', { image: 'data:image/png;base64,iVBORw0KGgo=' });
  assert.equal(r.status, 200);
  assert.deepEqual(r.data.items, [{ name: 'Fish thali', price_cents: 45000 }, { name: 'Lime soda', price_cents: 12000 }]);
  assert.equal(r.data.extras_cents, 2850 - 5000);
  assert.equal(r.data.adds_up, true);
  assert.equal(geminiCalls.at(-1)[1].inline_data.mime_type, 'image/png');
  assert.equal((await call('/receipts/parse', 'POST', { image: 'data:text/html;base64,AAAA' })).status, 400);
});
