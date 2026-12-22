/* ============================================================
   SignBridge – home.js
   Home screen: greeting, progress, stats and quick access
   cards to every section.
   ============================================================ */

import { t, L, esc, faNum, fmtDateTime } from './i18n.js';
import { icon, el, progressRing, emptyState } from './ui.js';
import { currentUser } from './auth.js';
import { navigate } from './router.js';
import { overallProgress, lastActivity, lessonsLearnedCount } from './progress.js';
import { db } from './database.js';

const CARDS = [
  ['detect', 'detect', 'home.detectDesc', 'clay-card__icon--primary'],
  ['learn', 'book', 'home.learnDesc', 'clay-card__icon--accent'],
  ['exam', 'clipboard', 'home.examDesc', 'clay-card__icon--success'],
  ['barem', 'list', 'home.baremDesc', 'clay-card__icon--warning'],
  ['history', 'clock', 'home.historyDesc', 'clay-card__icon--accent'],
  ['settings', 'gear', 'home.settingsDesc', 'clay-card__icon--primary'],
];

export async function renderHome(root) {
  const user = currentUser();
  const [prog, last, lessonsDone, exams] = await Promise.all([
    overallProgress(user.id),
    lastActivity(user.id),
    lessonsLearnedCount(user.id),
    db.examResultsOf(user.id),
  ]);

  root.innerHTML = `
    <div class="home-hero">
      <div class="grow">
        <h1 class="home-hero__hi">${esc(t('home.welcome'))}، ${esc(user.name || t('common.guest'))} 👋</h1>
        <p class="home-hero__slogan">${esc(t('app.tagline'))} — ${esc(t('app.slogan'))}</p>
      </div>
      <div class="home-hero__ring">${progressRing(prog.percent, 92)}</div>
    </div>

    ${user.isGuest ? `<div class="clay-callout clay-callout--info mt-16">${icon('info')} <span>${esc(t('auth.guestInfo'))}</span></div>` : ''}

    <div class="home-stats">
      <div class="clay-card stat-card">
        <div class="stat-card__num">${faNum(exams.length)}</div>
        <div class="stat-card__label">${esc(t('home.examsTaken'))}</div>
      </div>
      <div class="clay-card stat-card">
        <div class="stat-card__num">${faNum(lessonsDone)}</div>
        <div class="stat-card__label">${esc(t('home.lessonsDone'))}</div>
      </div>
      <div class="clay-card stat-card">
        <div class="stat-card__num">${faNum(prog.needsReview)}</div>
        <div class="stat-card__label">${esc(t('home.reviewNeeded'))}</div>
      </div>
      <div class="clay-card stat-card">
        <div class="stat-card__num text-sm" style="font-size:0.95rem;padding-top:10px;line-height:1.9">${last ? esc(fmtDateTime(last)) : esc(t('home.never'))}</div>
        <div class="stat-card__label">${esc(t('home.lastActivity'))}</div>
      </div>
    </div>

    <h2 class="section-title">${icon('star')} ${esc(t('home.quickTitle'))}</h2>
    <div class="home-grid">
      ${CARDS.map(([route, ic, descKey, iconCls]) => `
        <div class="clay-card clay-card--click action-card" data-go="${route}" role="button" tabindex="0">
          <div class="clay-card__icon ${iconCls}">${icon(ic, 'icon icon--lg')}</div>
          <div>
            <div class="clay-card__title" style="font-size:var(--fs-md)">${esc(t('nav.' + route))}</div>
            <p class="clay-card__desc">${esc(t(descKey))}</p>
          </div>
        </div>`).join('')}
    </div>
  `;

  root.querySelectorAll('[data-go]').forEach((card) => {
    const go = () => navigate(card.dataset.go);
    card.addEventListener('click', go);
    card.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
  });
}
