/* ============================================================
   SignBridge – ui.js
   Shared UI toolkit: inline SVG icons, DOM helper, toasts,
   clay modals, confirm dialog, empty states, progress ring.
   ============================================================ */

import { t, faNum, esc } from './i18n.js';

export { esc };

const ICONS = {
  home: '<path d="M4 11l8-7 8 7v8a2 2 0 0 1-2 2h-4v-6h-4v6H6a2 2 0 0 1-2-2z"/>',
  book: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V3H6.5A2.5 2.5 0 0 0 4 5.5z"/><path d="M4 19.5A2.5 2.5 0 0 0 6.5 22H20v-5"/>',
  camera: '<path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/>',
  clipboard: '<rect x="8" y="2" width="8" height="4" rx="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13"/><path d="M3 6h.01M3 12h.01M3 18h.01"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 3"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>',
  user: '<path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
  phone: '<path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/>',
  send: '<path d="M22 2 11 13"/><path d="M22 2 15 22l-4-9-9-4z"/>',
  trash: '<path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>',
  search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  chevron: '<path d="m15 18-6-6 6-6"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a15 15 0 0 1 0 18M12 3a15 15 0 0 0 0 18"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.1 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><path d="M12 17h.01"/>',
  refresh: '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/>',
  play: '<path d="m6 4 14 8-14 8z"/>',
  stop: '<rect x="6" y="6" width="12" height="12" rx="2"/>',
  flip: '<path d="M2 10a8 8 0 0 1 14-4l2 2"/><path d="M18 2v4h-4"/><path d="M22 14a8 8 0 0 1-14 4l-2-2"/><path d="M6 22v-4h4"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 8h.01M12 11v5"/>',
  bulb: '<path d="M9 18h6"/><path d="M10 21h4"/><path d="M12 3a6 6 0 0 0-4 10.5c.6.6 1 1.6 1 2.5h6c0-.9.4-1.9 1-2.5A6 6 0 0 0 12 3z"/>',
  video: '<path d="m22 8-6 4 6 4V8z"/><rect x="2" y="6" width="14" height="12" rx="2"/>',
  hand: '<path d="M7 11V5.5a1.5 1.5 0 0 1 3 0V11"/><path d="M10 11V4.5a1.5 1.5 0 0 1 3 0V11"/><path d="M13 11V5.5a1.5 1.5 0 0 1 3 0V12"/><path d="M16 12v-2a1.5 1.5 0 0 1 3 0v5a7 7 0 0 1-7 7h-1a7 7 0 0 1-7-7v-3a1.5 1.5 0 0 1 3 0"/>',
  logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="m16 17 5-5-5-5"/><path d="M21 12H9"/>',
  sms: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
  info2: '<circle cx="12" cy="12" r="9"/><path d="M12 8h.01M12 11v5"/>',
  star: '<path d="m12 2 3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01z"/>',
  eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/>',
  shield: '<path d="M12 22s8-3 8-10V5l-8-3-8 3v7c0 7 8 10 8 10z"/>',
  eraser: '<path d="m7 21-4-4a2 2 0 0 1 0-2.8L13.5 3.7a2 2 0 0 1 2.8 0l4 4a2 2 0 0 1 0 2.8L9.8 21z"/><path d="M7 21h10"/><path d="m10 7 7 7"/>',
};

export function icon(name, cls = 'icon') {
  const path = ICONS[name] || ICONS.info;
  return `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg>`;
}

/** Build DOM from an HTML string (first element) */
export function el(html) {
  const tpl = document.createElement('template');
  tpl.innerHTML = html.trim();
  return tpl.content.firstElementChild;
}

/* ---------- Toasts ---------- */
function toastWrap() {
  let wrap = document.querySelector('.clay-toast-wrap');
  if (!wrap) {
    wrap = el('<div class="clay-toast-wrap" role="status" aria-live="polite"></div>');
    document.body.appendChild(wrap);
  }
  return wrap;
}

export function toast(msg, type = 'info', ms = 3200) {
  const iconName = type === 'success' ? 'check' : type === 'error' ? 'x' : 'info';
  const node = el(`<div class="clay-toast clay-toast--${type}">${icon(iconName)}<span>${esc(msg)}</span></div>`);
  toastWrap().appendChild(node);
  setTimeout(() => {
    node.classList.add('is-leaving');
    setTimeout(() => node.remove(), 320);
  }, ms);
}

