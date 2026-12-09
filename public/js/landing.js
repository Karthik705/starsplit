// Public landing page. Every demo on it is live: it runs the app's real shared modules
// (ledger.mjs, smart.mjs, quickparse.mjs) in the browser on the demo trip, so a visitor can
// type a sentence, re-assign a bill's items or move a budget slider without an account.
import { state } from './state.js';
import { $app, toastError } from './ui.js';
import { setNav } from './nav.js';
import { api } from './api.js';
import { createDemo } from './home.js';
import { esc, reduceMotion } from './util.js';
import { computeNet, pairwiseDebts, settlePlan, greedySettle } from '/shared/ledger.mjs';
import { splitByItems, whoPaysNext, forecastBudget, upiLink } from '/shared/smart.mjs';
import { quickParse } from '/shared/quickparse.mjs';
import { MEMBERS, tripExpenses, inr } from './demo-data.js';

const who = (id) => MEMBERS.find((m) => m.id === id);
const dot = (m, cls = '') => `<span class="avatar ${cls}" style="--c:${m.color}">${m.name[0]}</span>`;
const EXPENSES = tripExpenses();
const NET = computeNet(MEMBERS, EXPENSES);
const RAW = pairwiseDebts(EXPENSES);
const PLAN = settlePlan(NET);
const GREEDY = greedySettle(NET);

let timers = [];
const later = (fn, ms) => timers.push(setTimeout(fn, ms));
const every = (fn, ms) => timers.push(setInterval(fn, ms));
function stopTimers() { timers.forEach((t) => { clearTimeout(t); clearInterval(t); }); timers = []; }

// ---------------------------------------------------------------------------
// Hero: the demo trip's debts, tangled, then untangled into the proven minimum
// ---------------------------------------------------------------------------

