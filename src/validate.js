// Input cleaning: every request body goes through here before touching the database.
const { CATEGORIES, SPLIT_TYPES, CURRENCIES } = require('./constants');
const { buildSplits, allocate } = require('./balance');
const { splitByItems } = require('./shared/smart.mjs');
const fx = require('./fx');
const { bad } = require('./errors');
const { memberIds } = require('./store');

const cleanText = (v, max) => (typeof v === 'string' ? v.trim().replace(/\s+/g, ' ').slice(0, max) : '');

const toCents = (v) => {
  const n = Math.round(Number(v) * 100);
  if (!Number.isFinite(n) || n <= 0 || n > 1e10) throw bad('Amount must be a positive number');
  return n;
};

const today = () => new Date().toISOString().slice(0, 10);

const cleanDate = (v) => {
  if (v === undefined || v === '') return today();
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v) || Number.isNaN(Date.parse(v))) throw bad('Invalid date');
  return v;
};

/** Itemised bills: [{ name, price, members: [ids] }] in the bill's currency. */
function parseItems(body, valid) {
  if (!Array.isArray(body.items) || !body.items.length) throw bad('Add at least one item');
  if (body.items.length > 60) throw bad('Up to 60 items per bill');
  const items = body.items.map((it) => ({
    name: cleanText(it?.name, 60) || 'Item',
    price_cents: Math.round(Number(it?.price) * 100),
    member_ids: [...new Set((Array.isArray(it?.members) ? it.members : []).map(Number))],
  }));
  if (!items.every((it) => it.member_ids.every((id) => valid.has(id)))) throw bad('Invalid split');
  const extras = Math.round(Number(body.extras || 0) * 100);
  if (!Number.isFinite(extras) || Math.abs(extras) > 1e10) throw bad('Tax and tip must be a number');
  try {
    const r = splitByItems(items, extras);
    return { total: r.total, splits: r.splits, details: { items, extras_cents: extras } };
  } catch (err) { throw bad(err.message); }
}

/**
 * Validate an expense payload and turn it into rows.
 * Body: { description, amount, paidBy, category, date?, splitType?, split, currency?, items?, extras? }
 * where `split` maps memberId -> value (amount / percent / shares; ignored for equal) and, for
 * splitType 'items', `items` lists the bill's lines with who had each. With a `currency` other
 * than the group's, amounts are in that currency and get converted at the day's ECB rate.
 * For backwards compatibility `splitAmong: [ids]` means an equal split.
 */
async function parseExpense(body, group) {
  const valid = await memberIds(group.id);
  const description = cleanText(body.description, 60);
  const category = CATEGORIES.includes(body.category) ? body.category : 'other';
  const paidBy = Number(body.paidBy);
  const splitType = SPLIT_TYPES.includes(body.splitType) ? body.splitType : 'equal';
  const date = cleanDate(body.date);
  const currency = body.currency && body.currency !== group.currency ? body.currency : null;
  if (currency && !CURRENCIES.includes(currency)) throw bad('Unsupported currency');

  if (!description) throw bad('Describe what this was for');
  if (!valid.has(paidBy)) throw bad('Unknown payer');

  let amount, splits, details = null;
  if (splitType === 'items') {
    ({ total: amount, splits, details } = parseItems(body, valid));
  } else {
    amount = toCents(body.amount);
    let entries;
    if (body.split && typeof body.split === 'object') {
      entries = Object.entries(body.split).map(([id, v]) => ({
        member_id: Number(id),
        // exact amounts arrive as decimals, everything else is used as-is
        value: splitType === 'exact' ? Math.round(Number(v) * 100) : Number(v),
      }));
    } else {
      entries = (body.splitAmong || []).map((id) => ({ member_id: Number(id), value: 1 }));
    }
    entries = entries.filter((e) => splitType === 'equal' || e.value > 0);
    if (!entries.length) throw bad('Pick who shares this expense');
    if (!entries.every((e) => valid.has(e.member_id) && Number.isFinite(e.value) && e.value >= 0)) throw bad('Invalid split');
    if (new Set(entries.map((e) => e.member_id)).size !== entries.length) throw bad('Invalid split');
    try {
      splits = buildSplits(amount, splitType, entries);
    } catch (err) {
      throw bad(err.message);
    }
  }

  if (currency) {
    // split in the bill's currency first, then convert the total once and share it out in the
    // same proportions, so the converted shares still add up exactly
    const rate = await fx.rate(currency, group.currency, date);
    const converted = Math.round(amount * rate);
    if (!(converted > 0)) throw bad('That amount is too small to convert');
    const parts = allocate(converted, splits.map((s) => s.share_cents));
    splits = splits.map((s, i) => ({ member_id: s.member_id, share_cents: parts[i] })).filter((s) => s.share_cents > 0);
    details = { ...(details || {}), fx: { currency, amount_cents: amount, rate } };
    amount = converted;
  }
  return { description, category, paidBy, amount, date, splits, details };
}

module.exports = { cleanText, toCents, today, cleanDate, parseExpense };
