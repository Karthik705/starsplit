// The "smart" pieces of a group page:
//  - the quick-add bar: type "Dinner 2.4k paid by Isha with Rohan" and get a filled-in expense
//  - "Who pays next": which payer keeps the group closest to square for the next bill
//  - the UPI sheet: a QR code (and app link) for one settle-up payment, already filled in
import { state, memberOf } from './state.js';
import { esc, money, avatar, localToday } from './util.js';
import { openSheet, closeSheet, toastError, toast } from './ui.js';
import { api } from './api.js';
import { mutate, settle } from './actions.js';
import { openExpenseSheet } from './expense-sheet.js';
import { whoPaysNext, upiLink, isUpiId } from '/shared/smart.mjs';

const sparkSvg = '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2l1.9 6.1L20 10l-6.1 1.9L12 18l-1.9-6.1L4 10l6.1-1.9z"/><path d="M19 15l.9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9z" opacity=".6"/></svg>';

// ---------- quick add ----------
const EXAMPLES = ['Dinner 2400 paid by {a}, split with {b} and {c}', 'Cab 650 yesterday, {b} paid', '{c} covered groceries 1.2k for everyone except {a}'];

export function quickAddHTML() {
  const names = state.g.members.map((m) => m.name.split(' ')[0]);
  const fill = (s) => s.replace('{a}', names[0]).replace('{b}', names[1] || names[0]).replace('{c}', names[2] || names[0]);
  return `<form class="quick-add" id="quick-add" autocomplete="off">
    <span class="qa-spark">${sparkSvg}</span>
    <input id="qa-text" maxlength="300" placeholder="${esc(fill(EXAMPLES[0]))}" aria-label="Type an expense in your own words">
    <button class="btn sm" id="qa-go">Fill in</button>
  </form>
  <p class="muted small qa-hint">Type it like a text: ${EXAMPLES.slice(1).map((e) => `<button type="button" class="linkish qa-eg">${esc(fill(e))}</button>`).join(' · ')}</p>`;
}

export function bindQuickAdd() {
  const form = document.getElementById('quick-add');
  if (!form) return;
  const input = document.getElementById('qa-text');
  form.parentElement.querySelectorAll('.qa-eg').forEach((b) => (b.onclick = () => { input.value = b.textContent; input.focus(); }));
  form.onsubmit = async (e) => {
    e.preventDefault();
    const text = input.value.trim();
    if (!text) { input.value = input.placeholder; return; }
    const btn = document.getElementById('qa-go');
    btn.disabled = true;
    form.classList.add('thinking');
    try {
      const { draft, source } = await api(`/groups/${state.g.group.code}/parse`, 'POST', { text, today: localToday() });
      input.value = '';
      openExpenseSheet(null, { ...draft, source });
    } catch (err) { toastError(err.message); }
    finally { btn.disabled = false; form.classList.remove('thinking'); }
  };
}

// ---------- who pays next ----------
/** Plain-English reason for a who-pays-next suggestion. */
export function nudgeWhy(best, fmt = money) {
  const n = best.payments;
  const pay = best.deltaPayments < 0
    ? `Settle-up drops to <b>${n} payment${n === 1 ? '' : 's'}</b>`
    : best.deltaPayments > 0 ? `Settle-up needs ${n} payments, the fewest any payer allows`
    : `Settle-up stays at ${n} payment${n === 1 ? '' : 's'}`;
  const out = best.deltaOutstanding < 0
    ? `${fmt(-best.deltaOutstanding)} less has to change hands`
    : best.deltaOutstanding > 0 ? 'the least extra money changes hands' : 'balances stay the same';
  return `${pay}, and ${out}.`;
}

/** A typical bill for this group: the median expense, or a round default. */
function typicalBill() {
  const a = state.g.expenses.filter((e) => e.kind === 'expense').map((e) => e.amount_cents).sort((x, y) => x - y);
  if (!a.length) return 100000;
  const m = a[Math.floor(a.length / 2)];
  const step = m > 100000 ? 10000 : m > 10000 ? 1000 : 100;
  return Math.max(step, Math.round(m / step) * step);
}

