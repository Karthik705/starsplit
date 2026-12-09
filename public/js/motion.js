// Small motion helpers that apply everywhere without each screen wiring them up:
//  - [data-reveal]  fades / un-blurs into place when scrolled into view
//  - .card          a soft light follows the pointer across the glass
//  - [data-tilt]    tilts in 3D towards the pointer
//  - .btn.magnetic  leans towards the pointer
//  - [data-count]   counts up to its number when revealed
// A MutationObserver picks up new elements after every render.
import { reduceMotion } from './util.js';

const seen = new WeakSet();
const io = 'IntersectionObserver' in window
  ? new IntersectionObserver((entries) => {
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      e.target.classList.add('in');
      if (e.target.dataset.count !== undefined) countUp(e.target);
      e.target.querySelectorAll?.('[data-count]').forEach(countUp);
      io.unobserve(e.target);
    }
  }, { rootMargin: '0px 0px -8% 0px', threshold: 0.12 })
  : null;

function countUp(el) {
  if (el.dataset.counted) return;
  el.dataset.counted = '1';
  const to = Number(el.dataset.count);
  const fmt = (v) => (el.dataset.fmt === 'pct' ? `${v.toFixed(1)}%` : Math.round(v).toLocaleString());
  if (reduceMotion) { el.textContent = fmt(to); return; }
  const t0 = performance.now(), dur = 1400;
  const step = (t) => {
    const p = Math.min(1, (t - t0) / dur);
    el.textContent = fmt(to * (1 - Math.pow(1 - p, 4)));
    if (p < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

function scan(root = document) {
  root.querySelectorAll?.('[data-reveal]:not(.in)').forEach((el) => {
    if (seen.has(el)) return;
    seen.add(el);
    if (!io || reduceMotion) { el.classList.add('in'); el.querySelectorAll('[data-count]').forEach(countUp); return; }
    io.observe(el);
  });
}

new MutationObserver((muts) => { for (const m of muts) for (const n of m.addedNodes) if (n.nodeType === 1) scan(n.parentNode || n); })
  .observe(document.getElementById('app'), { childList: true, subtree: true });
scan();

if (!reduceMotion && matchMedia('(pointer: fine)').matches) {
  // pointer light on glass cards
  document.addEventListener('pointermove', (e) => {
    const card = e.target.closest?.('.card, .glass');
    if (card) {
      const r = card.getBoundingClientRect();
      card.style.setProperty('--mx', `${e.clientX - r.left}px`);
      card.style.setProperty('--my', `${e.clientY - r.top}px`);
    }
    const tilt = e.target.closest?.('[data-tilt]');
    if (tilt) {
      const r = tilt.getBoundingClientRect();
      const x = (e.clientX - r.left) / r.width - 0.5, y = (e.clientY - r.top) / r.height - 0.5;
      tilt.style.transform = `perspective(900px) rotateY(${x * 8}deg) rotateX(${-y * 8}deg) translateZ(0)`;
    }
    const mag = e.target.closest?.('.magnetic');
    if (mag) {
      const r = mag.getBoundingClientRect();
      mag.style.transform = `translate(${(e.clientX - r.left - r.width / 2) * 0.18}px, ${(e.clientY - r.top - r.height / 2) * 0.28}px)`;
    }
  }, { passive: true });
  document.addEventListener('pointerout', (e) => {
    const tilt = e.target.closest?.('[data-tilt]');
    if (tilt && !tilt.contains(e.relatedTarget)) tilt.style.transform = '';
    const mag = e.target.closest?.('.magnetic');
    if (mag && !mag.contains(e.relatedTarget)) mag.style.transform = '';
  });
}