function orrery() {
  const W = 460, H = 430, cx = 230, cy = 215;
  const ring = {}, apart = {};
  MEMBERS.forEach((m, i) => {
    const a = -Math.PI / 2 + (2 * Math.PI * i) / MEMBERS.length;
    ring[m.id] = { x: cx + 160 * Math.cos(a), y: cy + 160 * Math.sin(a) };
  });
  const centres = [{ x: 140, y: 220 }, { x: 345, y: 200 }];
  PLAN.circles.forEach((ids, ci) => ids.forEach((id, k) => {
    const n = ids.length;
    const b = -Math.PI / 2 + (2 * Math.PI * k) / n + (n === 2 ? Math.PI / 2 : 0);
    const r = n === 2 ? 62 : 82;
    apart[id] = { x: centres[ci].x + r * Math.cos(b), y: centres[ci].y + r * Math.sin(b) };
  }));
  const COLORS = ['#8b7bff', '#ffb547'];
  const halos = PLAN.circles.map((ids, ci) => `<circle class="o-halo" cx="${centres[ci].x}" cy="${centres[ci].y}" r="${ids.length === 2 ? 108 : 128}" fill="url(#halo${ci})"/>
    <text class="o-circle-label" x="${centres[ci].x}" y="${centres[ci].y + (ids.length === 2 ? 128 : 150)}" fill="${COLORS[ci]}">CIRCLE ${ci + 1}</text>`).join('');
  const rawLines = RAW.map((d, i) => {
    const a = ring[d.from], b = ring[d.to];
    return `<g class="o-raw" style="--i:${i}"><line x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" stroke="${who(d.from).color}"/>
      <circle r="3.2" fill="${who(d.from).color}"><animateMotion dur="${2.2 + (i % 4) * 0.35}s" repeatCount="indefinite" path="M${a.x} ${a.y} L${b.x} ${b.y}"/></circle></g>`;
  }).join('');
  const payLines = PLAN.payments.map((d, i) => {
    const a = apart[d.from], b = apart[d.to];
    const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
    return `<g class="o-pay" style="--i:${i}"><line x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" pathLength="1" stroke="url(#payg)"/>
      <circle r="4" fill="#fff"><animateMotion dur="1.6s" repeatCount="indefinite" path="M${a.x} ${a.y} L${b.x} ${b.y}"/></circle>
      <g class="o-amt" transform="translate(${mx} ${my})"><rect x="-38" y="-12" width="76" height="24" rx="12"/><text y="4.5">${inr(d.amount_cents)}</text></g></g>`;
  }).join('');
  const stars = MEMBERS.map((m, i) => `<g class="o-star" style="--tx:${ring[m.id].x}px;--ty:${ring[m.id].y}px;--ux:${apart[m.id].x}px;--uy:${apart[m.id].y}px;--i:${i}">
      <circle r="30" fill="${m.color}" opacity="0.16" class="o-glow"/>
      <circle r="19" fill="${m.color}"/>
      <circle r="19" fill="url(#shine)"/>
      <text y="5" class="o-initial">${m.name[0]}</text>
      <text y="${i === 0 ? -32 : 40}" class="o-name">${m.name}</text></g>`).join('');
  return `
    <svg class="orrery" id="orrery" viewBox="0 0 ${W} ${H}" role="img" aria-label="The demo trip's ${RAW.length} debts untangling into ${PLAN.payments.length} payments">
      <defs>
        <radialGradient id="halo0"><stop offset="0" stop-color="#8b7bff" stop-opacity="0.28"/><stop offset="1" stop-color="#8b7bff" stop-opacity="0"/></radialGradient>
        <radialGradient id="halo1"><stop offset="0" stop-color="#ffb547" stop-opacity="0.24"/><stop offset="1" stop-color="#ffb547" stop-opacity="0"/></radialGradient>
        <radialGradient id="shine" cx="35%" cy="30%"><stop offset="0" stop-color="#fff" stop-opacity="0.55"/><stop offset="0.6" stop-color="#fff" stop-opacity="0"/></radialGradient>
        <linearGradient id="payg" x1="0" x2="1"><stop offset="0" stop-color="#45d6f5"/><stop offset="1" stop-color="#ff7ac6"/></linearGradient>
      </defs>
      <g class="o-halos">${halos}</g>
      <g class="o-raws">${rawLines}</g>
      <g class="o-pays">${payLines}</g>
      ${stars}
    </svg>`;
}

function runOrrery() {
  const svg = document.getElementById('orrery');
  const label = document.getElementById('orrery-label');
  if (!svg) return;
  const show = (untangled) => {
    svg.classList.toggle('untangled', untangled);
    label.innerHTML = untangled
      ? `<b class="aurora-text">${PLAN.payments.length} payments</b><span>the proven minimum · ${PLAN.circles.length} circles settle on their own</span>`
      : `<b>${RAW.length} IOUs</b><span>who owes whom after 8 shared expenses</span>`;
    label.classList.remove('swap'); void label.offsetWidth; label.classList.add('swap');
  };
  show(false);
  document.getElementById('orrery-toggle').onclick = () => { stopTimers(); show(!svg.classList.contains('untangled')); };
  if (reduceMotion) return show(true);
  later(() => show(true), 2600);
  every(() => {
    show(false);
    later(() => show(true), 3400);
  }, 9000);
}

// ---------------------------------------------------------------------------
// Demo 1: type it like you'd text it
// ---------------------------------------------------------------------------

const SENTENCES = [
  'Dinner 2.4k paid by Isha, split with Rohan and Kabir',
  'Rohan paid ₹1,200 for the airport cab yesterday',
  'Club tickets 4800 paid by Aarav for everyone except Kabir',
  'Groceries 850 between Meera and Kabir on Friday',
];

