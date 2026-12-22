/* ============================================================
   SignBridge – education.js
   Learn section: stage list (+search), stage lessons, and the
   full lesson page with practice that updates question status.
   ============================================================ */

import { t, L, esc, faNum } from './i18n.js';
import { icon, el, emptyState, progressBar, statusChip, toast } from './ui.js';
import { currentUser } from './auth.js';
import { navigate } from './router.js';
import { db, markLearnedByLessonPractice, QSTATUS } from './database.js';
import {
  getStages, getStage, getLessonsOfStage, getLesson, getLessons,
  questionsOfLesson, statusMapFor,
} from './questions.js';
import { runLessonPractice } from './exams.js';

/* ---------- shared card renderer ---------- */

function lessonCardHtml(l) {
  const thumb = l.media?.img
    ? `<img src="${l.media.img}" alt="" loading="lazy">`
    : esc(L(l.icon) || '📘');
  const expert = l.needsExpert ? `<span class="clay-chip clay-chip--warning mt-8">${esc(t('learn.needsExpert'))}</span>` : '';
  return `
    <div class="clay-card clay-card--click lesson-card" data-lesson="${l.id}" role="button" tabindex="0">
      <div class="lesson-card__thumb">${thumb}</div>
      <div class="grow">
        <div class="list-row__title">${esc(L(l.title))}</div>
        <div class="list-row__sub">${esc(L(l.summary || ''))}</div>
        ${expert}
      </div>
    </div>`;
}

function spinnerHtml() {
  return `<div class="clay-loader"><span class="clay-spinner"></span><span>${esc(t('common.loading'))}</span></div>`;
}

/* ---------- View 1: stages + search ---------- */

export async function renderLearnStages(root) {
  const user = currentUser();

  root.innerHTML = `
    <h1 class="page__title">${esc(t('learn.title'))}</h1>
    <p class="page__subtitle">${esc(t('learn.subtitle'))}</p>
    <div class="search-box mb-16">
      ${icon('search')}
      <input class="clay-input" id="learn-search" placeholder="${esc(t('learn.searchPlaceholder'))}">
    </div>
    <div id="learn-body">${spinnerHtml()}</div>
  `;

  const body = root.querySelector('#learn-body');
  const searchInput = root.querySelector('#learn-search');
  const eduRows = await db.eduProgressOf(user.id);
  const learnedSet = new Set(eduRows.filter((r) => r.learned).map((r) => r.lessonId));

  function paint(filterText = '') {
    const filter = filterText.trim().toLowerCase();

    if (filter) {
      const matches = getLessons().filter((l) =>
        (L(l.title) + ' ' + L(l.summary || '') + ' ' + L(l.description || '')).toLowerCase().includes(filter));
      body.innerHTML = matches.length
        ? `<div class="lesson-grid">${matches.map(lessonCardHtml).join('')}</div>`
        : emptyState('search', t('learn.searchEmpty'));
      return;
    }

    const stagesHtml = getStages().map((st) => {
      const lessons = getLessonsOfStage(st.id);
      const learnedCount = lessons.filter((l) => learnedSet.has(l.id)).length;
      const pct = lessons.length ? Math.round((learnedCount / lessons.length) * 100) : 0;
      return `
        <div class="list-row clay-card--click" data-stage="${st.id}" role="button" tabindex="0">
          <div class="stage-row__num">${faNum(st.order)}</div>
          <div class="grow">
            <div class="list-row__title">${esc(L(st.title))}</div>
            <div class="list-row__sub">${faNum(lessons.length)} ${esc(t('learn.lessonsCount'))} · ${faNum(st.questionCount || 0)} ${esc(t('common.questions'))}</div>
            <div class="mt-8">${progressBar(pct)}</div>
          </div>
          <span class="text-soft">${icon('chevron', 'icon icon-flip')}</span>
        </div>`;
    }).join('');

    body.innerHTML = stagesHtml || emptyState('list', t('common.empty'));
  }

  searchInput.addEventListener('input', (e) => paint(e.target.value));
  paint();

  body.addEventListener('click', (e) => {
    const stageRow = e.target.closest('[data-stage]');
    if (stageRow) navigate('learn/' + stageRow.dataset.stage);
    const lessonCard = e.target.closest('[data-lesson]');
    if (lessonCard) navigate('lesson/' + lessonCard.dataset.lesson);
  });
}

/* ---------- View 2: lessons of a stage ---------- */

export async function renderLearnStage(root, params) {
  const stage = getStage(params.stageId);
  if (!stage) { root.innerHTML = emptyState('info', t('common.empty')); return; }
  const user = currentUser();

  const lessons = getLessonsOfStage(stage.id);
  const rows = await db.eduProgressOf(user.id);
  const learnedSet = new Set(rows.filter((r) => r.learned).map((r) => r.lessonId));
  const learnedCount = lessons.filter((l) => learnedSet.has(l.id)).length;
  const pct = lessons.length ? Math.round((learnedCount / lessons.length) * 100) : 0;

  root.innerHTML = `
    <div class="row row--between row--wrap mb-8">
      <div>
        <h1 class="page__title">${esc(t('learn.title'))} — ${esc(L(stage.title))}</h1>
        <p class="page__subtitle">${esc(t('learn.progressLabel'))}: ${faNum(pct)}٪</p>
      </div>
      <button class="clay-btn clay-btn--sm" id="back-stages">${icon('chevron', 'icon icon-flip')} ${esc(t('learn.backToStages'))}</button>
    </div>
    ${progressBar(pct)}
    ${lessons.length
      ? `<div class="lesson-grid mt-16">${lessons.map(lessonCardHtml).join('')}</div>`
      : emptyState('book', t('learn.noLessons'))}
  `;

  root.querySelector('#back-stages').addEventListener('click', () => navigate('learn'));
  root.querySelectorAll('[data-lesson]').forEach((card) => {
    card.addEventListener('click', () => navigate('lesson/' + card.dataset.lesson));
    card.addEventListener('keydown', (e) => { if (e.key === 'Enter') navigate('lesson/' + card.dataset.lesson); });
  });
}

