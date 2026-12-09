// The "Goa Trip" demo ledger, as plain data the landing page can compute with in the
// browser (no account or server needed). home.js creates the same trip through the API.
import { splitEqually } from '/shared/ledger.mjs';

export const MEMBERS = [
  { id: 1, name: 'Aarav', color: '#7c8cff' },
  { id: 2, name: 'Meera', color: '#ffb547' },
  { id: 3, name: 'Rohan', color: '#3ee08f' },
  { id: 4, name: 'Isha', color: '#ff6b81' },
  { id: 5, name: 'Kabir', color: '#b18cff' },
];

// [description, rupees, payer, sharers, category, day of the trip]
// Chosen so the group splits into two circles that settle independently:
// a greedy settle-up needs 4 payments here, the exact plan needs 3.
export const TRIP = [
  ['Beach villa (3 nights)', 12000, 4, [1, 2, 3, 4, 5], 'stay', 0],
  ['Airport cab', 1200, 3, [3, 5], 'travel', 0],
  ['Seafood dinner', 3600, 1, [1, 2, 3, 4], 'food', 1],
  ['Scooter rentals', 1800, 4, [1, 3, 4], 'travel', 2],
  ['Water sports', 4800, 1, [1, 2, 3, 4], 'fun', 2],
  ['Groceries', 1200, 4, [4, 5], 'groceries', 3],
  ['Club night (Kabir skipped)', 4800, 1, [1, 2, 3, 4], 'fun', 4],
  ['Farewell brunch', 3600, 4, [2, 4, 5], 'food', 5],
];

/** The trip as ledger entries (cents, equal splits), dated from `start` (YYYY-MM-DD). */
export function tripExpenses(start = '2026-11-20') {
  return TRIP.map(([description, rupees, paid_by, ids, category, day], i) => {
    const d = new Date(start + 'T00:00:00Z');
    d.setUTCDate(d.getUTCDate() + day);
    const amount_cents = rupees * 100;
    return { id: i + 1, description, amount_cents, paid_by, category, kind: 'expense', spent_on: d.toISOString().slice(0, 10), splits: splitEqually(amount_cents, ids) };
  });
}

export const inr = (cents, digits = 0) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: digits, minimumFractionDigits: digits }).format(cents / 100);