function parsedHTML(d) {
  const payer = d.paidBy ? who(d.paidBy) : null;
  const chips = [
    ['Amount', d.amount_cents ? inr(d.amount_cents, 0) : '<em>missing</em>', !d.amount_cents],
    ['For', esc(d.description), false],
    ['Paid by', payer ? `${dot(payer, 'xs')} ${payer.name}` : '<em>pick in the form</em>', !payer],
    ['Split', d.among.map((id) => dot(who(id), 'xs')).join('') + ` <span class="muted">${d.among.length === MEMBERS.length ? 'everyone' : d.among.length + ' people'}</span>`, false],
    ['Category', d.category, false],
    ['Date', new Date(d.date + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }), false],
  ];
  return chips.map(([k, v, warn], i) => `<div class="pchip${warn ? ' warn' : ''}" style="--i:${i}"><span>${k}</span><b>${v}</b></div>`).join('')
    + (d.unknown.length ? `<div class="pchip warn" style="--i:6"><span>Not in the group</span><b>${d.unknown.map(esc).join(', ')}</b></div>` : '');
}

function bindTyper() {
  const input = document.getElementById('nl-input');
  const out = document.getElementById('nl-out');
  if (!input) return;
  const render = () => { out.innerHTML = parsedHTML(quickParse(input.value, MEMBERS, { today: '2026-11-25' })); };
  let typing = true, k = 0;
  const typeNext = () => {
    if (!typing) return;
    const s = SENTENCES[k++ % SENTENCES.length];
    let n = 0;
    input.value = '';
    const tick = () => {
      if (!typing) return;
      input.value = s.slice(0, ++n);
      if (n % 3 === 0 || n === s.length) render();
      if (n < s.length) later(tick, 28 + Math.random() * 40);
      else later(typeNext, 2600);
    };
    tick();
  };
  input.addEventListener('focus', () => { typing = false; input.select(); });
  input.addEventListener('input', render);
  if (reduceMotion) { input.value = SENTENCES[0]; render(); } else typeNext();
}

// ---------------------------------------------------------------------------
// Demo 2: itemised bill
// ---------------------------------------------------------------------------

const BILL = [
  { name: 'Fish thali', price: 450, ids: [4, 2] },
  { name: 'Prawn curry', price: 680, ids: [1] },
  { name: 'Kingfisher × 4', price: 720, ids: [1, 3, 5] },
  { name: 'Fresh lime soda', price: 120, ids: [2] },
  { name: 'Bebinca (to share)', price: 340, ids: [1, 2, 3, 4, 5] },
];
const BILL_TAX = 0.1; // GST + service

function billHTML() {
  return BILL.map((it, i) => `<div class="bill-row" data-i="${i}">
      <span class="bill-name">${esc(it.name)}</span>
      <span class="bill-who">${MEMBERS.map((m) => `<button type="button" class="who${it.ids.includes(m.id) ? ' on' : ''}" data-m="${m.id}" style="--c:${m.color}" aria-pressed="${it.ids.includes(m.id)}" aria-label="${m.name} had ${esc(it.name)}">${m.name[0]}</button>`).join('')}</span>
      <span class="bill-price">${inr(it.price * 100)}</span></div>`).join('');
}

function billResult() {
  const items = BILL.filter((it) => it.ids.length).map((it) => ({ name: it.name, price_cents: it.price * 100, member_ids: it.ids }));
  if (!items.length) return '<p class="muted">Tap the faces to say who had what.</p>';
  const sub = items.reduce((a, it) => a + it.price_cents, 0);
  const extras = Math.round(sub * BILL_TAX);
  const r = splitByItems(items, extras);
  const even = Math.round(r.total / MEMBERS.length);
  const share = (id) => r.splits.find((x) => x.member_id === id)?.share_cents || 0;
  const max = Math.max(...MEMBERS.map((m) => share(m.id)), even);
  const rows = MEMBERS.map((m) => {
    const s = share(m.id), diff = s - even;
    return `<div class="share-row">${dot(m, 'sm')}<span class="share-name">${m.name}</span>
      <span class="share-bar"><i style="width:${(s / max) * 100}%;--c:${m.color}"></i><em style="left:${(even / max) * 100}%"></em></span>
      <b>${inr(s)}</b><span class="share-diff ${diff > 0 ? 'up' : diff < 0 ? 'down' : ''}">${diff ? (diff > 0 ? '+' : '−') + inr(Math.abs(diff)) : '±0'}</span></div>`;
  }).join('');
  const saver = MEMBERS.map((m) => ({ m, d: share(m.id) - even })).sort((a, b) => a.d - b.d)[0];
  return `${rows}
    <p class="bill-foot"><span>Items ${inr(sub)} + GST &amp; service ${inr(extras)} = <b>${inr(r.total)}</b></span>
    <span class="muted">The dashed line is an equal split.${saver.d < 0 ? ` ${saver.m.name} would have overpaid <b class="pos">${inr(-saver.d)}</b>.` : ''}</span></p>`;
}

