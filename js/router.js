/* ============================================================
   SignBridge – router.js
   Tiny hash-based SPA router with auth guards and per-view
   cleanup hooks (used by camera / recognition teardown).
   ============================================================ */

import { renderHome } from './home.js';
import { renderAuth } from './auth.js';
import { renderDetect } from './detect.js';
import { renderLearnStages, renderLearnStage, renderLesson } from './education.js';
import { renderExamList, renderExamRun } from './exams.js';
import { renderBaremStages, renderBaremStage } from './questions.js';
import { renderHistory } from './history.js';
import { renderSettings } from './settings.js';
import { currentUser } from './auth.js';
import { t } from './i18n.js';
import { el, icon, spinner } from './ui.js';

const routes = [
  { path: 'auth', view: renderAuth },
  { path: 'home', view: renderHome, auth: true },
  { path: 'detect', view: renderDetect, auth: true },
  { path: 'learn', view: renderLearnStages, auth: true },
  { path: 'learn/:stageId', view: renderLearnStage, auth: true },
  { path: 'lesson/:lessonId', view: renderLesson, auth: true },
  { path: 'exam', view: renderExamList, auth: true },
  { path: 'exam/:stageId', view: renderExamRun, auth: true },
  { path: 'barem', view: renderBaremStages, auth: true },
  { path: 'barem/:stageId', view: renderBaremStage, auth: true },
  { path: 'history', view: renderHistory, auth: true },
  { path: 'settings', view: renderSettings, auth: true },
];

let outlet = null;
let cleanup = null;
let lastSeg = '';

export function initRouter(outletEl) {
  outlet = outletEl;
  window.addEventListener('hashchange', renderRoute);
  renderRoute();
}

export function navigate(path) {
  const target = '#/' + path;
  if (location.hash === target) renderRoute();
  else location.hash = target;
}

export function refresh() { renderRoute(); }

function matchRoute(segs, pattern) {
  const pSegs = pattern.split('/');
  if (pSegs.length !== segs.length) return null;
  const params = {};
  for (let i = 0; i < pSegs.length; i++) {
    if (pSegs[i].startsWith(':')) params[pSegs[i].slice(1)] = decodeURIComponent(segs[i]);
    else if (pSegs[i] !== segs[i]) return null;
  }
  return params;
}

async function renderRoute() {
  if (!outlet) return;
  const raw = location.hash.replace(/^#\/?/, '');
  const [pathStr, queryStr] = raw.split('?');
  const segs = pathStr.split('/').filter(Boolean);

  let matched = null, params = {};
  for (const r of routes) {
    const p = matchRoute(segs, r.path);
    if (p) { matched = r; params = p; break; }
  }

  if (!matched) { navigate(segs.length ? 'home' : (currentUser() ? 'home' : 'auth')); return; }
  if (matched.auth && !currentUser()) { navigate('auth'); return; }
  if (!matched.auth && matched.path === 'auth' && currentUser()) { navigate('home'); return; }

  if (typeof cleanup === 'function') {
    try { cleanup(); } catch (e) { console.warn('cleanup failed', e); }
    cleanup = null;
  }

  const query = Object.fromEntries(new URLSearchParams(queryStr || ''));
  window.scrollTo({ top: 0 });
  outlet.innerHTML = `<div class="page">${spinner()}</div>`;
  const container = el('<div class="page fade-in"></div>');
  outlet.innerHTML = '';
  outlet.appendChild(container);

  try {
    cleanup = (await matched.view(container, params, query)) || null;
  } catch (err) {
    console.error('View render failed:', err);
    container.innerHTML = `
      <div class="clay-card clay-card--pad-lg" style="max-width:520px;margin:40px auto;text-align:center">
        <div class="clay-card__icon clay-card__icon--error" style="margin-inline:auto;margin-bottom:12px">${icon('x')}</div>
        <h2 class="clay-card__title">${esc(t('common.error'))}</h2>
        <p class="clay-card__desc">${esc(err?.message || String(err))}</p>
        <button class="clay-btn clay-btn--primary mt-16" id="retry-view">${icon('refresh')} ${esc(t('common.retry'))}</button>
      </div>`;
    container.querySelector('#retry-view').addEventListener('click', () => refresh());
  }

  lastSeg = segs[0] || 'auth';
  document.dispatchEvent(new CustomEvent('sb:route', { detail: lastSeg }));
}

export function activeSegment() { return lastSeg; }
