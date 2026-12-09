// Home (logged in): your groups, create a group, join by code.
import { api } from './api.js';
import { state, enter } from './state.js';
import { CURRENCIES, esc, isoDay, niceDate } from './util.js';
import { $app, toast, toastError } from './ui.js';
import { setNav } from './nav.js';

/** Money in a group's own currency (the dashboard spans many groups). */
const groupMoney = (cents, currency) =>
  new Intl.NumberFormat(undefined, { style: 'currency', currency, notation: cents >= 1e8 ? 'compact' : 'standard' }).format(cents / 100);

function groupCard(g, i) {
  return `<a class="group-card card" href="#/g/${esc(g.code)}"${enter(3 + Math.min(i, 8))}>
    <span class="tile-ico" style="--tint:var(--blue)">✦</span>
    <div class="group-card-text"><b>${esc(g.name)}</b>
      <span class="muted small">${g.people} people${g.last_activity ? ` · active ${niceDate(g.last_activity)}` : ''}</span></div>
    <span class="group-card-total">${groupMoney(g.total_cents, g.currency)}</span>
  </a>`;
}

export async function renderHome() {
  document.title = 'Your groups · Starsplit';
  state.g = null;
  setNav();
  let groups = [];
  try { groups = (await api('/me/groups')).groups; } catch (err) { return toastError(err.message); }
  const first = state.user.name.split(' ')[0];
  state.anim = true;
  $app.innerHTML = `
    <header class="dash-head">
      <div>
        <p class="muted"${enter(0)}>Hi ${esc(first)} 👋</p>
        <h1 class="large"${enter(1)}>Your constellations</h1>
      </div>
      <button class="btn tinted" id="demo"${enter(2)}>✦ Try a demo trip</button>
    </header>

    <div class="home-grid">
      <section${enter(2)}>
        ${groups.length
          ? `<div class="group-cards">${groups.map(groupCard).join('')}</div>`
          : `<div class="card empty"><span class="big-emoji">🌌</span><b>No groups yet</b><br>Create one below, join with a friend’s code, or try the demo.</div>`}

        <form class="card" id="create" style="margin-top:20px">
          <h2>New constellation</h2>
          <p class="muted small card-sub">A group for a trip, a flat or a night out.</p>
          <div class="list">
            <label class="row-item"><span class="lbl">Name</span><input name="name" placeholder="Goa trip" maxlength="50" required></label>
            <label class="row-item"><span class="lbl">Currency</span><select name="currency">${CURRENCIES.map((c) => `<option>${c}</option>`).join('')}</select></label>
          </div>
          <div class="section-label">People</div>
          <div class="list" id="member-inputs">
            <label class="row-item"><input value="${esc(first)}" placeholder="You" maxlength="24" required aria-label="Person 1" class="left"></label>
            <label class="row-item"><input placeholder="A friend" maxlength="24" required aria-label="Person 2" class="left"></label>
            <button type="button" class="row-item link" id="add-star">＋ Add person</button>
          </div>
          <button class="btn block big" style="margin-top:18px">Launch ✦</button>
        </form>
      </section>

      <div class="stack">
        <form class="card" id="join"${enter(4)}>
          <h2>Have a code?</h2>
          <p class="muted small card-sub">Join a group a friend shared with you.</p>
          <div class="add-row" style="margin:0">
            <input name="code" placeholder="K7M2QX" maxlength="8" class="code-input" required aria-label="Group code">
            <button class="btn tinted">Join</button>
          </div>
        </form>
        <div class="card steps"${enter(5)}>
          <h2 style="margin-bottom:6px">Tips</h2>
          <div class="step"><span class="step-n">1</span><div><b>Invite friends</b><p class="muted small">Open a group and tap “Copy link”. Anyone with an account can join.</p></div></div>
          <div class="step"><span class="step-n">2</span><div><b>Untangle</b><p class="muted small">Flip the constellation to “Untangled” for the fewest payments.</p></div></div>
          <div class="step"><span class="step-n">3</span><div><b>Mark paid</b><p class="muted small">Record settlements as they happen until everyone is square.</p></div></div>
        </div>
      </div>
    </div>`;
  state.anim = false;
  bindHome();
}