function bindBill() {
  const rows = document.getElementById('bill-rows');
  if (!rows) return;
  const out = document.getElementById('bill-out');
  rows.onclick = (e) => {
    const b = e.target.closest('.who');
    if (!b) return;
    const it = BILL[Number(b.closest('.bill-row').dataset.i)];
    const id = Number(b.dataset.m);
    it.ids = it.ids.includes(id) ? it.ids.filter((x) => x !== id) : [...it.ids, id];
    b.classList.toggle('on');
    b.setAttribute('aria-pressed', b.classList.contains('on'));
    out.innerHTML = billResult();
  };
}

// ---------------------------------------------------------------------------
// Demo 3: greedy vs exact
// ---------------------------------------------------------------------------

const payListHTML = (pays) => pays.map((d, i) => `<li style="--i:${i}">${dot(who(d.from), 'sm')}<span>${who(d.from).name}</span><i class="arrow-line"></i>${dot(who(d.to), 'sm')}<span>${who(d.to).name}</span><b>${inr(d.amount_cents)}</b></li>`).join('');

// ---------------------------------------------------------------------------
// Demo 4: who pays next
// ---------------------------------------------------------------------------

/** Plain-English reason for a who-pays-next suggestion. */
export function nudgeWhy(best, money = inr) {
  const pay = best.deltaPayments < 0
    ? `Settle-up drops to <b>${best.payments} payment${best.payments === 1 ? '' : 's'}</b>`
    : best.deltaPayments > 0 ? `Settle-up needs ${best.payments} payments, the fewest any payer allows`
    : `Settle-up stays at ${best.payments} payment${best.payments === 1 ? '' : 's'}`;
  const out = best.deltaOutstanding < 0
    ? `${money(-best.deltaOutstanding)} less has to change hands`
    : best.deltaOutstanding > 0 ? `the least extra money changes hands` : 'balances stay the same';
  return `${pay}, and ${out}.`;
}

function nudgeHTML(amount) {
  const best = whoPaysNext(NET, MEMBERS.map((m) => m.id), amount * 100)[0];
  const maxAbs = Math.max(...Object.values(NET).map(Math.abs));
  const bars = MEMBERS.map((m) => {
    const v = NET[m.id];
    return `<div class="nb-row${m.id === best.id ? ' best' : ''}">${dot(m, 'sm')}<span>${m.name}</span>
      <span class="nb-track"><i class="${v >= 0 ? 'pos' : 'neg'}" style="width:${(Math.abs(v) / maxAbs) * 50}%;${v >= 0 ? 'left:50%' : 'right:50%'}"></i></span>
      <b class="${v >= 0 ? 'pos' : 'neg'}">${v >= 0 ? '+' : '−'}${inr(Math.abs(v))}</b></div>`;
  }).join('');
  const m = who(best.id);
  return `${bars}
    <div class="nb-verdict">${dot(m)}<div><b>${m.name} should get this one.</b>
    <span class="muted">${nudgeWhy(best)}</span></div></div>`;
}

// ---------------------------------------------------------------------------
// Demo 5: budget forecast
// ---------------------------------------------------------------------------

const TODAY = '2026-11-24', END = '2026-11-27';
const shortDay = (iso) => new Date(iso + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });

