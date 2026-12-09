// The "smart" layer on top of the ledger: itemised bills, who-pays-next, budget forecasts
// and UPI links. Pure functions over integer cents, shared by the server and the browser
// exactly like ledger.mjs, so a preview in the browser is what the server will store.
import { allocate, settlePlan } from './ledger.mjs';

// ---------------------------------------------------------------------------
// Itemised bills
// ---------------------------------------------------------------------------

/**
 * Split a bill item by item. Each item is shared equally by the people who had it, and the
 * extras (tax, service, tip, or a negative discount) are spread in proportion to what each
 * person ordered, so whoever had the lobster also pays the lobster's share of the tax.
 *
 *   items:  [{ name, price_cents, member_ids: [ids] }]
 *   extras: integer cents, may be negative (a discount), but never more than the items
 *
 * Returns { total, splits: [{ member_id, share_cents }], subtotals: { id: cents } }.
 * The shares always add up to `total` exactly.
 */
export function splitByItems(items, extras = 0) {
  if (!items.length) throw new Error('Add at least one item');
  const subtotals = new Map();
  let itemsTotal = 0;
  for (const it of items) {
    if (!(Number.isInteger(it.price_cents) && it.price_cents > 0)) throw new Error(`“${it.name}” needs a price`);
    const ids = [...new Set(it.member_ids)];
    if (!ids.length) throw new Error(`Pick who had “${it.name}”`);
    itemsTotal += it.price_cents;
    allocate(it.price_cents, ids.map(() => 1)).forEach((c, i) => subtotals.set(ids[i], (subtotals.get(ids[i]) || 0) + c));
  }
  if (!Number.isInteger(extras)) throw new Error('Tax and tip must be whole cents');
  if (-extras >= itemsTotal) throw new Error('The discount is bigger than the bill');
  const ids = [...subtotals.keys()];
  const subs = ids.map((id) => subtotals.get(id));
  const extra = extras ? allocate(Math.abs(extras), subs).map((c) => Math.sign(extras) * c) : subs.map(() => 0);
  const splits = ids.map((id, i) => ({ member_id: id, share_cents: subs[i] + extra[i] })).filter((s) => s.share_cents > 0);
  return { total: itemsTotal + extras, splits, subtotals: Object.fromEntries(subtotals) };
}

// ---------------------------------------------------------------------------
// Who should pay next
// ---------------------------------------------------------------------------

/** Half the sum of absolute balances: the money that still has to change hands. */
export const outstanding = (net) => Object.values(net).reduce((a, v) => a + Math.abs(v), 0) / 2;

/**
 * Rank who should pick up the next bill so the group drifts back towards square instead
 * of needing a big settle-up at the end. For every candidate payer we simulate the next
 * expense (`amount` cents, split equally among `among`), then score the resulting ledger
 * by the exact minimum number of settle-up payments and the money still outstanding.
 *
 * Returns candidates best-first: [{ id, payments, outstanding, deltaPayments, deltaOutstanding }].
 */
export function whoPaysNext(net, among, amount) {
  const ids = among.map(Number);
  if (!ids.length || !(amount > 0)) return [];
  const shares = allocate(amount, ids.map(() => 1));
  const nowPayments = settlePlan(net).payments.length;
  const nowOut = outstanding(net);
  return ids.map((payer) => {
    const next = { ...net };
    for (const id of ids) next[id] = next[id] || 0;
    next[payer] += amount;
    ids.forEach((id, i) => (next[id] -= shares[i]));
    const payments = settlePlan(next).payments.length;
    const out = outstanding(next);
    return { id: payer, payments, outstanding: out, deltaPayments: payments - nowPayments, deltaOutstanding: out - nowOut };
  }).sort((a, b) => a.payments - b.payments || a.outstanding - b.outstanding || (net[a.id] || 0) - (net[b.id] || 0) || a.id - b.id);
}

// ---------------------------------------------------------------------------
// Budget forecast
// ---------------------------------------------------------------------------

