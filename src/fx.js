// Exchange rates for expenses paid in another currency. Uses the free Frankfurter API
// (European Central Bank reference rates, no key needed), at the rate of the expense's
// own date, cached in memory because a day's rate never changes.
const { HttpError } = require('./errors');

const cache = new Map();

async function fetchRate(from, to, date) {
  const today = new Date().toISOString().slice(0, 10);
  const when = date >= today ? 'latest' : date;
  const res = await fetch(`https://api.frankfurter.dev/v1/${when}?base=${from}&symbols=${to}`, { signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`rate service returned ${res.status}`);
  const r = (await res.json()).rates?.[to];
  if (!(r > 0)) throw new Error('no rate');
  return r;
}

/** Units of `to` per unit of `from` on `date` (YYYY-MM-DD). */
async function rate(from, to, date) {
  if (from === to) return 1;
  const key = `${from}>${to}@${date}`;
  if (!cache.has(key)) {
    try {
      cache.set(key, await module.exports.fetchRate(from, to, date));
    } catch {
      throw new HttpError(503, `Couldn't get the ${from}→${to} exchange rate right now. Try again, or enter it in ${to}.`);
    }
  }
  return cache.get(key);
}

module.exports = { rate, fetchRate };
