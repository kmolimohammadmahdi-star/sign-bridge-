/* ============================================================
   SignBridge – exams.js
   Staged exam engine (shared by the exam section and lesson
   practice), result reporting and per-question status updates.
   ============================================================ */

import { t, L, esc, faNum, fmtDateTime } from './i18n.js';
import { icon, el, emptyState, progressRing, toast, confirmDialog, uid } from './ui.js';
import { currentUser } from './auth.js';
import { navigate } from './router.js';
import { db, recordAnswer } from './database.js';
import { getStages, getStage, getQuestionsOfStage, getQuestion, countStageQuestions } from './questions.js';
import { askSendReport } from './sms.js';

/* ============================================================
   Quiz engine
   ============================================================ */

function optionHtml(opt, letter) {
  const img = opt.img ? `<img src="${opt.img}" alt="">` : '';
  return `<span class="quiz-opt__letter">${faNum(letter)}</span>${img}<span>${esc(L(opt.text || ''))}</span>`;
}

function questionMediaHtml(q) {
  if (q.media?.img) return `<div class="quiz-media"><img src="${q.media.img}" alt=""></div>`;
  return '';
}

/**
 * Run an interactive quiz inside `container`.
 * opts: { onFinish(details, correctCount) -> Promise, exitable: bool, onExit }
 * Returns nothing; UI is self-contained.
 */
export function startQuiz(container, questions, opts = {}) {
  let idx = 0;
  let checked = false;
  const details = [];
  let correctCount = 0;

  function paintProgress() {
    return `
      <div class="quiz-head">
        <span class="clay-chip clay-chip--primary">${esc(t('exam.question'))} ${faNum(idx + 1)} ${esc(t('common.of'))} ${faNum(questions.length)}</span>
        <div class="row" style="gap:8px">
          <span class="clay-chip clay-chip--success">${icon('check')} ${faNum(correctCount)}</span>
          ${opts.exitable ? `<button class="clay-btn clay-btn--sm clay-btn--ghost" data-exit>${icon('x')} ${esc(t('common.finish'))}</button>` : ''}
        </div>
      </div>`;
  }

  function renderQuestion() {
    checked = false;
    const q = questions[idx];
    container.innerHTML = `
      ${paintProgress()}
      <div class="clay-card clay-card--pad-lg">
        <h2 class="quiz-question">${faNum(q.number)}. ${esc(L(q.text))}</h2>
        ${questionMediaHtml(q)}
        <div class="quiz-opts">
          ${q.options.map((opt, i) => `
            <button class="quiz-opt" data-i="${i}">${optionHtml(opt, i + 1)}</button>`).join('')}
        </div>
        <div id="quiz-feedback" class="mt-16"></div>
      </div>
    `;

    container.querySelectorAll('.quiz-opt').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (checked) return;
        checked = true;
        const chosen = Number(btn.dataset.i);
        const correct = chosen === q.correctIndex;
        if (correct) correctCount++;
        details.push({
          questionId: q.id, number: q.number, topic: q.topic,
          chosen, chosenText: L(q.options[chosen]?.text || ''),
          correctIndex: q.correctIndex, correctText: L(q.options[q.correctIndex]?.text || ''),
          correct,
        });

        container.querySelectorAll('.quiz-opt').forEach((b, i) => {
          b.disabled = true;
          if (i === q.correctIndex) b.classList.add('quiz-opt--correct');
          else if (i === chosen) b.classList.add('quiz-opt--wrong');
          else b.classList.add('quiz-opt--dim');
        });

        const fb = container.querySelector('#quiz-feedback');
        fb.innerHTML = `
          <div class="clay-callout ${correct ? 'clay-callout--info' : 'clay-callout--error'}">
            ${icon(correct ? 'check' : 'x')}
            <span>
              <b>${esc(correct ? t('common.true') : t('common.false'))} — ${esc(t('exam.correctAnswer'))}:</b>
              ${esc(L(q.options[q.correctIndex]?.text || ''))}
              ${q.help?.tip ? `<br><span class="text-xs">${esc(L(q.help.tip))}</span>` : ''}
            </span>
          </div>
          <button class="clay-btn clay-btn--primary clay-btn--block mt-8" id="quiz-next">
            ${idx === questions.length - 1 ? esc(t('exam.seeResult')) : esc(t('exam.nextQ'))} ${icon('chevron', 'icon icon-flip')}
          </button>`;
        fb.querySelector('#quiz-next').addEventListener('click', () => {
          idx++;
          if (idx >= questions.length) finish();
          else renderQuestion();
        });
        fb.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      });
    });

    container.querySelector('[data-exit]')?.addEventListener('click', async () => {
      const ok = await confirmDialog(t('exam.exitConfirm'), t('common.deleteConfirmMsg'), t('common.yes'), 'clay-btn--danger');
      if (ok && opts.onExit) opts.onExit();
    });
  }

  async function finish() {
    if (opts.onFinish) await opts.onFinish(details, correctCount);
  }

  renderQuestion();
}

