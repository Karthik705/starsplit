// Translucent navigation bar with a collapsing large title.
import { esc, initial } from './util.js';
import { $app, openSheet, closeSheet, toast } from './ui.js';
import { state } from './state.js';
import { api } from './api.js';

const $nav = document.getElementById('nav');

const ghSvg = '<svg width="19" height="19" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 .5a11.5 11.5 0 0 0-3.64 22.41c.58.1.79-.25.79-.56v-2c-3.2.7-3.88-1.37-3.88-1.37-.52-1.33-1.28-1.69-1.28-1.69-1.05-.71.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.77 2.7 1.26 3.36.96.1-.75.4-1.26.73-1.55-2.55-.29-5.24-1.28-5.24-5.68 0-1.26.45-2.28 1.19-3.09-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.17 1.18a11 11 0 0 1 5.77 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.76.11 3.05.74.81 1.19 1.83 1.19 3.09 0 4.41-2.7 5.38-5.26 5.67.41.36.78 1.06.78 2.14v3.17c0 .31.21.67.8.56A11.5 11.5 0 0 0 12 .5Z"/></svg>';
const backSvg = '<svg width="12" height="20" viewBox="0 0 12 20" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M10 2 2 10l8 8"/></svg>';

export function setNav({ back = false, title = '' } = {}) {
  $nav.innerHTML = `<div class="nav-inner">
    ${back ? `<a class="nav-btn" href="#">${backSvg}Groups</a>` : '<a class="brand" href="#"><span class="brand-mark">✦</span>Starsplit</a>'}
    <div class="nav-title" id="nav-title">${esc(title)}</div>
    <div class="nav-right">
      <a class="nav-btn icon" href="https://github.com/Karthik705/starsplit" target="_blank" rel="noopener" aria-label="Source code on GitHub">${ghSvg}</a>
      ${state.user ? `<button class="nav-avatar" id="account" aria-label="Account">${initial(state.user.name)}</button>` : ''}
    </div>
  </div>`;
  document.getElementById('account')?.addEventListener('click', openAccount);
  watchLargeTitle();
}

function openAccount() {
  const u = state.user;
  openSheet(`
    <div class="alert account">
      <span class="nav-avatar big">${initial(u.name)}</span>
      <h2>${esc(u.name)}</h2>
      <p>${esc(u.email)}</p>
      <div class="alert-actions">
        <button type="button" class="btn gray" id="acc-close">Close</button>
        <button type="button" class="btn danger" id="logout">Log out</button>
      </div>
    </div>`, { small: true });
  document.getElementById('acc-close').onclick = closeSheet;
  document.getElementById('logout').onclick = async () => {
    await api('/auth/logout', 'POST').catch(() => {});
    state.user = null;
    closeSheet();
    toast('Logged out');
    if (location.hash === '#/') dispatchEvent(new HashChangeEvent('hashchange'));
    else location.hash = '#/';
  };
}
addEventListener('scroll', () => $nav.classList.toggle('scrolled', scrollY > 6), { passive: true });

let titleObserver;
/** Show the small centred title once the page's large title scrolls under the bar. */
export function watchLargeTitle() {
  titleObserver?.disconnect();
  const h = $app.querySelector('h1.large');
  const t = document.getElementById('nav-title');
  if (!h || !t || !('IntersectionObserver' in window)) return;
  titleObserver = new IntersectionObserver(([e]) => t.classList.toggle('show', !e.isIntersecting), { rootMargin: '-56px 0px 0px 0px' });
  titleObserver.observe(h);
}
