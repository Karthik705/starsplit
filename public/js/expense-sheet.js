// Add / edit expense sheet, with live per-person previews for every split mode, plus:
//  - "Items" mode: list a bill's lines and tap who had each; tax and tip follow what people ordered
//  - "Scan a bill": a photo goes to Gemini, which fills in the items (you check them before saving)
//  - another currency: enter what you paid in dollars, it's converted at that day's rate on save
//  - a prefill (from the "type an expense" bar) opens the sheet already filled in
import { state } from './state.js';
import { CATEGORIES, CURRENCIES, SPLIT_LABELS, esc, sum, allocate, localToday, avatar } from './util.js';
import { $modal, openSheet, closeSheet, selectSeg, toastError, toast } from './ui.js';
import { mutate, deleteEntry } from './actions.js';
import { api } from './api.js';
import { splitByItems } from '/shared/smart.mjs';

const camSvg = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg>';

const fmtIn = (cents, cur) => new Intl.NumberFormat(undefined, { style: 'currency', currency: cur }).format(cents / 100);
const dec = (cents) => (cents / 100).toFixed(2).replace(/\.00$/, '');

/**
 * Open the sheet. `edit` is an existing expense; `prefill` is a draft from the sentence parser:
 * { description, amount_cents, paidBy, among, category, date, source, unknown }.
 */