/* ============================================================
   View: exam list (stages)
   ============================================================ */

export async function renderExamList(root) {
  const user = currentUser();
  const results = await db.examResultsOf(user.id);

  const rows = getStages().map((st) => {
    const count = countStageQuestions(st.id);
    const best = results.filter((r) => r.stageId === st.id)
      .sort((a, b) => b.score - a.score)[0];
    return `
      <div class="list-row">
        <div class="stage-row__num">${faNum(st.order)}</div>
        <div class="grow">
          <div class="list-row__title">${esc(L(st.title))}</div>
          <div class="list-row__sub">${faNum(count)} ${esc(t('common.questions'))}${best ? ` · ${esc(t('common.score'))}: ${faNum(best.score)}٪` : ''}</div>
        </div>
        <button class="clay-btn clay-btn--primary clay-btn--sm" data-start="${st.id}" ${count ? '' : 'disabled'}>${icon('play')} ${esc(t('exam.start'))}</button>
      </div>`;
  }).join('');

  root.innerHTML = `
    <h1 class="page__title">${esc(t('exam.title'))}</h1>
    <p class="page__subtitle">${esc(t('exam.subtitle'))}</p>
    <div class="clay-callout clay-callout--accent mb-16">${icon('info')} <span>${esc(t('exam.chooseStage'))}</span></div>
    ${rows || emptyState('list', t('exam.noQuestions'))}
  `;

  root.querySelectorAll('[data-start]').forEach((btn) => {
    btn.addEventListener('click', () => navigate('exam/' + btn.dataset.start));
  });
}

/* ============================================================
   View: exam run + result + SMS report offer
   ============================================================ */

export async function renderExamRun(root, params) {
  const stage = getStage(params.stageId);
  if (!stage) { root.innerHTML = emptyState('info', t('common.empty')); return; }
  const user = currentUser();
  const questions = getQuestionsOfStage(stage.id);

  if (!questions.length) {
    root.innerHTML = `<h1 class="page__title">${esc(L(stage.title))}</h1>${emptyState('list', t('exam.noQuestions'))}`;
    return;
  }

  root.innerHTML = `
    <h1 class="page__title">${esc(t('exam.title'))} — ${esc(L(stage.title))}</h1>
    <p class="page__subtitle">${esc(t('exam.subtitle'))}</p>
    <div id="exam-area"></div>
  `;
  const area = root.querySelector('#exam-area');

  const finishExam = async (details, correctCount) => {
    const total = questions.length;
    const score = Math.round((correctCount / total) * 100);
    const result = {
      id: uid('ex'),
      userId: user.id,
      stageId: stage.id,
      stageTitle: stage.title,
      date: Date.now(),
      total, correct: correctCount, wrong: total - correctCount,
      score,
      details,
    };

    /* persist result + update per-question learning status */
    await db.addExamResult(result);
    for (const d of details) {
      await recordAnswer(user.id, d.questionId, d.correct);
    }
    toast(t('exam.savedMsg'), 'success');

    renderResult(area, stage, result, questions);
    /* SMS report: always asks for permission first */
    askSendReport(result);
  };

  startQuiz(area, questions, { onFinish: finishExam, exitable: true, onExit: () => navigate('exam') });
}