function forecastHTML(budget) {
  const f = forecastBudget(EXPENSES.filter((e) => e.spent_on <= TODAY), { budget: budget * 100, start: '2026-11-20', end: END, today: TODAY });
  const W = 520, H = 220, L = 10, R = 10, T = 16, B = 26;
  const n = f.days.length + (Date.parse(END) - Date.parse(TODAY)) / 864e5;
  const top = Math.max(f.high, budget * 100) * 1.08;
  const X = (i) => L + (i / (n - 1)) * (W - L - R);
  const Y = (v) => T + (1 - v / top) * (H - T - B);
  const pts = f.days.map((d, i) => [X(i), Y(d.cum)]);
  const last = pts[pts.length - 1];
  const endX = X(n - 1);
  const line = pts.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(' ');
  const [label, tone] = { 'on-track': ['On track', 'green'], tight: ['Could be tight', 'gold'], over: ['Heading over', 'red'] }[f.status];
  return `<svg viewBox="0 0 ${W} ${H}" class="fc-chart" role="img" aria-label="Spending so far and the forecast to the end of the trip">
      <defs><linearGradient id="fcband" x1="0" x2="1"><stop offset="0" stop-color="#8b7bff" stop-opacity="0.05"/><stop offset="1" stop-color="#8b7bff" stop-opacity="0.32"/></linearGradient></defs>
      <line class="fc-budget" x1="${L}" x2="${W - R}" y1="${Y(budget * 100)}" y2="${Y(budget * 100)}"/>
      <text class="fc-blabel" x="${L + 4}" y="${Y(budget * 100) - 7}">budget ${inr(budget * 100)}</text>
      <path class="fc-band" d="M${last[0]} ${last[1]} L${endX} ${Y(f.high)} L${endX} ${Y(f.low)} Z" fill="url(#fcband)"/>
      <path class="fc-line" d="${line}" pathLength="1"/>
      <line class="fc-proj" x1="${last[0]}" y1="${last[1]}" x2="${endX}" y2="${Y(f.projected)}"/>
      <circle class="fc-now" cx="${last[0]}" cy="${last[1]}" r="5"/>
      <circle class="fc-end" cx="${endX}" cy="${Y(f.projected)}" r="4.5"/>
      <text class="fc-axis" x="${L}" y="${H - 6}">Nov 20</text><text class="fc-axis" x="${last[0]}" y="${H - 6}" text-anchor="middle">today</text><text class="fc-axis" x="${W - R}" y="${H - 6}" text-anchor="end">Nov 27</text>
    </svg>
    <div class="fc-stats">
      <div><span>Spent</span><b>${inr(f.spent)}</b></div>
      <div><span>Burn rate</span><b>${inr(f.rate)}/day</b></div>
      <div><span>Forecast</span><b>${inr(f.projected)}</b><em>80%: ${inr(f.low)}–${inr(f.high)}</em></div>
      <div><span>Status</span><b class="badge ${tone}">${label}</b>${f.runsOutOn && f.status !== 'on-track' ? `<em>budget gone ~${shortDay(f.runsOutOn)}</em>` : ''}</div>
    </div>`;
}

// ---------------------------------------------------------------------------
// Demo 6: UPI QR
// ---------------------------------------------------------------------------

async function drawQR() {
  const box = document.getElementById('upi-qr');
  if (!box) return;
  const pay = PLAN.payments[0];
  const link = upiLink({ vpa: 'demo@upi', name: who(pay.to).name, amount_cents: pay.amount_cents, note: 'Goa Trip settle-up' });
  try {
    const { default: qrcode } = await import('/vendor/qrcode.mjs');
    const qr = qrcode(0, 'M');
    qr.addData(link);
    qr.make();
    box.innerHTML = qr.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
  } catch { box.textContent = 'QR'; }
}

// ---------------------------------------------------------------------------

