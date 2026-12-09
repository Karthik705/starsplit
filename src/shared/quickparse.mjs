// Turn a sentence like "Dinner 2.4k paid by Isha, split with Rohan and Kabir" into an
// expense draft, using plain rules. The server tries Gemini first and falls back to this,
// so the feature still works with no API key, offline, and in tests. Either way the result
// is only a draft: the person reviews it in the expense sheet before anything is saved.

const CATEGORY_WORDS = {
  food: /\b(dinner|lunch|breakfast|brunch|food|meal|cafe|coffee|restaurant|pizza|biryani|drinks?|beers?|bar|snacks?|dessert|swiggy|zomato)\b/i,
  stay: /\b(hotel|villa|hostel|airbnb|stay|room|rent|resort|homestay|booking)\b/i,
  travel: /\b(cab|taxi|uber|ola|flight|train|bus|fuel|petrol|diesel|toll|parking|scooter|bike|car|metro|ferry|auto)\b/i,
  fun: /\b(movie|club|party|tickets?|show|concert|museum|park|game|water sports|trek|tour|cruise|spa)\b/i,
  groceries: /\b(groceries|grocery|supermarket|vegetables|fruits?|milk|store|mart|blinkit|zepto|bigbasket)\b/i,
};
const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const ALL_WORDS = /\b(everyone|everybody|all of us|us all|the whole group|whole group|all)\b/i;

const iso = (d) => d.toISOString().slice(0, 10);
const words = (s) => s.split(/\s*(?:,|&|\band\b|\+)\s*/i).map((w) => w.trim()).filter(Boolean);

/** Find a member by name: exact (case-insensitive) first, then a unique 3+ letter prefix. */
export function matchMember(members, raw) {
  const name = String(raw || '').trim().toLowerCase().replace(/[^\p{L}\p{N} ]/gu, '');
  if (!name) return null;
  const exact = members.find((m) => m.name.toLowerCase() === name);
  if (exact) return exact;
  if (name.length < 3) return null;
  const starts = members.filter((m) => m.name.toLowerCase().startsWith(name) || name.startsWith(m.name.toLowerCase()));
  return starts.length === 1 ? starts[0] : null;
}

/** Amount in cents: prefers a number next to a currency sign, understands "2.4k" and "1,200". */
export function findAmount(text) {
  const money = /(?:₹|rs\.?|inr|\$|usd|€|eur|£|gbp)\s*(\d[\d,]*(?:\.\d{1,2})?)\s*(k)?\b|(\d[\d,]*(?:\.\d{1,2})?)\s*(k)?\s*(?:₹|rs\.?|rupees|inr|\$|dollars|usd|€|euros?|£|pounds?)/i;
  const m = text.match(money) || text.match(/(?<![\w/-])(\d[\d,]*(?:\.\d{1,2})?)\s*(k)?(?![\w/-])/i);
  if (!m) return null;
  const num = m[1] ?? m[3];
  const k = m[2] ?? m[4];
  const v = Number(num.replace(/,/g, '')) * (k ? 1000 : 1);
  return Number.isFinite(v) && v > 0 ? { cents: Math.round(v * 100), match: m[0] } : null;
}

function findDate(text, today) {
  const t = new Date(today + 'T00:00:00Z');
  const shift = (n) => { const d = new Date(t); d.setUTCDate(d.getUTCDate() - n); return iso(d); };
  if (/\byesterday\b/i.test(text)) return { date: shift(1), match: /\byesterday\b/i };
  const ago = text.match(/\b(\d{1,2})\s+days?\s+ago\b/i);
  if (ago) return { date: shift(Number(ago[1])), match: ago[0] };
  const wd = text.match(new RegExp(`\\b(?:last\\s+|on\\s+)?(${WEEKDAYS.join('|')})\\b`, 'i'));
  if (wd) {
    const back = (t.getUTCDay() - WEEKDAYS.indexOf(wd[1].toLowerCase()) + 7) % 7 || 7;
    return { date: shift(back), match: wd[0] };
  }
  return { date: today, match: /\btoday\b|\btonight\b/i };
}

/**
 * Rule-based parse. Returns
 * { description, amount_cents, paidBy, among, addPayer, category, date, unknown: [names], notes: [] }
 * where paidBy / amount_cents may be null when the sentence doesn't say.
 */
export function quickParse(text, members, { today = iso(new Date()) } = {}) {
  let rest = ` ${String(text || '').replace(/\s+/g, ' ').trim()} `;
  const notes = [];
  const unknown = [];
  const take = (re) => { rest = rest.replace(re, ' '); };

  const amount = findAmount(rest);
  if (amount) take(amount.match);
  else notes.push('No amount found');

  const { date, match: dateMatch } = findDate(rest, today);
  take(dateMatch);

  let paidBy = null;
  // "paid by X" wins over "X paid", so "Dinner paid by Isha" doesn't read "Dinner" as the payer
  const p = rest.match(/\b(?:paid|covered|bought|got)\s+by\s+([\p{L}][\p{L}\p{N}]*)/iu)
    || rest.match(/^\s*([\p{L}][\p{L}\p{N}]*)\s+(?:paid|covered|spent|bought|got|picked up)\b/iu);
  if (p) {
    const m = matchMember(members, p[1]);
    if (m) { paidBy = m.id; take(p[0]); }
    else if (/\bby\s/i.test(p[0])) unknown.push(p[1]); // "paid by Someone" we don't know: worth flagging
  }

  // who shares it
  let among = members.map((m) => m.id);
  let addPayer = false; // "split with A": whoever paid is in it too, even if the sentence didn't say who
  const except = rest.match(/\b(?:except|without|but not|minus)\s+([\p{L}\p{N} ,&+]+?)(?=$|\.|\bfor\b|\bon\b)/iu);
  const withRe = /\b(split|shared|divided)?\s*(with|between|among|amongst|for)\s+([\p{L}\p{N} ,&+]+?)(?=$|\.|\bexcept\b|\bwithout\b|\bon\b|\bpaid\b)/iu;
  const w = rest.match(withRe);
  if (w && !ALL_WORDS.test(w[3])) {
    const found = [];
    for (const n of words(w[3])) {
      const m = matchMember(members, n);
      if (m) found.push(m.id);
      else if (n.split(' ').length === 1 && /^\p{Lu}/u.test(n)) unknown.push(n);
    }
    if (found.length) {
      // "split with A and B" includes the payer; "between / for A and B" means only them
      addPayer = /with/i.test(w[2]);
      among = [...new Set(addPayer && paidBy !== null ? [paidBy, ...found] : found)];
      take(w[0]);
    }
  } else if (w) take(w[0]);
  if (except) {
    const out = words(except[1]).map((n) => matchMember(members, n)).filter(Boolean).map((m) => m.id);
    if (out.length) { among = among.filter((id) => !out.includes(id)); take(except[0]); }
  }
  take(/\b(split|shared|divided)\s+(equally|evenly)?\b/i);

  const category = Object.entries(CATEGORY_WORDS).find(([, re]) => re.test(text))?.[0] || 'other';

  const description = rest
    .replace(/\b(for|on|at|of|the|a|an|paid|split|equally|evenly)\s*$/i, '')
    .replace(/^\s*(for|on|at)\b/i, '')
    .replace(/[,.;:-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return {
    description: description ? description[0].toUpperCase() + description.slice(1, 60) : 'Expense',
    amount_cents: amount ? amount.cents : null,
    paidBy,
    among,
    category,
    date,
    addPayer,
    unknown: [...new Set(unknown)],
    notes,
  };
}