function renderResult(area, stage, result, questions) {
  const verdict = result.score >= 80 ? t('exam.verdictGreat')
    : result.score >= 50 ? t('exam.verdictGood') : t('exam.verdictLow');

  area.innerHTML = `
    <div class="clay-card clay-card--pad-lg" style="text-align:center">
      <div class="clay-card__icon clay-card__icon--primary" style="margin-inline:auto;margin-bottom:10px">${icon('star')}</div>
      <h2 class="clay-card__title">${esc(t('exam.resultTitle'))}</h2>
      <div class="result-score">${faNum(result.score)}٪</div>
      <div class="result-verdict">${esc(verdict)}</div>
      <div class="row" style="justify-content:center;gap:10px;margin-top:10px;flex-wrap:wrap">
        <span class="clay-chip clay-chip--success">${esc(t('exam.correctCount'))}: ${faNum(result.correct)}</span>
        <span class="clay-chip clay-chip--error">${esc(t('exam.wrongCount'))}: ${faNum(result.wrong)}</span>
        <span class="clay-chip">${esc(t('common.date'))}: ${esc(fmtDateTime(result.date))}</span>
      </div>
    </div>

    <div class="clay-card mt-16">
      <h2 class="section-title" style="margin-top:0">${icon('list')} ${esc(t('exam.reviewList'))}</h2>
      <div class="review-list">
        ${result.details.map((d) => {
          const q = getQuestion(d.questionId);
          const media = q?.media?.img ? `<img src="${q.media.img}" alt="" style="width:56px;height:56px;object-fit:contain;border-radius:10px">` : '';
          return `
          <div class="review-item ${d.correct ? 'review-item--correct' : 'review-item--wrong'}">
            ${media}
            <div class="grow">
              <b>${faNum(d.number)}. ${esc(L(d.topic))}</b><br>
              <span class="text-xs">${esc(t('exam.yourAnswer'))}: ${esc(d.chosenText)} — ${esc(t('exam.correctAnswer'))}: ${esc(d.correctText)}</span>
            </div>
            <span class="clay-chip ${d.correct ? 'clay-chip--success' : 'clay-chip--error'}">${icon(d.correct ? 'check' : 'x')}</span>
          </div>`;
        }).join('')}
      </div>
    </div>

    <div class="row row--wrap mt-24">
      <button class="clay-btn clay-btn--primary" id="retry-exam">${icon('refresh')} ${esc(t('exam.retry'))}</button>
      <button class="clay-btn" id="goto-barem">${icon('list')} ${esc(t('history.goToBarem'))}</button>
      <button class="clay-btn clay-btn--ghost" id="back-exams">${icon('chevron', 'icon icon-flip')} ${esc(t('common.back'))}</button>
    </div>
  `;

  area.querySelector('#retry-exam').addEventListener('click', () => navigate('exam/' + stage.id));
  area.querySelector('#goto-barem').addEventListener('click', () => navigate('barem/' + stage.id));
  area.querySelector('#back-exams').addEventListener('click', () => navigate('exam'));
}

/* ============================================================
   Lesson practice (compact quiz; updates question status)
   ============================================================ */

export async function runLessonPractice(container, questionIds, userId) {
  const qs = questionIds.map((id) => getQuestion(id)).filter(Boolean);
  if (!qs.length) throw new Error('no questions for practice');

  return new Promise((resolve, reject) => {
    try {
      startQuiz(container, qs, {
        exitable: false,
        onFinish: async (details, correctCount) => {
          for (const d of details) await recordAnswer(userId, d.questionId, d.correct);
          container.innerHTML = `
            <div class="clay-card" style="text-align:center">
              <div class="result-score">${faNum(Math.round((correctCount / qs.length) * 100))}٪</div>
              <div class="row" style="justify-content:center;gap:10px;flex-wrap:wrap">
                <span class="clay-chip clay-chip--success">${esc(t('exam.correctCount'))}: ${faNum(correctCount)}</span>
                <span class="clay-chip clay-chip--error">${esc(t('exam.wrongCount'))}: ${faNum(qs.length - correctCount)}</span>
              </div>
              <button class="clay-btn clay-btn--ghost clay-btn--sm mt-16" id="practice-again">${icon('refresh')} ${esc(t('exam.retry'))}</button>
            </div>`;
          container.querySelector('#practice-again').addEventListener('click', () => {
            container.innerHTML = '';
            runLessonPractice(container, questionIds, userId).then(resolve).catch(reject);
          });
          resolve({ correctCount, total: qs.length });
        },
      });
    } catch (e) { reject(e); }
  });
}
