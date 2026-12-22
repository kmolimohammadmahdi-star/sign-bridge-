/* ============================================================
   SignBridge – history.js
   History & progress: exams, detections, lessons, questions
   needing review, SMS logs. Per-record delete + section clear.
   ============================================================ */

import { t, L, esc, faNum, fmtDateTime } from './i18n.js';
import { icon, emptyState, progressRing, confirmDialog, toast } from './ui.js';
import { currentUser } from './auth.js';
import { navigate } from './router.js';
import { db, QSTATUS } from './database.js';
import { overallProgress } from './progress.js';
import { getQuestion, getStage, statusMapFor } from './questions.js';
import { smsStatusChip, retrySmsLog } from './sms.js';

const TABS = ['exams', 'detections', 'education', 'review', 'sms'];

export async function renderHistory(root) {
  const user = currentUser();
  let tab = 'exams';

  const prog = await overallProgress(user.id);

  root.innerHTML = `
    <h1 class="page__title">${esc(t('history.title'))}</h1>
    <p class="page__subtitle">${esc(t('history.subtitle'))}</p>

    <div class="clay-card row" style="gap:16px;flex-wrap:wrap">
      ${progressRing(prog.percent, 84)}
      <div class="grow">
        <div class="list-row__title">${esc(t('history.progress'))}</div>
        <div class="row row--wrap mt-8" style="gap:8px">
          <span class="clay-chip clay-chip--success">${esc(t('barem.statusLearned'))}: ${faNum(prog.learned)}</span>
          <span class="clay-chip clay-chip--warning">${esc(t('barem.statusNeedsReview'))}: ${faNum(prog.needsReview)}</span>
          <span class="clay-chip">${esc(t('barem.statusUnseen'))}: ${faNum(prog.unseen)}</span>
        </div>
      </div>
      <button class="clay-btn clay-btn--sm clay-btn--accent" id="goto-barem">${icon('list')} ${esc(t('history.goToBarem'))}</button>
    </div>

    <div class="clay-tabs mt-16" role="tablist">
      ${TABS.map((tb) => `<button class="clay-tab" data-tab="${tb}">${esc(t('history.tab' + tb[0].toUpperCase() + tb.slice(1)))}</button>`).join('')}
    </div>
    <div id="tab-body" class="mt-16"></div>
  `;

  const body = root.querySelector('#tab-body');
  root.querySelector('#goto-barem').addEventListener('click', () => navigate('barem'));

  root.querySelectorAll('[data-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      tab = btn.dataset.tab;
      root.querySelectorAll('[data-tab]').forEach((b) => b.classList.toggle('is-active', b.dataset.tab === tab));
      paint(tab);
    });
  });
  root.querySelector('[data-tab="exams"]').classList.add('is-active');

  async function paint(which) {
    body.innerHTML = `<div class="clay-loader"><span class="clay-spinner"></span><span>${esc(t('common.loading'))}</span></div>`;
    if (which === 'exams') await paintExams(body, user);
    else if (which === 'detections') await paintDetections(body, user);
    else if (which === 'education') await paintEducation(body, user);
    else if (which === 'review') await paintReview(body, user);
    else if (which === 'sms') await paintSms(body, user);
  }

  /* ---------- exams ---------- */
  async function paintExams(body, user) {
    const rows = await db.examResultsOf(user.id);
    if (!rows.length) { body.innerHTML = emptyState('clipboard', t('history.emptyExams')); return; }

    const stageName = (id) => L(getStage(id)?.title || id);
    body.innerHTML = rows.map((r) => `
      <div class="history-item">
        <div class="stage-row__num" style="background:linear-gradient(135deg,var(--c-primary),var(--c-primary-deep))">${faNum(r.score)}٪</div>
        <div class="grow">
          <div class="list-row__title">${esc(stageName(r.stageId))}</div>
          <div class="list-row__sub">${esc(fmtDateTime(r.date))} · ${faNum(r.correct)}/${faNum(r.total)} ✓</div>
        </div>
        <button class="history-item__del" data-del="${r.id}" title="${esc(t('history.deleteItem'))}">${icon('trash')}</button>
      </div>`).join('');

    body.querySelectorAll('[data-del]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (!(await confirmDialog(t('common.deleteConfirmTitle'), t('common.deleteConfirmMsg'), t('common.delete'), 'clay-btn--danger'))) return;
        await db.delExamResult(btn.dataset.del);
        toast(t('common.success'), 'success');
        paint('exams');
      });
    });

    addClearButton(body, async () => {
      for (const r of rows) await db.delExamResult(r.id);
      toast(t('common.success'), 'success');
      paint('exams');
    });
  }

  /* ---------- detections ---------- */
  async function paintDetections(body, user) {
    const rows = await db.detectionsOf(user.id);
    if (!rows.length) { body.innerHTML = emptyState('camera', t('history.emptyDetections')); return; }

    body.innerHTML = rows.map((r) => `
      <div class="history-item">
        <div class="list-row__icon" style="background:linear-gradient(135deg,var(--c-accent),var(--c-accent-deep))">${icon('hand')}</div>
        <div class="grow">
          <div class="list-row__title">${esc(L(r.gestureTitle || r.gesture || ''))}</div>
          <div class="list-row__sub">${esc(t('history.detectedAt'))}: ${esc(fmtDateTime(r.date))} · ${esc(t('detect.confidence'))}: ${faNum(Math.round((r.confidence || 0) * 100))}٪</div>
        </div>
        <button class="history-item__del" data-del="${r.id}" title="${esc(t('history.deleteItem'))}">${icon('trash')}</button>
      </div>`).join('');

    body.querySelectorAll('[data-del]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (!(await confirmDialog(t('common.deleteConfirmTitle'), t('common.deleteConfirmMsg'), t('common.delete'), 'clay-btn--danger'))) return;
        await db.delDetection(Number(btn.dataset.del));
        toast(t('common.success'), 'success');
        paint('detections');
      });
    });

    addClearButton(body, async () => {
      for (const r of rows) await db.delDetection(r.id);
      toast(t('common.success'), 'success');
      paint('detections');
    });
  }

  /* ---------- education ---------- */
  async function paintEducation(body, user) {
    const rows = (await db.eduProgressOf(user.id)).sort((a, b) => b.lastViewedAt - a.lastViewedAt);
    if (!rows.length) { body.innerHTML = emptyState('book', t('history.emptyEducation')); return; }

    const { getLesson } = await import('./questions.js');
    body.innerHTML = rows.map((r) => {
      const lesson = getLesson(r.lessonId);
      return `
      <div class="history-item">
        <div class="list-row__icon">${icon('book')}</div>
        <div class="grow">
          <div class="list-row__title">${esc(L(lesson?.title || r.lessonId))}</div>
          <div class="list-row__sub">${esc(t('history.viewedAt'))}: ${esc(fmtDateTime(r.lastViewedAt))}</div>
        </div>
        ${r.learned ? '<span class="clay-chip clay-chip--success">' + icon('check') + '</span>' : ''}
        <button class="history-item__del" data-del="${r.id}" title="${esc(t('history.deleteItem'))}">${icon('trash')}</button>
      </div>`;
    }).join('');

    body.querySelectorAll('[data-del]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (!(await confirmDialog(t('common.deleteConfirmTitle'), t('common.deleteConfirmMsg'), t('common.delete'), 'clay-btn--danger'))) return;
        await db.delEduProgress(btn.dataset.del);
        toast(t('common.success'), 'success');
        paint('education');
      });
    });

    addClearButton(body, async () => {
      for (const r of rows) await db.delEduProgress(r.id);
      toast(t('common.success'), 'success');
      paint('education');
    });
  }

  /* ---------- questions needing review ---------- */
  async function paintReview(body, user) {
    const prog = await overallProgress(user.id);
    if (!prog.needsReviewIds.length) { body.innerHTML = emptyState('check', t('history.emptyReview')); return; }

    body.innerHTML = prog.needsReviewIds.map((qid) => {
      const q = getQuestion(qid);
      return `
        <div class="q-item" data-qid="${qid}">
          <div class="q-item__num">${faNum(q?.number || 0)}</div>
          <div class="grow">
            <div class="q-item__topic">${esc(L(q?.topic || qid))}</div>
            <div class="q-item__text">${esc(L(q?.text || ''))}</div>
          </div>
          <span class="status-chip status-chip--needs_review">${esc(t('barem.statusNeedsReview'))}</span>
          <button class="q-help-btn" data-help="${qid}" title="${esc(t('barem.helpTitle'))}">${icon('help')}</button>
        </div>`;
    }).join('');

    const { openQuestionHelp } = await import('./questions.js');
    body.querySelectorAll('[data-help]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const q = getQuestion(btn.dataset.help);
        if (q) openQuestionHelp(q.id, q.stageId);
      });
    });

    body.insertAdjacentHTML('beforeend', `
      <div class="row mt-16"><button class="clay-btn clay-btn--accent" id="goto-barem2">${icon('list')} ${esc(t('history.goToBarem'))}</button></div>`);
    body.querySelector('#goto-barem2').addEventListener('click', () => navigate('barem'));
  }

  function statusChipHtml(status) { /* kept for future reuse */
    const map = { learned: 'status-chip--learned', needs_review: 'status-chip--needs_review', unseen: 'status-chip--unseen' };
    const labels = { learned: t('barem.statusLearned'), needs_review: t('barem.statusNeedsReview'), unseen: t('barem.statusUnseen') };
    return `<span class="status-chip ${map[status]}">${esc(labels[status])}</span>`;
  }

  /* ---------- sms ---------- */
  async function paintSms(body, user) {
    const rows = await db.smsLogsOf(user.id);
    if (!rows.length) { body.innerHTML = emptyState('sms', t('history.emptySms')); return; }

    body.innerHTML = rows.map((r) => `
      <div class="history-item">
        <div class="list-row__icon" style="background:linear-gradient(135deg,var(--c-success),#3d9e6d)">${icon('sms')}</div>
        <div class="grow">
          <div class="list-row__title">${esc(t('sms.reportTitle'))} — <span style="direction:ltr;unicode-bidi:embed">${esc(r.phone || '')}</span></div>
          <div class="list-row__sub">${esc(fmtDateTime(r.date))} · ${esc(t('common.retry'))}: ${faNum(r.attempts || 1)}</div>
          ${r.error && r.status !== 'sent' ? `<div class="text-xs text-soft" style="direction:ltr">${esc(r.error)}</div>` : ''}
        </div>
        ${smsStatusChip(r.status)}
        ${r.status !== 'sent' ? `<button class="history-item__del" style="background:var(--c-primary-soft);color:var(--c-primary-deep)" data-retry="${r.id}" title="${esc(t('sms.retryBtn'))}">${icon('refresh')}</button>` : ''}
        <button class="history-item__del" data-del="${r.id}" title="${esc(t('history.deleteItem'))}">${icon('trash')}</button>
      </div>`).join('');

    body.querySelectorAll('[data-retry]').forEach((btn) => {
      btn.addEventListener('click', () => retrySmsLog(Number(btn.dataset.retry)));
    });
    body.querySelectorAll('[data-del]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (!(await confirmDialog(t('common.deleteConfirmTitle'), t('common.deleteConfirmMsg'), t('common.delete'), 'clay-btn--danger'))) return;
        await db.delSmsLog(Number(btn.dataset.del));
        toast(t('common.success'), 'success');
        paint('sms');
      });
    });

    document.addEventListener('sb:smslog', function onLog() {
      document.removeEventListener('sb:smslog', onLog);
      paint('sms');
    });

    addClearButton(body, async () => {
      for (const r of rows) await db.delSmsLog(r.id);
      toast(t('common.success'), 'success');
      paint('sms');
    });
  }

  function addClearButton(body, onClear) {
    body.insertAdjacentHTML('beforeend', `
      <div class="row mt-16"><button class="clay-btn clay-btn--danger clay-btn--sm" id="clear-sec">${icon('trash')} ${esc(t('history.clearSection'))}</button></div>`);
    body.querySelector('#clear-sec').addEventListener('click', async () => {
      if (!(await confirmDialog(t('common.deleteConfirmTitle'), t('common.deleteConfirmMsg'), t('common.clearAll'), 'clay-btn--danger'))) return;
      await onClear();
    });
  }

  await paint('exams');
}
