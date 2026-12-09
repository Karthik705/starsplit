// Gemini, used for two jobs: reading a receipt photo into line items, and turning a typed
// sentence into an expense draft. The model only ever *proposes*: everything it returns is
// re-validated here (names must match real members, prices must be positive cents) and then
// shown to the person to confirm. Without GEMINI_API_KEY the sentence parser falls back to
// rules and receipts can still be itemised by hand.
const { quickParse, matchMember } = require('./shared/quickparse.mjs');

const MODEL = process.env.GEMINI_MODEL || 'gemini-flash-latest';
const enabled = () => Boolean(process.env.GEMINI_API_KEY);

/** One JSON-mode Gemini call. Exported on the module object so tests can replace it. */
async function callGemini(parts, schema) {
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': process.env.GEMINI_API_KEY },
    body: JSON.stringify({
      contents: [{ role: 'user', parts }],
      generationConfig: { temperature: 0, responseMimeType: 'application/json', responseSchema: schema },
    }),
    signal: AbortSignal.timeout(25000),
  });
  if (!res.ok) throw new Error(`Gemini returned ${res.status}`);
  const data = await res.json();
  const text = data.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('') || '';
  return JSON.parse(text);
}

const cents = (v) => {
  const n = Math.round(Number(v) * 100);
  return Number.isFinite(n) ? n : 0;
};

// --- receipts -----------------------------------------------------------------

const RECEIPT_SCHEMA = {
  type: 'OBJECT',
  properties: {
    merchant: { type: 'STRING' },
    items: {
      type: 'ARRAY',
      items: { type: 'OBJECT', properties: { name: { type: 'STRING' }, quantity: { type: 'NUMBER' }, price: { type: 'NUMBER' } }, required: ['name', 'price'] },
    },
    tax: { type: 'NUMBER' }, service: { type: 'NUMBER' }, tip: { type: 'NUMBER' }, discount: { type: 'NUMBER' }, total: { type: 'NUMBER' },
  },
  required: ['items'],
};

const RECEIPT_PROMPT = `You read restaurant and shop bills. List every purchased line item with its line total
(quantity x unit price) as "price", in the bill's currency, as plain numbers without symbols.
Put taxes (GST, CGST, SGST, VAT), service charge, tip and discounts in their own fields, NOT in items.
"discount" is a positive number. "total" is the grand total printed on the bill. Never invent items.`;

/**
 * Read a receipt (a photo as base64, or pasted text) into items and extras, all in cents.
 * Returns { merchant, items: [{ name, price_cents }], extras_cents, total_cents, adds_up }.
 */
async function readReceipt({ image, mime, text }) {
  const parts = [{ text: RECEIPT_PROMPT }];
  if (image) parts.push({ inline_data: { mime_type: mime, data: image } });
  else parts.push({ text: 'Bill:\n' + text });
  const r = await module.exports.callGemini(parts, RECEIPT_SCHEMA);

  const items = (Array.isArray(r.items) ? r.items : [])
    .map((it) => ({ name: String(it.name || '').trim().slice(0, 60), price_cents: cents(it.price) }))
    .filter((it) => it.name && it.price_cents > 0)
    .slice(0, 60);
  if (!items.length) throw new Error('Could not find any items on that bill');
  const extras = cents(r.tax) + cents(r.service) + cents(r.tip) - Math.abs(cents(r.discount));
  const itemsTotal = items.reduce((a, it) => a + it.price_cents, 0);
  const total = cents(r.total);
  return {
    merchant: String(r.merchant || '').trim().slice(0, 60),
    items,
    extras_cents: extras,
    total_cents: itemsTotal + extras,
    // a cross-check the person can see: do the lines we read add up to the printed total?
    printed_total_cents: total || null,
    adds_up: !total || Math.abs(itemsTotal + extras - total) <= 100,
  };
}

// --- sentences ----------------------------------------------------------------

const SENTENCE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    description: { type: 'STRING' },
    amount: { type: 'NUMBER' },
    payer: { type: 'STRING' },
    participants: { type: 'ARRAY', items: { type: 'STRING' } },
    category: { type: 'STRING', enum: ['food', 'stay', 'travel', 'fun', 'groceries', 'other'] },
    days_ago: { type: 'INTEGER' },
  },
  required: ['description'],
};

/**
 * Sentence -> expense draft. Tries Gemini, falls back to the rule parser on any failure.
 * Returns { draft, source: 'gemini' | 'rules' } with the same draft shape as quickParse.
 */
async function parseSentence(text, members, today) {
  const rules = quickParse(text, members, { today });
  if (!enabled()) return { draft: rules, source: 'rules' };
  try {
    const r = await module.exports.callGemini([{
      text: `Turn this note about a shared expense into JSON. The group's people are: ${members.map((m) => m.name).join(', ')}.
"payer" and "participants" must be names from that list (leave them out if the note doesn't say).
"participants" are the people who share the cost; "everyone" means all of them. "amount" is a plain number.
"description" is a short title like "Dinner at the shack". "days_ago" is 0 for today, 1 for yesterday.
Note: ${JSON.stringify(String(text).slice(0, 300))}`,
    }], SENTENCE_SCHEMA);

    const payer = r.payer ? matchMember(members, r.payer) : null;
    const named = (Array.isArray(r.participants) ? r.participants : []).map((n) => matchMember(members, n)).filter(Boolean);
    const unknown = [r.payer && !payer ? r.payer : null, ...(r.participants || []).filter((n) => !matchMember(members, n) && !/^(everyone|all|everybody)$/i.test(n))].filter(Boolean);
    const daysAgo = Number.isInteger(r.days_ago) && r.days_ago >= 0 && r.days_ago < 366 ? r.days_ago : 0;
    const d = new Date(today + 'T00:00:00Z');
    d.setUTCDate(d.getUTCDate() - daysAgo);
    const amount = cents(r.amount);
    return {
      source: 'gemini',
      draft: {
        description: String(r.description || rules.description).trim().slice(0, 60) || rules.description,
        amount_cents: amount > 0 ? amount : rules.amount_cents,
        paidBy: payer ? payer.id : rules.paidBy,
        among: named.length ? [...new Set(named.map((m) => m.id))] : rules.among,
        addPayer: false,
        category: r.category || rules.category,
        date: d.toISOString().slice(0, 10),
        unknown: [...new Set(unknown.map(String))],
        notes: [],
      },
    };
  } catch {
    return { draft: rules, source: 'rules' };
  }
}

module.exports = { enabled, callGemini, readReceipt, parseSentence, MODEL };