const DAY = 864e5;
const dayNum = (iso) => Math.round(Date.parse(iso + 'T00:00:00Z') / DAY);
const isoOf = (n) => new Date(n * DAY).toISOString().slice(0, 10);

/**
 * Forecast a trip's spending against its budget.
 *
 * The daily burn rate is an exponentially weighted average of daily spend (recent days count
 * more, half-life 3 days), so a pricey first night doesn't dominate the forecast forever.
 * The band is ±1.28 standard deviations of daily spend, grown with the square root of the
 * days left (the usual random-walk widening), which makes it roughly an 80% range.
 *
 *   expenses: [{ amount_cents, spent_on }]   (real expenses only, not settle-up payments)
 *   opts:     { budget, start, end, today }  ISO dates; budget in cents (0 or null = none)
 *
 * Returns null when there is nothing to forecast, otherwise
 * { spent, budget, rate, days: [{ date, spent, cum }], projected, low, high, end,
 *   runsOutOn, status: 'none' | 'on-track' | 'tight' | 'over' }.
 */
export function forecastBudget(expenses, { budget = 0, start, end, today }) {
  if (!expenses.length) return null;
  const byDay = new Map();
  for (const e of expenses) byDay.set(dayNum(e.spent_on), (byDay.get(dayNum(e.spent_on)) || 0) + e.amount_cents);
  const first = Math.min(start ? dayNum(start) : Infinity, ...byDay.keys());
  const now = Math.max(dayNum(today), ...byDay.keys());
  const last = end ? Math.max(dayNum(end), now) : null;

  const days = [];
  let cum = 0;
  for (let d = first; d <= now; d++) {
    const spent = byDay.get(d) || 0;
    cum += spent;
    days.push({ date: isoOf(d), spent, cum });
  }

  const alpha = 1 - Math.pow(0.5, 1 / 3);
  let rate = days[0].spent, varSum = 0;
  for (const d of days.slice(1)) rate = alpha * d.spent + (1 - alpha) * rate;
  const mean = cum / days.length;
  for (const d of days) varSum += (d.spent - mean) ** 2;
  const sd = days.length > 1 ? Math.sqrt(varSum / (days.length - 1)) : mean / 2;
  rate = Math.round(rate);

  const left = last === null ? 0 : last - now;
  const projected = cum + rate * left;
  const spread = Math.round(1.28 * sd * Math.sqrt(left));
  const out = {
    spent: cum, budget: budget || 0, rate, days, projected,
    low: Math.max(cum, projected - spread), high: projected + spread,
    end: last === null ? null : isoOf(last), runsOutOn: null, status: 'none',
  };
  if (budget > 0) {
    if (cum >= budget) out.runsOutOn = days.find((d) => d.cum >= budget).date;
    else if (rate > 0) out.runsOutOn = isoOf(now + Math.ceil((budget - cum) / rate));
    const target = last === null ? cum : projected;
    out.status = cum > budget || target > budget ? 'over' : (last === null ? cum : out.high) > budget ? 'tight' : 'on-track';
  }
  return out;
}

// ---------------------------------------------------------------------------
// UPI
// ---------------------------------------------------------------------------

/** A UPI ID (VPA) looks like name@bank: 2-256 chars of [a-z0-9._-] then @ and a 2-64 char handle. */
export const isUpiId = (v) => typeof v === 'string' && /^[a-z0-9._-]{2,256}@[a-z][a-z0-9.-]{1,63}$/i.test(v);

/**
 * The standard UPI deep link (NPCI "upi://pay"), which every UPI app understands and which
 * is what the QR code encodes. Amount is in rupees with two decimals; currency is INR.
 */
export function upiLink({ vpa, name, amount_cents, note }) {
  if (!isUpiId(vpa)) throw new Error('Not a valid UPI ID');
  const q = new URLSearchParams({ pa: vpa, pn: name || vpa, am: (amount_cents / 100).toFixed(2), cu: 'INR' });
  if (note) q.set('tn', note.slice(0, 50));
  return 'upi://pay?' + q.toString().replace(/\+/g, '%20').replace(/%40/g, '@');
}
