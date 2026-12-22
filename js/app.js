/* ============================================================
   SignBridge – app.js
   Bootstrap: i18n, IndexedDB, shared question data, chrome
   (header + navigation), router.
   ============================================================ */

import { initI18n, setLang, lang, t } from './i18n.js';
import { ensureData } from './questions.js';
import { initRouter, refresh } from './router.js';
import { currentUser, restoreSession } from './auth.js';
import { icon, esc, el } from './ui.js';

const NAV_ITEMS = [
  ['home', 'nav.home', 'home'],
  ['learn', 'nav.learn', 'book'],
  ['detect', 'nav.detect', 'camera'],
  ['exam', 'nav.exam', 'clipboard'],
  ['barem', 'nav.barem', 'list'],
  ['history', 'nav.history', 'clock'],
  ['settings', 'nav.settings', 'gear'],
];

const BOTTOM_ROUTES = ['home', 'learn', 'detect', 'exam', 'barem'];

export function renderChrome() {
  const user = currentUser();
  const inner = document.getElementById('header-inner');
  if (!inner) return;

  inner.innerHTML = `
    <a class="brand" href="#/home" aria-label="SignBridge home">
      <span class="brand-badge">${icon('hand')}</span>
      <span>SignBridge<small>${esc(t('app.slogan'))}</small></span>
    </a>
    <div class="app-header__spacer"></div>
    <nav class="nav-desktop" aria-label="main navigation">
      ${NAV_ITEMS.map(([route, label, ic]) =>
        `<a class="nav-desktop__item" data-route="${route}" href="#/${route}">${icon(ic)}<span>${esc(t(label))}</span></a>`).join('')}
    </nav>
    <button class="clay-btn clay-btn--sm clay-btn--ghost" id="lang-toggle" title="Language / زبان">
      ${icon('globe')}<span>${lang() === 'fa' ? 'EN' : 'FA'}</span>
    </button>
    ${user
      ? `<a class="clay-btn clay-btn--sm" href="#/settings" title="${esc(t('settings.title'))}">${icon('user')}<span>${esc(user.name || t('common.guest'))}</span></a>`
      : ''}
  `;

  document.getElementById('lang-toggle').addEventListener('click', () => {
    setLang(lang() === 'fa' ? 'en' : 'fa');
  });

  const bottom = document.getElementById('bottom-nav');
  if (bottom) {
    bottom.innerHTML = NAV_ITEMS
      .filter(([route]) => BOTTOM_ROUTES.includes(route))
      .map(([route, label, ic]) =>
        `<a class="bottom-nav__item" data-route="${route}" href="#/${route}">${icon(ic, 'icon icon--lg')}<span>${esc(t(label))}</span></a>`)
      .join('');
  }
}

function updateNavActive(route) {
  document.querySelectorAll('[data-route]').forEach((a) => {
    a.classList.toggle('is-active', a.dataset.route === route);
  });
}

async function boot() {
  initI18n();
  renderChrome();

  document.addEventListener('sb:lang', () => { renderChrome(); refresh(); });
  document.addEventListener('sb:auth', () => { renderChrome(); refresh(); });
  document.addEventListener('sb:route', (e) => updateNavActive(e.detail));

  const outlet = document.getElementById('outlet');

  try {
    await ensureData();
  } catch (err) {
    console.error('Data load failed:', err);
    outlet.innerHTML = `
      <div class="clay-card clay-card--pad-lg" style="max-width:520px;margin:60px auto;text-align:center">
        <div class="clay-card__icon clay-card__icon--error" style="margin-inline:auto;margin-bottom:12px">${icon('x')}</div>
        <h2 class="clay-card__title">SignBridge</h2>
        <p class="clay-card__desc">${esc(t('common.loading'))} — ${esc(err.message)}</p>
        <button class="clay-btn clay-btn--primary mt-16" id="reload-app">${icon('refresh')} ${esc(t('common.retry'))}</button>
      </div>`;
    document.getElementById('reload-app').addEventListener('click', () => location.reload());
    return;
  }

  await restoreSession();
  initRouter(outlet);
}

boot();