/* ---------- View 3: lesson detail ---------- */

export async function renderLesson(root, params) {
  const lesson = getLesson(params.lessonId);
  if (!lesson) { root.innerHTML = emptyState('info', t('common.empty')); return; }
  const user = currentUser();

  await db.setLessonViewed(user.id, lesson.id);
  const eduRec = (await db.eduProgressOf(user.id)).find((r) => r.lessonId === lesson.id);
  const related = questionsOfLesson(lesson.id);
  const sm0 = await statusMapFor(user.id);

  const mediaHtml = lesson.media?.img
    ? `<div class="lesson-media"><img src="${lesson.media.img}" alt="${esc(L(lesson.title))}"></div>`
    : `<div class="lesson-media" style="min-height:150px">
         <div class="clay-callout clay-callout--warning text-sm" style="max-width:460px">
           ${icon('video')} <span>${esc(t('learn.mediaPlaceholder'))}</span>
         </div>
       </div>`;

  root.innerHTML = `
    <div class="row row--between row--wrap mb-8">
      <h1 class="page__title" style="margin:0">${esc(L(lesson.title))}</h1>
      <button class="clay-btn clay-btn--sm" id="back-lesson">${icon('chevron', 'icon icon-flip')} ${esc(t('common.back'))}</button>
    </div>
    <p class="page__subtitle">${esc(L(lesson.summary || ''))}</p>

    ${mediaHtml}

    <div class="clay-card">
      <h2 class="section-title" style="margin-top:0">${icon('book')} ${esc(t('learn.whatLearn'))}</h2>
      <p style="margin:0">${esc(L(lesson.description || ''))}</p>
      ${lesson.howTo ? `<h2 class="section-title">${icon('hand')} ${esc(t('learn.howTo'))}</h2><p style="margin:0">${esc(L(lesson.howTo))}</p>` : ''}
      ${lesson.tips ? `<h2 class="section-title">${icon('bulb')} ${esc(t('learn.tips'))}</h2><p style="margin:0">${esc(L(lesson.tips))}</p>` : ''}
      ${lesson.example ? `<h2 class="section-title">${icon('star')} ${esc(t('learn.example'))}</h2><p style="margin:0">${esc(L(lesson.example))}</p>` : ''}
    </div>

    ${lesson.needsExpert ? `<div class="clay-callout clay-callout--warning mt-16">${icon('info')} <span>${esc(t('learn.needsExpert'))}</span></div>` : ''}

    <h2 class="section-title">${icon('list')} ${esc(t('learn.relatedQuestions'))}</h2>
    <div id="related-qs" class="col" style="gap:10px">
      ${related.map((q) => `
        <div class="q-item">
          <div class="q-item__num">${faNum(q.number)}</div>
          <div class="grow">
            <div class="q-item__topic">${esc(L(q.topic))}</div>
            <div class="q-item__text">${esc(L(q.text))}</div>
          </div>
          <span data-qchip="${q.id}">${statusChip(sm0[q.id] || QSTATUS.UNSEEN)}</span>
        </div>`).join('') || emptyState('list', t('common.empty'))}
    </div>

    <div class="row row--wrap mt-24">
      ${related.length ? `<button class="clay-btn clay-btn--accent" id="practice-btn">${icon('play')} ${esc(t('learn.practice'))}</button>` : ''}
      <button class="clay-btn ${eduRec?.learned ? 'clay-btn--success' : 'clay-btn--primary'}" id="learned-btn" ${eduRec?.learned ? 'disabled' : ''}>
        ${icon('check')} <span>${eduRec?.learned ? esc(t('learn.learnedDone')) : esc(t('learn.markLearned'))}</span>
      </button>
      ${lesson.poseId ? `<button class="clay-btn" id="try-camera-btn">${icon('camera')} ${esc(t('detect.title'))}</button>` : ''}
    </div>

    <div id="practice-area" class="mt-24"></div>
  `;

  root.querySelector('#back-lesson').addEventListener('click', () => {
    navigate('learn/' + lesson.stageId);
  });

  const learnedBtn = root.querySelector('#learned-btn');
  learnedBtn?.addEventListener('click', async () => {
    await db.setLessonLearned(user.id, lesson.id, true);
    toast(t('common.success'), 'success');
    learnedBtn.disabled = true;
    learnedBtn.classList.replace('clay-btn--primary', 'clay-btn--success');
    learnedBtn.innerHTML = `${icon('check')} <span>${esc(t('learn.learnedDone'))}</span>`;
  });

  root.querySelector('#try-camera-btn')?.addEventListener('click', () => navigate('detect'));

  const practiceBtn = root.querySelector('#practice-btn');
  practiceBtn?.addEventListener('click', async () => {
    practiceBtn.disabled = true;
    const area = root.querySelector('#practice-area');
    try {
      await runLessonPractice(area, related.map((q) => q.id), user.id);
      await markLearnedByLessonPractice(user.id, related.map((q) => q.id));
      toast(t('learn.practiceDone'), 'success');
      const sm = await statusMapFor(user.id);
      root.querySelectorAll('[data-qchip]').forEach((chip) => {
        const span = el(statusChip(sm[chip.dataset.qchip] || QSTATUS.UNSEEN));
        span.dataset.qchip = chip.dataset.qchip;
        chip.replaceWith(span);
      });
    } catch (err) {
      console.error(err);
      practiceBtn.disabled = false;
    }
  });
}