const DP = `<span class="c">// fewest payments = people − (most zero-sum groups)</span>
<span class="k">for</span> (mask = 1; mask &lt;= full; mask++) {
  sum[mask] = sum[mask ^ low] + balance[bit(low)];
  dp[mask]  = <span class="f">max</span>(dp[mask ^ i] <span class="k">for</span> i <span class="k">in</span> mask)
            + (sum[mask] === 0 ? 1 : 0);
}`;

const SMALL = [
  ['⚡', 'Live sync', 'Server-sent events: a friend adds a bill, your sky updates.'],
  ['⏪', 'Time machine', 'Replay the trip and watch every debt form, entry by entry.'],
  ['🌍', 'Any currency', 'Pay in dollars, settle in rupees, at that day’s ECB rate.'],
  ['🏆', 'Trip Wrapped', 'Awards like The Backbone and Biggest Appetite.'],
  ['🧮', 'Four split modes', 'Equal, exact, percentages or shares, always to the cent.'],
  ['🔐', 'Real accounts', 'scrypt passwords, Google sign-in, httpOnly sessions.'],
];

const PIPE = [
  ['Ledger', 'Every bill and payment, in integer cents. The only source of truth.'],
  ['Balances', 'Derived, never stored: paid − share. Always sums to zero.'],
  ['Subset DP', 'Searches all 2ⁿ groupings for zero-sum circles. Exact up to 18 people.'],
  ['Circles', 'Each circle settles alone in (size − 1) payments.'],
  ['Payments', 'The proven minimum, with UPI links to pay in one scan.'],
];