export function openExpenseSheet(edit, prefill) {
  const { members, group } = state.g;
  const inc = {}, vals = { exact: {}, percent: {}, shares: {} }, seeded = {}, touched = {};
  let type = 'equal';
  let currency = group.currency;
  let amount0 = '';
  let items = []; // [{ name, price: '12.50', ids: Set }]
  let tax = '', discount = '';

  const fx = edit?.details?.fx;
  if (edit) {
    if (fx) currency = fx.currency;
    amount0 = dec(fx ? fx.amount_cents : edit.amount_cents);
    if (edit.details?.items) {
      type = 'items';
      items = edit.details.items.map((it) => ({ name: it.name, price: dec(it.price_cents), ids: new Set(it.member_ids) }));
      const x = edit.details.extras_cents || 0;
      if (x > 0) tax = dec(x); else if (x < 0) discount = dec(-x);
    } else {
      const shares = edit.splits.map((s) => s.share_cents);
      const even = Math.max(...shares) - Math.min(...shares) <= 1;
      edit.splits.forEach((s) => (inc[s.member_id] = true));
      if (!even && fx) {
        // converted shares keep the original proportions, so they work as weights
        type = 'shares';
        edit.splits.forEach((s) => (vals.shares[s.member_id] = s.share_cents));
        seeded.shares = true;
      } else if (!even) {
        type = 'exact';
        edit.splits.forEach((s) => (vals.exact[s.member_id] = (s.share_cents / 100).toFixed(2)));
        seeded.exact = touched.exact = true;
      }
    }
  } else if (prefill) {
    amount0 = prefill.amount_cents ? dec(prefill.amount_cents) : '';
    const among = prefill.among?.length ? prefill.among : members.map((m) => m.id);
    members.forEach((m) => (inc[m.id] = among.includes(m.id)));
  }
  if (type === 'items' || !Object.keys(inc).length) members.forEach((m) => (inc[m.id] ??= true));

  const payer = edit?.paid_by ?? prefill?.paidBy ?? null;
  const cat = edit?.category ?? prefill?.category ?? 'food';
  const desc = edit?.description ?? prefill?.description ?? '';
  const date = edit?.spent_on ?? prefill?.date ?? localToday();
  const draftNote = prefill ? `<div class="draft-note ${prefill.unknown?.length || !prefill.amount_cents || !prefill.paidBy ? 'warn' : ''}">
      <span class="badge">${prefill.source === 'gemini' ? '✦ Read by Gemini' : '✦ Read by rules'}</span>
      <span>${prefill.unknown?.length ? `Not in this group: <b>${prefill.unknown.map(esc).join(', ')}</b>. ` : ''}${!prefill.amount_cents ? 'Add the amount. ' : ''}${prefill.paidBy ? '' : 'Check who paid. '}Check it, then tap Add.</span></div>` : '';

  openSheet(`
    <form id="exp-form" class="sheet" autocomplete="off">
      <div class="sheet-head">
        <button type="button" class="plain" id="cancel">Cancel</button>
        <h2>${edit ? 'Edit Expense' : 'New Expense'}</h2>
        <button class="plain strong">${edit ? 'Save' : 'Add'}</button>
      </div>
      <div class="sheet-body">
        ${draftNote}
        <div class="amount-field" id="amount-field">
          <select class="cur-pick" name="currency" aria-label="Currency">${[group.currency, ...CURRENCIES.filter((c) => c !== group.currency)].map((c) => `<option ${c === currency ? 'selected' : ''}>${c}</option>`).join('')}</select>
          <input name="amount" type="number" step="0.01" min="0.01" inputmode="decimal" placeholder="0.00" aria-label="Amount" value="${amount0}">
        </div>
        <p class="fx-note" id="fx-note" hidden></p>
        <div class="list">
          <label class="row-item"><span class="lbl">For</span><input name="description" placeholder="Dinner at the beach shack" maxlength="60" required value="${esc(desc)}"></label>
          <label class="row-item"><span class="lbl">Date</span><input name="date" type="date" required value="${date}"></label>
          <label class="row-item"><span class="lbl">Paid by</span><select name="paidBy">${members.map((m) => `<option value="${m.id}" ${payer === m.id ? 'selected' : ''}>${esc(m.name)}</option>`).join('')}</select></label>
        </div>
        <div class="section-label">Category</div>
        <div class="cats">
          ${Object.entries(CATEGORIES).map(([k, ico]) => `<label class="cat"><input type="radio" name="category" value="${k}" ${cat === k ? 'checked' : ''}><span><b>${ico}</b>${k}</span></label>`).join('')}
        </div>
        <div class="section-label">Split</div>
        <div class="seg full" id="split-type">${Object.entries(SPLIT_LABELS).map(([k, l]) => `<button type="button" data-type="${k}">${l}</button>`).join('')}</div>
        <div id="items-box" class="items-box" hidden>
          <div class="items-tools">
            <label class="btn tinted sm scan-btn">${camSvg} Scan a bill<input type="file" accept="image/*" id="scan" hidden></label>
            <span class="muted small" id="scan-status">${state.ai ? 'Gemini reads the lines for you' : 'Or add the items by hand'}</span>
          </div>
          <div class="items" id="items"></div>
          <button type="button" class="add-item" id="add-item">＋ Add item</button>
          <div class="list extras">
            <label class="row-item"><span class="lbl">Tax, service &amp; tip</span><input name="tax" type="number" step="0.01" min="0" inputmode="decimal" placeholder="0.00" value="${tax}"></label>
            <label class="row-item"><span class="lbl">Discount</span><input name="discount" type="number" step="0.01" min="0" inputmode="decimal" placeholder="0.00" value="${discount}"></label>
          </div>
        </div>
        <div class="list split-list" id="split-rows"></div>
        <div class="split-status" id="split-status" aria-live="polite"></div>
        ${edit ? `<button type="button" class="btn block danger-tint" id="del">Delete expense</button>` : ''}
      </div>
    </form>`);

  const form = document.getElementById('exp-form');
  const rows = document.getElementById('split-rows');
  const status = document.getElementById('split-status');
  const typeSeg = document.getElementById('split-type');
  const itemsBox = document.getElementById('items-box');
  const itemsEl = document.getElementById('items');
  const fxNote = document.getElementById('fx-note');
  const cents = (v) => Math.round(Number(v) * 100) || 0;
  const totalCents = () => cents(form.amount.value);
  const included = () => members.filter((m) => inc[m.id]).map((m) => m.id);
  const extrasCents = () => cents(form.tax.value) - cents(form.discount.value);
  const curFmt = (c) => fmtIn(c, currency);

  function seed() {
    if (type === 'equal' || type === 'items' || seeded[type]) return;
    seeded[type] = true;
    const ids = included();
    const total = totalCents();
    ids.forEach((id, i) => {
      if (type === 'shares') vals.shares[id] = 1;
      if (type === 'percent') vals.percent[id] = allocate(10000, ids.map(() => 1))[i] / 100;
      if (type === 'exact') vals.exact[id] = (allocate(total, ids.map(() => 1))[i] / 100).toFixed(2);
    });
  }

  // ---------- items mode ----------
  function itemRow(it, i) {
    const all = it.ids.size === members.length;
    return `<div class="item" data-i="${i}" style="--i:${i}">
      <div class="item-top"><input class="item-name" value="${esc(it.name)}" placeholder="Item" maxlength="60" aria-label="Item name">
      <input class="item-price" type="number" step="0.01" min="0" inputmode="decimal" value="${it.price}" placeholder="0.00" aria-label="Price">
      <button type="button" class="item-rm" data-rm aria-label="Remove item">✕</button></div>
      <div class="item-who">${members.map((m) => `<button type="button" class="who${it.ids.has(m.id) ? ' on' : ''}" data-m="${m.id}" style="--c:${m.color}" aria-pressed="${it.ids.has(m.id)}" title="${esc(m.name)}">${esc(m.name[0].toUpperCase())}</button>`).join('')}
      <button type="button" class="who-all" data-all>${all ? 'clear' : 'everyone'}</button></div></div>`;
  }
  const drawItems = () => {
    itemsEl.innerHTML = items.map(itemRow).join('') || '<p class="muted small items-empty">No items yet. Scan a bill or add them one by one.</p>';
  };
  function itemResult() {
    const list = items.map((it) => ({ name: it.name || 'Item', price_cents: cents(it.price), member_ids: [...it.ids] })).filter((it) => it.price_cents > 0);
    if (!list.length) return { error: 'Add the items and their prices' };
    const lonely = list.find((it) => !it.member_ids.length);
    if (lonely) return { error: `Pick who had “${lonely.name}”` };
    try { return splitByItems(list, extrasCents()); } catch (err) { return { error: err.message }; }
  }

  function drawRows() {
    seed();
    selectSeg(typeSeg, typeSeg.querySelector(`[data-type="${type}"]`));
    itemsBox.hidden = type !== 'items';
    form.amount.readOnly = type === 'items';
    document.getElementById('amount-field').classList.toggle('computed', type === 'items');
    if (type === 'items') { drawItems(); rows.innerHTML = ''; compute(); return; }
    const unit = { exact: currency, percent: '%', shares: '×' }[type];
    rows.innerHTML = members.map((m) => `
      <div class="split-row" data-id="${m.id}">
        ${avatar(m)}
        <span class="name ${inc[m.id] ? '' : 'off'}">${esc(m.name)}</span>
        ${type === 'equal' ? '' : `<span class="val-wrap"><input class="val" type="number" step="any" min="0" inputmode="decimal" aria-label="${esc(m.name)} ${unit}" value="${vals[type][m.id] ?? ''}" ${inc[m.id] ? '' : 'disabled'}><em>${unit}</em></span>`}
        <span class="share-preview"></span>
        <label class="switch"><input type="checkbox" ${inc[m.id] ? 'checked' : ''} aria-label="Include ${esc(m.name)}"><i></i></label>
      </div>`).join('');
    compute();
  }

  function compute() {
    fxNote.hidden = currency === group.currency;
    fxNote.textContent = `Paid in ${currency}. Saved in ${group.currency} at the European Central Bank rate for ${form.date.value || 'that day'}.`;
    if (type === 'items') {
      const r = itemResult();
      if (r.error) {
        form.amount.value = '';
        status.textContent = r.error;
        status.className = 'split-status warn';
        return;
      }
      form.amount.value = (r.total / 100).toFixed(2);
      status.className = 'split-status items-out';
      status.innerHTML = members.filter((m) => r.subtotals[m.id]).map((m) =>
        `<span class="item-share">${avatar(m, 'xs')} ${esc(m.name)} <b>${curFmt(r.splits.find((s) => s.member_id === m.id)?.share_cents || 0)}</b></span>`).join('');
      return;
    }
    const total = totalCents();
    const ids = included();
    let amounts, msg = '', ok = true;
    if (type === 'exact') {
      amounts = ids.map((id) => Math.round((Number(vals.exact[id]) || 0) * 100));
      const diff = total - sum(amounts);
      ok = diff === 0;
      msg = ok ? 'All allocated ✓' : diff > 0 ? `${curFmt(diff)} left to assign` : `${curFmt(-diff)} over the total`;
    } else if (type === 'percent') {
      const w = ids.map((id) => Number(vals.percent[id]) || 0);
      amounts = allocate(total, w);
      const s = Math.round(sum(w) * 100) / 100;
      ok = Math.abs(s - 100) < 0.01;
      msg = ok ? 'Adds up to 100% ✓' : `${s}% of 100%`;
    } else if (type === 'shares') {
      amounts = allocate(total, ids.map((id) => Number(vals.shares[id]) || 0));
      msg = ids.length ? `${sum(ids.map((id) => Number(vals.shares[id]) || 0))} shares in total` : '';
    } else {
      amounts = allocate(total, ids.map(() => 1));
      msg = ids.length && total ? `≈ ${curFmt(Math.round(total / ids.length))} each` : '';
    }
    if (!ids.length) { msg = 'Pick at least one person'; ok = false; }
    status.textContent = msg;
    status.className = 'split-status' + (ok ? '' : ' warn');
    rows.querySelectorAll('.split-row').forEach((row) => {
      const i = ids.indexOf(Number(row.dataset.id));
      row.querySelector('.share-preview').textContent = i >= 0 && total ? curFmt(amounts[i]) : '';
    });
  }

  typeSeg.onclick = (e) => {
    const b = e.target.closest('[data-type]');
    if (!b) return;
    if (b.dataset.type === 'items' && !items.length) items = [{ name: '', price: '', ids: new Set(included()) }];
    type = b.dataset.type;
    drawRows();
  };
  rows.addEventListener('input', (e) => {
    const row = e.target.closest('.split-row');
    const id = row.dataset.id;
    if (e.target.type === 'checkbox') {
      inc[id] = e.target.checked;
      row.querySelector('.name').classList.toggle('off', !inc[id]);
      const v = row.querySelector('.val');
      if (v) v.disabled = !inc[id];
      if (inc[id] && vals[type] && vals[type][id] === undefined) {
        vals[type][id] = type === 'shares' ? 1 : 0;
        if (v) v.value = vals[type][id];
      }
      if (type === 'exact' && !touched.exact) {
        seeded.exact = false;
        seed();
        rows.querySelectorAll('.val').forEach((el) => { el.value = vals.exact[el.closest('.split-row').dataset.id] ?? ''; });
      }
    } else {
      vals[type][id] = e.target.value;
      if (type === 'exact') touched.exact = true;
    }
    compute();
  });
  form.amount.addEventListener('input', () => {
    if (type === 'exact' && !touched.exact) { seeded.exact = false; drawRows(); } else compute();
  });
  form.currency.onchange = () => { currency = form.currency.value; drawRows(); };
  form.date.addEventListener('change', compute);
  form.tax.addEventListener('input', compute);
  form.discount.addEventListener('input', compute);

  itemsEl.addEventListener('input', (e) => {
    const el = e.target.closest('.item');
    if (!el) return;
    const it = items[Number(el.dataset.i)];
    if (e.target.matches('.item-name')) it.name = e.target.value;
    if (e.target.matches('.item-price')) it.price = e.target.value;
    compute();
  });
  itemsEl.addEventListener('click', (e) => {
    const el = e.target.closest('.item');
    if (!el) return;
    const i = Number(el.dataset.i), it = items[i];
    if (e.target.closest('[data-rm]')) { items.splice(i, 1); drawItems(); compute(); return; }
    if (e.target.closest('[data-all]')) {
      it.ids = it.ids.size === members.length ? new Set() : new Set(members.map((m) => m.id));
      el.outerHTML = itemRow(it, i);
      compute();
      return;
    }
    const who = e.target.closest('.who');
    if (who) {
      const id = Number(who.dataset.m);
      if (it.ids.has(id)) it.ids.delete(id); else it.ids.add(id);
      who.classList.toggle('on', it.ids.has(id));
      who.setAttribute('aria-pressed', it.ids.has(id));
      el.querySelector('[data-all]').textContent = it.ids.size === members.length ? 'clear' : 'everyone';
      compute();
    }
  });
  document.getElementById('add-item').onclick = () => {
    items.push({ name: '', price: '', ids: new Set(members.map((m) => m.id)) });
    drawItems();
    itemsEl.querySelector('.item:last-child .item-name')?.focus();
  };

  document.getElementById('scan').onchange = async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    const label = document.getElementById('scan-status');
    label.innerHTML = '<span class="scanning">Reading the bill…</span>';
    itemsBox.classList.add('is-scanning');
    try {
      const image = await shrink(file);
      const r = await api('/receipts/parse', 'POST', { image });
      const everyone = members.map((m) => m.id);
      items = r.items.map((it) => ({ name: it.name, price: dec(it.price_cents), ids: new Set(everyone) }));
      form.tax.value = r.extras_cents > 0 ? dec(r.extras_cents) : '';
      form.discount.value = r.extras_cents < 0 ? dec(-r.extras_cents) : '';
      if (r.merchant && !form.description.value) form.description.value = r.merchant.slice(0, 60);
      drawItems();
      compute();
      label.innerHTML = r.adds_up
        ? `✓ ${r.items.length} items read. Tap who had what.`
        : `<span class="warn-text">Read ${r.items.length} items, but they don’t match the printed total of ${curFmt(r.printed_total_cents)}. Please check them.</span>`;
      toast(`Read ${r.items.length} items ✦`);
    } catch (err) {
      label.textContent = 'Add the items by hand instead';
      toastError(err.message);
    } finally { itemsBox.classList.remove('is-scanning'); }
  };

  document.getElementById('cancel').onclick = closeSheet;
  document.getElementById('del')?.addEventListener('click', () => { closeSheet(); deleteEntry(edit.id); });
  form.onsubmit = async (e) => {
    e.preventDefault();
    const btn = form.querySelector('.plain.strong');
    let body;
    const base = { description: form.description.value, date: form.date.value, category: form.category.value, paidBy: form.paidBy.value, currency };
    if (type === 'items') {
      const r = itemResult();
      if (r.error) return toastError(r.error);
      body = { ...base, splitType: 'items', extras: extrasCents() / 100,
        items: items.filter((it) => cents(it.price) > 0).map((it) => ({ name: it.name || 'Item', price: it.price, members: [...it.ids] })) };
    } else {
      const ids = included();
      if (!ids.length) return toastError('Pick at least one person');
      if (!totalCents()) return toastError('Add the amount');
      body = { ...base, amount: form.amount.value, splitType: type, split: Object.fromEntries(ids.map((id) => [id, type === 'equal' ? 1 : vals[type][id]])) };
    }
    btn.disabled = true;
    const ok = edit
      ? await mutate(`/expenses/${edit.id}`, 'PUT', body, 'Expense updated ✦')
      : await mutate('/expenses', 'POST', body, 'Expense added ✦');
    if (ok) closeSheet();
    else btn.disabled = false;
  };
  drawRows();
  if (!edit && !prefill) form.amount.focus();
  $modal.scrollTop = 0;
}

/** Downscale a photo to at most 1600px on its long side as a JPEG data URL (receipts stay legible). */
function shrink(file) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, 1600 / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * k);
      c.height = Math.round(img.height * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(img.src);
      resolve(c.toDataURL('image/jpeg', 0.85));
    };
    img.onerror = () => reject(new Error('That file isn’t an image we can read'));
    img.src = URL.createObjectURL(file);
  });
}
