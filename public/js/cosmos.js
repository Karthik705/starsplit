// The living background: three layers of stars on a canvas that twinkle, drift with
// parallax as you scroll and move the pointer, throw the odd shooting star, and streak
// into hyperspace when the page changes (warp()). Paused when the tab is hidden; a single
// still frame when the person prefers reduced motion.
import { reduceMotion } from './util.js';

const root = document.querySelector('.cosmos');
const canvas = root?.querySelector('canvas');
const ctx = canvas?.getContext('2d');
const TINTS = ['#ffffff', '#ffffff', '#ffffff', '#cdd5ff', '#ffe7b8', '#b9a7ff', '#a8f0ff'];

let W = 0, H = 0, dpr = 1, stars = [], meteors = [], raf = 0;
let mx = 0, my = 0, px = 0, py = 0;           // pointer target and eased position (-1..1)
let speed = 0, speedTarget = 0;               // hyperspace: 0 = calm, 1 = full streaks
let lastMeteor = 0;

function build() {
  dpr = Math.min(devicePixelRatio || 1, 2);
  W = innerWidth; H = innerHeight;
  canvas.width = W * dpr; canvas.height = H * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const n = Math.round(Math.min(520, (W * H) / 2600));
  stars = Array.from({ length: n }, () => {
    const z = Math.random() ** 1.8; // most stars far away, a few close
    return {
      x: Math.random() * W, y: Math.random() * H, z,
      r: 0.35 + z * 1.6, tw: Math.random() * Math.PI * 2, tws: 0.6 + Math.random() * 2.2,
      c: TINTS[(Math.random() * TINTS.length) | 0],
    };
  });
}

function meteor(t) {
  if (t - lastMeteor < 4200 || Math.random() > 0.012) return;
  lastMeteor = t;
  const fromLeft = Math.random() < 0.5;
  meteors.push({ x: fromLeft ? Math.random() * W * 0.5 : W * (0.5 + Math.random() * 0.5), y: Math.random() * H * 0.35, vx: (fromLeft ? 1 : -1) * (7 + Math.random() * 5), vy: 3 + Math.random() * 2.5, life: 1 });
}

function frame(t) {
  raf = requestAnimationFrame(frame);
  px += (mx - px) * 0.04; py += (my - py) * 0.04;
  speed += (speedTarget - speed) * 0.08;
  const scroll = scrollY;
  ctx.clearRect(0, 0, W, H);
  const cx = W / 2, cy = H / 2;

  for (const s of stars) {
    // parallax: near stars move more with the pointer and the scroll position
    let x = s.x - px * 26 * s.z;
    let y = (s.y - scroll * (0.04 + s.z * 0.22) - py * 18 * s.z) % H;
    if (y < 0) y += H;
    x = ((x % W) + W) % W;
    const a = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(t / 1000 * s.tws + s.tw)) * (0.35 + s.z * 0.65);
    if (speed > 0.02) {
      // hyperspace: draw each star as a streak flying away from the centre
      const dx = x - cx, dy = y - cy;
      const len = speed * (18 + s.z * 90);
      const d = Math.hypot(dx, dy) || 1;
      ctx.strokeStyle = s.c;
      ctx.globalAlpha = Math.min(1, a + speed * 0.5);
      ctx.lineWidth = s.r;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + (dx / d) * len, y + (dy / d) * len);
      ctx.stroke();
      s.x += (dx / d) * speed * (2 + s.z * 12);
      s.y += (dy / d) * speed * (2 + s.z * 12);
    } else {
      ctx.globalAlpha = a;
      ctx.fillStyle = s.c;
      ctx.beginPath();
      ctx.arc(x, y, s.r, 0, Math.PI * 2);
      ctx.fill();
      if (s.z > 0.9) { // a soft glow on the brightest few
        const g = ctx.createRadialGradient(x, y, 0, x, y, s.r * 5);
        g.addColorStop(0, s.c);
        g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.globalAlpha = a * 0.35;
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(x, y, s.r * 5, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  meteor(t);
  meteors = meteors.filter((m) => m.life > 0);
  for (const m of meteors) {
    m.x += m.vx; m.y += m.vy; m.life -= 0.012;
    const g = ctx.createLinearGradient(m.x, m.y, m.x - m.vx * 14, m.y - m.vy * 14);
    g.addColorStop(0, `rgba(255,255,255,${m.life})`);
    g.addColorStop(1, 'rgba(160,170,255,0)');
    ctx.globalAlpha = 1;
    ctx.strokeStyle = g;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(m.x, m.y);
    ctx.lineTo(m.x - m.vx * 14, m.y - m.vy * 14);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

/** Jump to hyperspace for a moment (used on page changes). */
export function warp(ms = 650) {
  if (reduceMotion || !ctx) return;
  speedTarget = 1;
  setTimeout(() => { speedTarget = 0; setTimeout(() => { if (speedTarget === 0) build(); }, 900); }, ms);
}

/** A brief burst of extra speed, for celebrations. */
export const pulse = () => warp(380);

if (ctx) {
  build();
  addEventListener('resize', () => { build(); if (reduceMotion) frame(0) || cancelAnimationFrame(raf); });
  addEventListener('pointermove', (e) => { mx = e.clientX / innerWidth * 2 - 1; my = e.clientY / innerHeight * 2 - 1; }, { passive: true });
  if (reduceMotion) { frame(0); cancelAnimationFrame(raf); }
  else {
    raf = requestAnimationFrame(frame);
    document.addEventListener('visibilitychange', () => {
      cancelAnimationFrame(raf);
      if (!document.hidden) raf = requestAnimationFrame(frame);
    });
  }
}