export function renderLanding() {
  stopTimers();
  document.title = 'Starsplit · split bills under the stars';
  state.g = null;
  setNav();
  const first = PLAN.payments[0];
  $app.innerHTML = `
    <section class="l-hero">
      <div class="l-copy">
        <span class="kicker" data-enter style="--i:0">Expense splitting, reimagined</span>
        <h1 data-enter style="--i:1">Split the bill.<br><span class="aurora-text">Untangle the debts.</span></h1>
        <p class="l-lede" data-enter style="--i:2">Starsplit turns a trip into a constellation. Snap a receipt and split it by who ate what, type expenses like a text, and settle with the <em>provably</em> fewest payments, each one a single UPI scan.</p>
        <div class="l-cta" data-enter style="--i:3">
          <button class="btn big magnetic" id="guest-demo">✦ Explore the demo trip</button>
          <a class="btn big ghost" href="#/signup">Create an account</a>
        </div>
        <p class="l-note muted small" data-enter style="--i:4">No sign-up needed for the demo · <a href="#/login">Log in</a></p>
      </div>
      <div class="l-art" data-enter style="--i:2">
        <div class="orrery-frame glass" data-tilt>${orrery()}
          <div class="orrery-label" id="orrery-label"></div>
          <button class="orrery-toggle" id="orrery-toggle" aria-label="Switch between tangled and untangled">⇄</button>
        </div>
      </div>
    </section>

    <section class="l-proof" data-reveal>
      <div><b data-count="${RAW.length}">0</b><span>IOUs on the demo trip</span></div>
      <div><b data-count="${PLAN.payments.length}">0</b><span>payments settle all of them</span></div>
      <div><b data-count="${2 ** 12}">0</b><span>groupings checked for 12 people</span></div>
      <div><b>₹0.00</b><span>rounding drift, ever</span></div>
    </section>

    <section class="l-video" data-reveal>
      <div class="l-section-head"><span class="kicker">20 seconds</span><h2>Watch a trip untangle</h2></div>
      <div class="video-frame glass"><video src="/media/starsplit-promo.mp4" poster="/media/starsplit-promo.jpg" autoplay muted loop playsinline preload="metadata" aria-label="Animated demo of Starsplit untangling a trip's debts"></video></div>
    </section>

    <section class="l-feature" data-reveal>
      <div class="l-feature-copy">
        <span class="kicker">01 · Natural language</span>
        <h2>Type it like you’d <span class="aurora-text">text it</span>.</h2>
        <p>“Dinner 2.4k paid by Isha, split with Rohan and Kabir.” Gemini reads the sentence into a draft, and plain code checks every name against the group, so a typo can’t invent a person. With no API key, a rule-based parser does the job instead, and that parser is what runs in this box.</p>
        <p class="muted small">Try your own. The people here are Aarav, Meera, Rohan, Isha and Kabir.</p>
      </div>
      <div class="l-demo glass">
        <div class="nl-box"><span class="nl-spark">✦</span><input id="nl-input" aria-label="Describe an expense" autocomplete="off" spellcheck="false"></div>
        <div class="nl-out" id="nl-out"></div>
      </div>
    </section>

    <section class="l-feature flip" data-reveal>
      <div class="l-feature-copy">
        <span class="kicker">02 · Receipt scanning</span>
        <h2>Snap the bill. <span class="aurora-text">Split it by who ate what.</span></h2>
        <p>Point the camera at a receipt and Gemini lists every line. Tap who had each item. Tax, service and tip are shared in proportion to what each person ordered, and the shares still add up to the total to the paisa.</p>
        <p class="muted small">Tap the faces to reassign the dishes.</p>
      </div>
      <div class="l-demo glass receipt">
        <div class="bill-head"><b>Beach shack, Baga</b><span class="muted small">Table 7 · 5 guests</span></div>
        <div id="bill-rows">${billHTML()}</div>
        <div class="bill-out" id="bill-out">${billResult()}</div>
      </div>
    </section>

    <section class="l-feature" data-reveal>
      <div class="l-feature-copy">
        <span class="kicker">03 · Exact optimisation</span>
        <h2>The fewest payments. <span class="aurora-text">Provably.</span></h2>
        <p>Most apps settle greedily: the biggest debtor pays the biggest creditor, then repeat. Starsplit solves the real problem. It finds the most groups of people whose balances cancel out, using a dynamic program over every subset of the group. On the demo trip that saves a whole payment.</p>
        <pre class="code"><code>${DP}</code></pre>
      </div>
      <div class="l-demo glass vs">
        <div class="vs-col"><div class="vs-head"><span>Greedy, like most apps</span><b>${GREEDY.length}</b></div><ol class="vs-list">${payListHTML(GREEDY)}</ol></div>
        <div class="vs-col win"><div class="vs-head"><span>Starsplit, exact</span><b class="aurora-text">${PLAN.payments.length}</b></div><ol class="vs-list">${payListHTML(PLAN.payments)}</ol>
          <p class="vs-note">✦ ${PLAN.circles.map((c) => c.map((id) => who(id).name).join(', ')).join('  |  ')}: each circle settles on its own.</p></div>
      </div>
    </section>

    <section class="l-feature flip" data-reveal>
      <div class="l-feature-copy">
        <span class="kicker">04 · Balance nudging</span>
        <h2>Who should <span class="aurora-text">pay next?</span></h2>
        <p>Before the next bill arrives, Starsplit tries every possible payer, re-runs the exact settle-up for each, and suggests the one that brings the group closest to square. Settle as you go instead of all at the end.</p>
        <label class="nb-amount">Next bill <b id="nb-val">${inr(300000)}</b><input type="range" id="nb-range" min="500" max="8000" step="100" value="3000" aria-label="Amount of the next bill"></label>
      </div>
      <div class="l-demo glass" id="nb-out">${nudgeHTML(3000)}</div>
    </section>

    <section class="l-feature" data-reveal>
      <div class="l-feature-copy">
        <span class="kicker">05 · Forecasting</span>
        <h2>A budget that <span class="aurora-text">sees ahead</span>.</h2>
        <p>Set a trip budget and Starsplit forecasts where you’ll land. It uses a burn rate that weights recent days more, an 80% range that widens with the days left, and the date the money runs out.</p>
        <label class="nb-amount">Trip budget <b id="fc-val">${inr(4000000)}</b><input type="range" id="fc-range" min="20000" max="70000" step="1000" value="40000" aria-label="Trip budget"></label>
      </div>
      <div class="l-demo glass" id="fc-out">${forecastHTML(40000)}</div>
    </section>

    <section class="l-feature flip" data-reveal>
      <div class="l-feature-copy">
        <span class="kicker">06 · One-scan settle-up</span>
        <h2>From “you owe me” to <span class="aurora-text">paid</span> in one scan.</h2>
        <p>Add a UPI ID and every payment in the plan becomes a QR code with the amount already filled in. Scan it with GPay, PhonePe or Paytm, tap “Mark paid”, and the sky redraws.</p>
      </div>
      <div class="l-demo phone-wrap">
        <div class="phone glass" data-tilt>
          <div class="phone-notch"></div>
          <p class="muted small">Settle-up · Goa Trip</p>
          <div class="phone-who">${dot(who(first.from))}<span class="phone-arrow"></span>${dot(who(first.to))}</div>
          <b class="phone-amt">${inr(first.amount_cents)}</b>
          <p class="muted small">${who(first.from).name} → ${who(first.to).name}</p>
          <div class="qr" id="upi-qr"></div>
          <span class="badge green">Scan with any UPI app</span>
        </div>
      </div>
    </section>

    <section class="l-pipe" data-reveal>
      <div class="l-section-head"><span class="kicker">Under the hood</span><h2>How a bill becomes the fewest payments</h2></div>
      <ol class="pipe">${PIPE.map(([t, d], i) => `<li style="--d:${i}"><span class="pipe-n">${i + 1}</span><b>${t}</b><p>${d}</p></li>`).join('')}</ol>
      <p class="pipe-foot muted">The same <code>ledger.mjs</code> runs on the Node server and in your browser, so previews, the time machine and these demos can never disagree with what gets saved. Gemini only ever proposes drafts; deterministic code validates them.</p>
    </section>

    <section class="l-grid">
      ${SMALL.map(([ico, t, d], i) => `<div class="card mini" data-reveal style="--d:${i}"><span class="mini-ico">${ico}</span><b>${t}</b><p class="muted small">${d}</p></div>`).join('')}
    </section>

    <section class="l-final" data-reveal>
      <div class="final-orb" aria-hidden="true"></div>
      <h2>Your next trip deserves <span class="aurora-text">a constellation</span>.</h2>
      <div class="l-cta center"><button class="btn big magnetic" id="guest-demo-2">✦ Explore the demo trip</button><a class="btn big ghost" href="#/signup">Sign up free</a></div>
    </section>`;

  document.getElementById('guest-demo').onclick = startGuestDemo;
  document.getElementById('guest-demo-2').onclick = startGuestDemo;
  runOrrery();
  bindTyper();
  bindBill();
  const nb = document.getElementById('nb-range');
  nb.oninput = () => { document.getElementById('nb-val').textContent = inr(nb.value * 100); document.getElementById('nb-out').innerHTML = nudgeHTML(Number(nb.value)); };
  const fc = document.getElementById('fc-range');
  fc.oninput = () => { document.getElementById('fc-val').textContent = inr(fc.value * 100); document.getElementById('fc-out').innerHTML = forecastHTML(Number(fc.value)); };
  drawQR();
  const v = $app.querySelector('video');
  v.addEventListener('error', () => v.closest('.l-video')?.remove());
  addEventListener('hashchange', stopTimers, { once: true });
}

/** One click from the landing page to a populated demo group, as a guest. */
async function startGuestDemo(e) {
  const btn = e.currentTarget;
  btn.disabled = true;
  try {
    const { user } = await api('/auth/guest', 'POST');
    state.user = user;
    setNav();
    await createDemo(btn);
  } catch (err) { toastError(err.message); btn.disabled = false; }
}

/** The hero constellation, reused as decoration on the login and sign-up pages. */
export function heroSky() {
  return `<div class="auth-orrery">${orrery()}</div>`;
}