let nextAmount = null;
export function nextPayerHTML() {
  const { members } = state.g;
  if (members.length < 2) return '';
  if (nextAmount == null) nextAmount = typicalBill();
  return `<section class="card next-card" id="next-card">
    <div class="card-head"><h2>Who pays next?</h2><span class="badge">exact search</span></div>
    <p class="muted small">Before the next shared bill, Starsplit tries every payer and re-runs the exact settle-up for each.</p>
    <label class="nb-amount"><span>Next bill, split by everyone</span><b id="nb-val">${money(nextAmount)}</b>
      <input type="number" id="nb-input" min="1" step="any" inputmode="decimal" value="${nextAmount / 100}" aria-label="Next bill amount"></label>
    <div id="nb-out">${nextOut()}</div>
  </section>`;
}

function nextOut() {
  const { members, net } = state.g;
  const ranked = whoPaysNext(net, members.map((m) => m.id), nextAmount);
  if (!ranked.length) return '';
  const best = ranked[0];
  const max = Math.max(1, ...members.map((m) => Math.abs(net[m.id])));
  const rows = members.map((m) => {
    const v = net[m.id], w = (Math.abs(v) / max) * 50;
    return `<div class="nb-row ${m.id === best.id ? 'best' : ''}">${avatar(m, 'xs')}<span>${esc(m.name)}</span>
      <span class="nb-track"><i class="${v >= 0 ? 'pos' : 'neg'}" style="width:${w}%;${v >= 0 ? 'left:50%' : 'right:50%'}"></i></span>
      <b>${v > 0 ? '+' : v < 0 ? '−' : ''}${money(Math.abs(v))}</b></div>`;
  }).join('');
  const b = memberOf(best.id);
  return `${rows}<div class="nb-verdict">${avatar(b)}<div><b>${esc(b.name)} should get this one.</b><span class="muted small">${nudgeWhy(best)}</span></div></div>`;
}

export function bindNextPayer() {
  const input = document.getElementById('nb-input');
  if (!input) return;
  input.oninput = () => {
    const c = Math.round(Number(input.value) * 100);
    if (!(c > 0)) return;
    nextAmount = c;
    document.getElementById('nb-val').textContent = money(c);
    document.getElementById('nb-out').innerHTML = nextOut();
  };
}

// ---------- UPI ----------
export const upiReady = () => state.g.group.currency === 'INR';

export async function openUpiSheet(from, to, cents) {
  const a = memberOf(from), b = memberOf(to);
  const note = `${state.g.group.name} settle-up`.slice(0, 50);
  const body = isUpiId(b.upi)
    ? `<div class="upi-qr qr" id="upi-qr" aria-label="UPI QR code"></div>
       <a class="btn block" href="${esc(upiLink({ vpa: b.upi, name: b.name, amount_cents: cents, note }))}">Open in a UPI app</a>
       <p class="muted small mono">${esc(b.upi)}</p>`
    : `<form id="upi-form" class="upi-form"><p class="muted small">Add ${esc(b.name)}’s UPI ID to get a QR code with the amount filled in.</p>
       <input name="upi" placeholder="name@bank" required autocapitalize="off" spellcheck="false" aria-label="${esc(b.name)}’s UPI ID">
       <button class="btn tinted block">Save UPI ID</button></form>`;
  openSheet(`<div class="upi-sheet">
      <div class="phone-who">${avatar(a)}<span class="phone-arrow"></span>${avatar(b)}</div>
      <p class="phone-amt">${money(cents)}</p>
      <p class="muted small">${esc(a.name)} pays ${esc(b.name)}</p>
      ${body}
      <div class="alert-actions"><button class="btn gray" id="upi-close">Close</button><button class="btn" id="upi-paid">Mark paid</button></div>
    </div>`, { small: true });
  document.getElementById('upi-close').onclick = closeSheet;
  document.getElementById('upi-paid').onclick = () => { closeSheet(); settle(from, to, cents); };
  const form = document.getElementById('upi-form');
  if (form) {
    form.onsubmit = async (e) => {
      e.preventDefault();
      const upi = form.upi.value.trim().toLowerCase();
      if (!isUpiId(upi)) return toastError('That doesn’t look like a UPI ID (name@bank)');
      if (await mutate(`/members/${to}`, 'PATCH', { upi }, 'UPI ID saved')) openUpiSheet(from, to, cents);
    };
    return;
  }
  try {
    const { default: qrcode } = await import('/vendor/qrcode.mjs');
    const qr = qrcode(0, 'M');
    qr.addData(upiLink({ vpa: b.upi, name: b.name, amount_cents: cents, note }));
    qr.make();
    document.getElementById('upi-qr').innerHTML = qr.createSvgTag({ cellSize: 4, margin: 0, scalable: true });
  } catch { toast('Could not draw the QR code. Use the app link instead.', { error: true }); }
}