/* ---------- Modal ---------- */
export function openModal({ title, bodyHtml, actionsHtml = '', onClose = null }) {
  const backdrop = el(`
    <div class="clay-modal__backdrop" role="dialog" aria-modal="true" aria-label="${esc(title)}">
      <div class="clay-modal">
        <div class="row row--between">
          <h2 class="clay-modal__title">${esc(title)}</h2>
          <button class="clay-btn clay-btn--sm clay-btn--ghost" data-close aria-label="${esc(t('common.close'))}">${icon('x')}</button>
        </div>
        <div class="clay-modal__body">${bodyHtml}</div>
        ${actionsHtml ? `<div class="clay-modal__actions">${actionsHtml}</div>` : ''}
      </div>
    </div>`);

  const close = () => { backdrop.remove(); if (onClose) onClose(); };
  backdrop.addEventListener('click', (e) => { if (e.target === backdrop) close(); });
  backdrop.querySelector('[data-close]').addEventListener('click', close);
  document.body.appendChild(backdrop);
  return { close, root: backdrop };
}

export function confirmDialog(title, msg, okLabel = t('common.confirm'), okClass = 'clay-btn--primary') {
  return new Promise((resolve) => {
    const m = openModal({
      title,
      bodyHtml: `<p class="text-soft" style="margin:0">${esc(msg)}</p>`,
      actionsHtml: `
        <button class="clay-btn" data-no>${esc(t('common.cancel'))}</button>
        <button class="clay-btn ${okClass}" data-yes>${esc(okLabel)}</button>`,
      onClose: () => resolve(false),
    });
    m.root.querySelector('[data-no]').addEventListener('click', () => { resolve(false); m.close(); });
    m.root.querySelector('[data-yes]').addEventListener('click', () => { resolve(true); m.close(); });
  });
}

/* ---------- Reusable fragments ---------- */
export function emptyState(iconName, title, desc = '') {
  return `
    <div class="empty-state fade-in">
      <div class="clay-card__icon clay-card__icon--accent">${icon(iconName, 'icon icon--lg')}</div>
      <div class="empty-state__title">${esc(title)}</div>
      ${desc ? `<div class="text-sm">${esc(desc)}</div>` : ''}
    </div>`;
}

export function spinner(label = t('common.loading')) {
  return `<div class="clay-loader"><span class="clay-spinner"></span><span>${esc(label)}</span></div>`;
}

export function progressRing(pct, size = 84) {
  const r = 34, c = 2 * Math.PI * r;
  const filled = Math.max(0, Math.min(100, pct)) / 100 * c;
  return `
    <div class="progress-ring" style="width:${size}px;height:${size}px">
      <svg width="${size}" height="${size}" viewBox="0 0 84 84">
        <circle cx="42" cy="42" r="${r}" fill="none" stroke="#dde7f2" stroke-width="10"/>
        <circle cx="42" cy="42" r="${r}" fill="none" stroke="url(#ringGrad)" stroke-width="10" stroke-linecap="round"
          stroke-dasharray="${filled} ${c - filled}"/>
        <defs><linearGradient id="ringGrad" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#2fb9bc"/><stop offset="100%" stop-color="#a58be0"/>
        </linearGradient></defs>
      </svg>
      <div class="progress-ring__label">${faNum(Math.round(pct))}٪</div>
    </div>`;
}

export function progressBar(pct) {
  return `<div class="progress-track"><div class="progress-fill" style="width:${Math.max(0, Math.min(100, pct))}%"></div></div>`;
}

export function statusChip(status) {
  const map = {
    learned: ['success', t('barem.statusLearned')],
    needs_review: ['warning', t('barem.statusNeedsReview')],
    unseen: ['', t('barem.statusUnseen')],
  };
  const [cls, label] = map[status] || map.unseen;
  return `<span class="status-chip status-chip--${cls || 'unseen'}">${esc(label)}</span>`;
}

export function debounce(fn, ms = 250) {
  let timer;
  return (...args) => { clearTimeout(timer); timer = setTimeout(() => fn(...args), ms); };
}

export function uid(prefix = 'id') {
  return prefix + '_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
}