function bindHome() {
  const inputs = document.getElementById('member-inputs');
  const addBtn = document.getElementById('add-star');
  addBtn.onclick = () => {
    const n = inputs.querySelectorAll('input').length;
    if (n >= 12) return toastError('Up to 12 people');
    const row = document.createElement('label');
    row.className = 'row-item';
    row.style.animation = 'rise 0.5s var(--ease) both';
    row.innerHTML = `<input placeholder="Name" maxlength="24" class="left" aria-label="Person ${n + 1}"><button type="button" class="icon-btn" aria-label="Remove">✕</button>`;
    row.querySelector('button').onclick = () => row.remove();
    inputs.insertBefore(row, addBtn);
    row.querySelector('input').focus();
  };
  // Enter in the last name field adds another person instead of submitting
  inputs.addEventListener('keydown', (e) => {
    const all = [...inputs.querySelectorAll('input')];
    if (e.key === 'Enter' && e.target === all[all.length - 1] && e.target.value.trim()) { e.preventDefault(); addBtn.click(); }
  });

  document.getElementById('create').onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target;
    const btn = f.querySelector('.btn.big');
    btn.disabled = true;
    try {
      const { code } = await api('/groups', 'POST', {
        name: f.name.value,
        currency: f.currency.value,
        members: [...inputs.querySelectorAll('input')].map((i) => i.value),
      });
      location.hash = '#/g/' + code;
    } catch (err) { toastError(err.message); btn.disabled = false; }
  };
  document.getElementById('join').onsubmit = (e) => {
    e.preventDefault();
    location.hash = '#/g/' + e.target.code.value.trim().toUpperCase();
  };
  document.getElementById('demo').onclick = (e) => createDemo(e.currentTarget);
}

/** Builds the "Goa Trip" demo group and opens it. Also used by the landing page's guest button. */
export async function createDemo(btn) {
  const label = btn.textContent;
  btn.disabled = true;
  btn.textContent = 'Lighting up the sky…';
  try {
    const { code } = await api('/groups', 'POST', { name: 'Goa Trip', currency: 'INR', members: ['Aarav', 'Meera', 'Rohan', 'Isha', 'Kabir'] });
    const { members } = await api('/groups/' + code);
    const [a, m, r, i, k] = members.map((x) => x.id);
    const day = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return isoDay(d); };
    const add = (description, amount, paidBy, split, category, date, splitType = 'equal') =>
      api(`/groups/${code}/expenses`, 'POST', { description, amount, paidBy, category, date, splitType, split: Object.fromEntries(split.map(([id, v]) => [id, v ?? 1])) });
    // Chosen so the group splits into two circles that settle independently:
    // a greedy settle-up needs 4 payments here, the exact plan needs 3.
    const all = [a, m, r, i, k].map((id) => [id]);
    await add('Beach villa (3 nights)', 12000, i, all, 'stay', day(5));
    await add('Airport cab', 1200, r, [[r], [k]], 'travel', day(5));
    // the dinner is itemised (with tax) to show the bill-by-items split; everyone shared every dish
    await api(`/groups/${code}/expenses`, 'POST', { description: 'Seafood dinner', paidBy: a, category: 'food', date: day(4), splitType: 'items', extras: 300,
      items: [['Kingfish thali × 4', 1800], ['Prawn curry', 900], ['Calamari fry', 600]].map(([name, price]) => ({ name, price, members: [a, m, r, i] })) });
    await add('Scooter rentals', 1800, i, [[a], [r], [i]], 'travel', day(3));
    await add('Water sports', 4800, a, [[a], [m], [r], [i]], 'fun', day(3));
    await add('Groceries', 1200, i, [[i], [k]], 'groceries', day(2));
    await add('Club night (Kabir skipped)', 4800, a, [[a], [m], [r], [i]], 'fun', day(1));
    await add('Farewell brunch', 3600, i, [[m], [i], [k]], 'food', day(0));
    await api(`/groups/${code}`, 'PATCH', { budget: 40000, start_on: day(5), end_on: day(-2) });
    await api(`/groups/${code}/members/${i}`, 'PATCH', { upi: 'isha.demo@upi' });
    await api(`/groups/${code}/members/${a}`, 'PATCH', { upi: 'aarav.demo@upi' });
    location.hash = '#/g/' + code;
    toast('Demo ready. Flip to Untangled, then press ▶ to replay the trip ✦');
  } catch (err) { toastError(err.message); btn.disabled = false; btn.textContent = label; }
}
