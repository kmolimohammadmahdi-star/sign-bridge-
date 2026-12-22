/* ============================================================
   SignBridge – questions.js
   Shared question-bank data layer (stages / questions / lessons)
   + the «بارم سوالات» (Question Bank) views.

   One single source of truth: education, exams and the bank all
   read from here, so IDs, numbers and content always match.
   ============================================================ */

import { db, QSTATUS, recordAnswer } from './database.js';
import { t, L, faNum } from './i18n.js';
import { el, icon, esc, toast, openModal, emptyState, statusChip, spinner } from './ui.js';
import { currentUser } from './auth.js';
import { navigate } from './router.js';

/* ---------------- data layer ---------------- */

let stages = [], questions = [], lessons = [], loaded = false;

export async function ensureData() {
  if (loaded) return;
  const [s, q, l] = await Promise.all([
    fetch('./data/stages.json').then((r) => r.json()),
    fetch('./data/questions.json').then((r) => r.json()),
    fetch('./data/lessons.json').then((r) => r.json()),
  ]);
  stages = s; questions = q; lessons = l; loaded = true;
}

export const getStages = () => [...stages].sort((a, b) => a.order - b.order);
export const getStage = (id) => stages.find((x) => x.id === id) || null;
export const getQuestions = () => questions;
export const getQuestion = (id) => questions.find((q) => q.id === id) || null;
export const getLessons = () => lessons;
export const getLesson = (id) => lessons.find((l) => l.id === id) || null;

export function getQuestionsOfStage(stageId) {
  return questions.filter((q) => q.stageId === stageId).sort((a, b) => a.number - b.number);
}
export function getLessonsOfStage(stageId) {
  return lessons.filter((l) => l.stageId === stageId).sort((a, b) => a.order - b.order);
}
export function questionsOfLesson(lessonId) {
  return questions.filter((q) => q.lessonId === lessonId).sort((a, b) => a.number - b.number);
}
export function countStageQuestions(stageId) { return getQuestionsOfStage(stageId).length; }

/* ---------------- learning-status helpers ---------------- */

export async function statusMapFor(userId) {
  const rows = await db.questionProgressOf(userId);
  const map = {};
  for (const r of rows) map[r.questionId] = r.status;
  return map;
}

export async function getQuestionStatus(userId, questionId) {
  const rec = await db.getQuestionProgress(userId, questionId);
  return rec?.status || QSTATUS.UNSEEN;
}

/** Used by the exam engine after each answer (rule engine lives in database.js) */
export async function applyAnswer(userId, questionId, correct) {
  return recordAnswer(userId, questionId, correct);
}

/* ============================================================
   VIEW 1: stage list of the question bank
   ============================================================ */

export async function renderBaremStages(root) {
  const user = currentUser();
  const statusMap = await statusMapFor(user.id);

  const stageRows = getStages().map((st) => {
    const qs = getQuestionsOfStage(st.id);
    const counts = { learned: 0, needs_review: 0, unseen: 0 };
    qs.forEach((q) => { counts[statusMap[q.id] || QSTATUS.UNSEEN]++; });
    return `
      <div class="list-row clay-card--click" data-stage="${st.id}" role="button" tabindex="0">
        <div class="stage-row__num">${faNum(st.order)}</div>
        <div class="grow">
          <div class="list-row__title">${esc(L(st.title))}</div>
          <div class="list-row__sub">${faNum(qs.length)} ${esc(t('common.questions'))}</div>
        </div>
        <div class="col" style="gap:4px;align-items:flex-end">
          <span class="clay-chip clay-chip--success">${faNum(counts.learned)}</span>
          <span class="clay-chip clay-chip--warning">${faNum(counts.needs_review)}</span>
        </div>
        <span class="text-soft">${icon('chevron', 'icon icon-flip')}</span>
      </div>`;
  }).join('');

  root.innerHTML = `
    <h1 class="page__title">${esc(t('barem.title'))}</h1>
    <p class="page__subtitle">${esc(t('barem.subtitle'))}</p>
    <h2 class="section-title">${icon('list')} ${esc(t('barem.stagesTitle'))}</h2>
    ${stageRows || emptyState('list', t('common.empty'))}
  `;

  root.querySelectorAll('[data-stage]').forEach((row) => {
    const go = () => navigate('barem/' + row.dataset.stage);
    row.addEventListener('click', go);
    row.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
  });
}

