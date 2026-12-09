// REST routes for groups ("constellations"), their members and their ledger.
const crypto = require('crypto');
const express = require('express');
const { db } = require('./db');
const { findGroup, loadState, memberIds, memberInUse, myGroups, linkUser, unlinkUser } = require('./store');
const { cleanText, toCents, today, cleanDate, parseExpense } = require('./validate');
const ai = require('./ai');
const { isUpiId } = require('./shared/smart.mjs');
const { notify, subscribe } = require('./live');
const { rateLimit } = require('./rate-limit');
const { bad, notFound, HttpError } = require('./errors');
const { CURRENCIES, COLORS, CODE_ALPHABET, MAX_MEMBERS } = require('./constants');
const { h } = require('./async');

const router = express.Router();
const createLimit = rateLimit({ windowMs: 60 * 60 * 1000, max: 40 });
const aiLimit = rateLimit({ windowMs: 10 * 60 * 1000, max: 30 }); // each call costs a Gemini request

function newCode() {
  return Array.from(crypto.randomBytes(6), (b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join('');
}

/** Send the fresh state back and tell everyone else watching the group. */
async function done(res, code, status = 200) {
  notify(code);
  res.status(status).json(await loadState(code));
}

const findMember = (members, id) => {
  const m = members.find((x) => x.id === Number(id));
  if (!m) throw notFound('Person not found');
  return m;
};

const sameName = (members, name, exceptId) =>
  members.some((m) => m.id !== exceptId && m.name.toLowerCase() === name.toLowerCase());

/** Statements that insert an expense row followed by its splits, atomically in one batch. */
const expenseStmts = (groupId, e, kind = 'expense') => [
  ['INSERT INTO expenses (group_id, description, amount_cents, paid_by, category, kind, spent_on, details) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    [groupId, e.description, e.amount, e.paidBy, e.category, kind, e.date, e.details ? JSON.stringify(e.details) : null]],
  ...e.splits.map((s) => [
    'INSERT INTO splits (expense_id, member_id, share_cents) VALUES ((SELECT MAX(id) FROM expenses WHERE group_id = ?), ?, ?)',
    [groupId, s.member_id, s.share_cents],
  ]),
];

// --- groups ------------------------------------------------------------------

router.post('/groups', createLimit, h(async (req, res) => {
  const name = cleanText(req.body.name, 50);
  const currency = CURRENCIES.includes(req.body.currency) ? req.body.currency : 'USD';
  const names = [...new Set((req.body.members || []).map((n) => cleanText(n, 24)).filter(Boolean))];
  if (!name) throw bad('Give your constellation a name');
  if (names.length < 2) throw bad('Add at least two stars (people)');
  if (names.length > MAX_MEMBERS) throw bad(`Up to ${MAX_MEMBERS} people per constellation`);

  let code = newCode();
  while (await findGroup(code)) code = newCode();
  const gid = '(SELECT id FROM groups WHERE code = ?)';
  await db.batch([
    ['INSERT INTO groups (code, name, currency) VALUES (?, ?, ?)', [code, name, currency]],
    ...names.map((n, i) => [`INSERT INTO members (group_id, name, color) VALUES (${gid}, ?, ?)`, [code, n, COLORS[i % COLORS.length]]]),
    [`INSERT INTO user_groups (user_id, group_id) VALUES (?, ${gid})`, [req.user.id, code]],
  ]);
  res.status(201).json({ code });
}));

// your groups, for the home page
router.get('/me/groups', h(async (req, res) => res.json({ groups: await myGroups(req.user.id) })));

// opening a group by its code is how invites work: it gets added to your account
router.get('/groups/:code', h(async (req, res) => {
  const state = await loadState(req.params.code);
  await linkUser(req.user.id, state.group.id);
  res.json(state);
}));

// hide a group from your account (it keeps existing for everyone else)
router.delete('/me/groups/:code', h(async (req, res) => {
  const { group } = await loadState(req.params.code);
  await unlinkUser(req.user.id, group.id);
  res.json({ ok: true });
}));

// rename, and/or set the trip budget and dates (any subset of the fields)
router.patch('/groups/:code', h(async (req, res) => {
  const { group } = await loadState(req.params.code);
  const b = req.body;
  const sets = [];
  if ('name' in b) {
    const name = cleanText(b.name, 50);
    if (!name) throw bad('Give your constellation a name');
    sets.push(['name', name]);
  }
  if ('budget' in b) {
    const budget = b.budget === null || b.budget === '' || Number(b.budget) === 0 ? null : toCents(b.budget);
    sets.push(['budget_cents', budget]);
  }
  for (const k of ['start_on', 'end_on']) if (k in b) sets.push([k, b[k] ? cleanDate(b[k]) : null]);
  const start = 'start_on' in b ? b.start_on : group.start_on;
  const end = 'end_on' in b ? b.end_on : group.end_on;
  if (start && end && end < start) throw bad('The trip has to end after it starts');
  if (!sets.length) throw bad('Nothing to change');
  await db.run(`UPDATE groups SET ${sets.map(([k]) => `${k} = ?`).join(', ')} WHERE id = ?`, [...sets.map(([, v]) => v), group.id]);
  await done(res, group.code);
}));

router.get('/groups/:code/events', h(async (req, res) => {
  const { group } = await loadState(req.params.code);
  subscribe(group.code, req, res);
}));

// --- members -----------------------------------------------------------------

router.post('/groups/:code/members', h(async (req, res) => {
  const { group, members } = await loadState(req.params.code);
  const name = cleanText(req.body.name, 24);
  if (!name) throw bad('Name required');
  if (members.length >= MAX_MEMBERS) throw bad(`Up to ${MAX_MEMBERS} people per constellation`);
  if (sameName(members, name)) throw bad('Someone with that name is already here');
  // pick the first colour nobody is using yet, so removals don't cause clashes
  const used = new Set(members.map((m) => m.color));
  const color = COLORS.find((c) => !used.has(c)) || COLORS[members.length % COLORS.length];
  await db.run('INSERT INTO members (group_id, name, color) VALUES (?, ?, ?)', [group.id, name, color]);
  await done(res, group.code, 201);
}));

// rename a person and/or set their UPI ID (used for the settle-up QR codes)
router.patch('/groups/:code/members/:id', h(async (req, res) => {
  const { group, members } = await loadState(req.params.code);
  const m = findMember(members, req.params.id);
  let name = m.name, upi = m.upi;
  if ('name' in req.body) {
    name = cleanText(req.body.name, 24);
    if (!name) throw bad('Name required');
    if (sameName(members, name, m.id)) throw bad('Someone with that name is already here');
  }
  if ('upi' in req.body) {
    upi = cleanText(req.body.upi, 300).toLowerCase() || null;
    if (upi && !isUpiId(upi)) throw bad('That doesn’t look like a UPI ID (like name@okbank)');
  }
  await db.run('UPDATE members SET name = ?, upi = ? WHERE id = ? AND group_id = ?', [name, upi, m.id, group.id]);
  await done(res, group.code);
}));

router.delete('/groups/:code/members/:id', h(async (req, res) => {
  const { group, members } = await loadState(req.params.code);
  const m = findMember(members, req.params.id);
  if (members.length <= 2) throw bad('A constellation needs at least two people');
  if (await memberInUse(m.id)) throw new HttpError(409, `${m.name} is part of some expenses. Remove those first.`);
  await db.run('DELETE FROM members WHERE id = ? AND group_id = ?', [m.id, group.id]);
  await done(res, group.code);
}));

// --- ledger ------------------------------------------------------------------

router.post('/groups/:code/expenses', h(async (req, res) => {
  const { group } = await loadState(req.params.code);
  const e = await parseExpense(req.body, group);
  await db.batch(expenseStmts(group.id, e));
  await done(res, group.code, 201);
}));

router.put('/groups/:code/expenses/:id', h(async (req, res) => {
  const { group } = await loadState(req.params.code);
  const id = Number(req.params.id);
  const e = await parseExpense(req.body, group);
  const exists = await db.get("SELECT 1 AS ok FROM expenses WHERE id = ? AND group_id = ? AND kind = 'expense'", [id, group.id]);
  if (!exists) throw notFound('Expense not found');
  await db.batch([
    ['UPDATE expenses SET description = ?, amount_cents = ?, paid_by = ?, category = ?, spent_on = ?, details = ? WHERE id = ? AND group_id = ?',
      [e.description, e.amount, e.paidBy, e.category, e.date, e.details ? JSON.stringify(e.details) : null, id, group.id]],
    ['DELETE FROM splits WHERE expense_id = ?', [id]],
    ...e.splits.map((s) => ['INSERT INTO splits (expense_id, member_id, share_cents) VALUES (?, ?, ?)', [id, s.member_id, s.share_cents]]),
  ]);
  await done(res, group.code);
}));

// Settling up is stored as a "payment": `from` hands `amount` to `to`, which offsets both balances.
router.post('/groups/:code/settle', h(async (req, res) => {
  const { group } = await loadState(req.params.code);
  const valid = await memberIds(group.id);
  const from = Number(req.body.from);
  const to = Number(req.body.to);
  const amount = toCents(req.body.amount);
  if (!valid.has(from) || !valid.has(to) || from === to) throw bad('Invalid payment');
  const date = /^\d{4}-\d{2}-\d{2}$/.test(req.body.date || '') ? req.body.date : today();
  const payment = { description: 'Settled up', amount, paidBy: from, category: 'other', date, splits: [{ member_id: to, share_cents: amount }] };
  await db.batch(expenseStmts(group.id, payment, 'payment'));
  await done(res, group.code, 201);
}));

router.delete('/groups/:code/expenses/:id', h(async (req, res) => {
  const { group } = await loadState(req.params.code);
  const id = Number(req.params.id);
  const exists = await db.get('SELECT 1 AS ok FROM expenses WHERE id = ? AND group_id = ?', [id, group.id]);
  if (!exists) throw notFound('Expense not found');
  await db.batch([['DELETE FROM splits WHERE expense_id = ?', [id]], ['DELETE FROM expenses WHERE id = ?', [id]]]);
  await done(res, group.code);
}));

// --- AI assists (drafts only: nothing is saved until the person confirms) --------

// "Dinner 2.4k paid by Isha, split with Rohan and Kabir" -> an expense draft
router.post('/groups/:code/parse', aiLimit, h(async (req, res) => {
  const { members } = await loadState(req.params.code);
  const text = cleanText(req.body.text, 300);
  if (!text) throw bad('Type what the expense was');
  const day = /^\d{4}-\d{2}-\d{2}$/.test(req.body.today || '') ? req.body.today : today();
  res.json(await ai.parseSentence(text, members, day));
}));

// a photo of a bill (data URL) or its text -> line items, tax and tip
router.post('/receipts/parse', aiLimit, h(async (req, res) => {
  if (!ai.enabled()) throw new HttpError(503, 'Receipt reading isn’t set up on this server. Add the items by hand instead.');
  const { image, text } = req.body;
  let input;
  if (typeof image === 'string') {
    const m = image.match(/^data:(image\/(?:jpeg|png|webp|heic|heif));base64,([A-Za-z0-9+/=]+)$/);
    if (!m) throw bad('Send a JPEG, PNG or WebP photo');
    if (m[2].length > 5.5e6) throw bad('That photo is too large. Try a smaller one.');
    input = { mime: m[1], image: m[2] };
  } else if (typeof text === 'string' && text.trim()) {
    input = { text: text.slice(0, 6000) };
  } else throw bad('Send a photo or the bill’s text');
  try {
    res.json(await ai.readReceipt(input));
  } catch (err) {
    if (err instanceof HttpError) throw err;
    throw new HttpError(502, /items/.test(err.message) ? err.message : 'Couldn’t read that bill. Try a clearer photo, or add the items by hand.');
  }
}));

module.exports = router;