/* ============================================================
   VIEW 2: questions of a stage (number, topic, status, help card)
   ============================================================ */

export async function renderBaremStage(root, params) {
  const stage = getStage(params.stageId);
  if (!stage) { root.innerHTML = emptyState('info', t('common.empty')); return; }

  const user = currentUser();
  const statusMap = await statusMapFor(user.id);
  const qs = getQuestionsOfStage(stage.id);

  const rows = qs.map((q) => {
    const status = statusMap[q.id] || QSTATUS.UNSEEN;
    return `
      <div class="q-item">
        <div class="q-item__num">${faNum(q.number)}</div>
        <div class="grow">
          <div class="q-item__topic">${esc(L(q.topic))}</div>
          <div class="q-item__text">${esc(L(q.text))}</div>
        </div>
        ${statusChip(status)}
        <button class="q-help-btn" data-help="${q.id}" aria-label="${esc(t('barem.helpTitle'))}" title="${esc(t('barem.helpTitle'))}">${icon('help')}</button>
      </div>`;
  }).join('');

  root.innerHTML = `
    <div class="row row--between row--wrap mb-8">
      <div>
        <h1 class="page__title">${esc(t('barem.title'))} — ${esc(L(stage.title))}</h1>
        <p class="page__subtitle">${faNum(qs.length)} ${esc(t('common.questions'))}</p>
      </div>
      <button class="clay-btn clay-btn--sm" id="back-stages">${icon('chevron', 'icon icon-flip')} ${esc(t('common.back'))}</button>
    </div>
    ${qs.length ? `<div class="col" style="gap:12px">${rows}</div>` : emptyState('list', t('barem.noQuestions'))}
  `;

  root.querySelector('#back-stages').addEventListener('click', () => navigate('barem'));
  root.querySelectorAll('[data-help]').forEach((btn) => {
    btn.addEventListener('click', () => openQuestionHelp(btn.dataset.help, stage.id));
  });
}

/* ---------------- question help card (Claymorphism modal) ---------------- */

export function openQuestionHelp(questionId, stageId) {
  const q = getQuestion(questionId);
  if (!q) return;
  const lesson = q.lessonId ? getLesson(q.lessonId) : null;

  const body = `
    <div class="clay-callout clay-callout--accent mb-8">${icon('bulb')} <span>${esc(L(q.help?.concept || ''))}</span></div>
    <div class="list-row" style="box-shadow:none;background:rgba(255,255,255,.6)">
      <div class="list-row__icon" style="background:linear-gradient(135deg,var(--c-success),#3d9e6d)">${icon('bulb')}</div>
      <div class="grow">
        <div class="list-row__title">${esc(t('barem.tip'))}</div>
        <div class="list-row__sub">${esc(L(q.help?.tip || ''))}</div>
      </div>
    </div>
    <div class="list-row mt-8" style="box-shadow:none;background:rgba(255,255,255,.6)">
      <div class="list-row__icon clay-card__icon--accent" style="background:linear-gradient(135deg,var(--c-accent),var(--c-accent-deep))">${icon('book')}</div>
      <div class="grow">
        <div class="list-row__title">${esc(t('barem.whatToLearn'))}</div>
        <div class="list-row__sub">${esc(L(q.help?.whatToLearn || ''))}</div>
      </div>
    </div>
    ${lesson ? '' : `<div class="clay-callout clay-callout--warning mt-8">${icon('info')} <span>${esc(t('learn.needsExpert'))}</span></div>`}
  `;

  const m = openModal({
    title: `${faNum(q.number)}. ${esc(L(q.topic))}`,
    bodyHtml: body,
    actionsHtml: lesson
      ? `<button class="clay-btn clay-btn--accent" data-review>${icon('eye')} ${esc(t('barem.reviewBtn'))}</button>`
      : '',
  });

  const rev = m.root.querySelector('[data-review]');
  if (rev) rev.addEventListener('click', () => { m.close(); navigate('lesson/' + lesson.id); });
}
