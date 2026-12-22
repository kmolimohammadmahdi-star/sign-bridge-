/* ============================================================
   SignBridge – sms.js
   Exam report SMS. Real delivery only through the backend
   (which talks to an SMS provider). Honest states:
   pending / sent / failed / not_configured, duplicate blocking,
   retry support and full local logging.
   ============================================================ */

import { BACKEND } from './config.js';
import { t, L, esc, faNum, fmtDateTime } from './i18n.js';
import { icon, toast, openModal, el } from './ui.js';
import { db } from './database.js';
import { currentUser, backendHealth } from './auth.js';
import { getStage } from './questions.js';

/* ---------------- report text builder ---------------- */

export function buildReportText(result) {
  const stage = getStage(result.stageId);
  const lines = [];
  lines.push(`${t('sms.reportTitle')}`);
  lines.push(`${t('exam.stageLabel')}: ${L(stage?.title || result.stageTitle || '')}`);
  lines.push(`${t('common.date')}: ${fmtDateTime(result.date)}`);
  lines.push(`${t('common.questions')}: ${faNum(result.total)}`);
  lines.push(`${t('exam.correctCount')}: ${faNum(result.correct)}`);
  lines.push(`${t('exam.wrongCount')}: ${faNum(result.wrong)}`);
  lines.push('———');
  for (const d of result.details) {
    lines.push(`${faNum(d.number)}. ${L(d.topic || '')}`);
    lines.push(`${t('exam.yourAnswer')}: ${d.chosenText} | ${t('exam.correctAnswer')}: ${d.correctText} (${d.correct ? '✓' : '✗'})`);
  }
  lines.push('———');
  lines.push(`${t('common.score')}: ${faNum(result.score)}٪`);
  lines.push('SignBridge');
  return lines.join('\n');
}

/* ---------------- send pipeline ---------------- */

async function postReport(result, phone, reportText) {
  const health = await backendHealth();
  if (!health.configured || !health.ok) {
    const e = new Error('sms_not_configured'); e.code = 'not_configured'; throw e;
  }
  const base = BACKEND.configured() ? BACKEND.baseURL.replace(/\/+$/, '') : '';
  let res;
  try {
    res = await fetch(base + BACKEND.endpoints.smsReport, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(currentUser()?.token ? { Authorization: 'Bearer ' + currentUser().token } : {}) },
      body: JSON.stringify({ examResultId: result.id, phone, report: reportText, score: result.score, stageId: result.stageId }),
    });
  } catch {
    const e = new Error('network'); e.code = 'network'; throw e;
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const e = new Error(data.error || 'http_' + res.status);
    e.code = data.code || 'http_' + res.status;
    throw e;
  }
  return data;
}

export async function sendExamReport(result) {
  const user = currentUser();

  /* 1) validations — honest failures, no fake success */
  if (!user || user.isGuest || !user.phone) {
    toast(t('sms.noPhone'), 'error');
    return false;
  }
  const settings = await db.getSettings(user.id);
  if (settings.smsEnabled === false) {
    openModal({
      title: t('settings.smsSection'),
      bodyHtml: `<div class="clay-callout clay-callout--warning">${icon('info')} <span>${esc(t('settings.smsNote'))}</span></div>`,
    });
    return false;
  }

  /* 2) duplicate protection — one report per exam result */
  const existing = await db.smsLogByResult(result.id);
  if (existing && (existing.status === 'sent' || existing.status === 'pending')) {
    toast(t('sms.duplicate'), 'info', 4000);
    return false;
  }

  const reportText = buildReportText(result);

  const health = await backendHealth();
  if (!health.configured || !health.ok) {
    const log = await db.addSmsLog({
      userId: user.id, examResultId: result.id, phone: user.phone,
      report: reportText, status: 'not_configured', attempts: (existing?.attempts || 0) + 1, error: 'backend_not_configured',
    });
    toast(t('sms.notConfigured'), 'error', 6000);
    document.dispatchEvent(new CustomEvent('sb:smslog', { detail: log }));
    return false;
  }

  const log = await db.addSmsLog({
    userId: user.id, examResultId: result.id, phone: user.phone,
    report: reportText, status: 'pending', attempts: (existing?.attempts || 0) + 1, error: null,
  });
  document.dispatchEvent(new CustomEvent('sb:smslog', { detail: log }));
  toast(t('sms.queued'), 'info');

  try {
    await postReport(result, user.phone, reportText);
    log.status = 'sent';
    log.error = null;
    log.sentAt = Date.now();
    await db.updateSmsLog(log);
    toast(t('sms.sent'), 'success');
    document.dispatchEvent(new CustomEvent('sb:smslog', { detail: log }));
    return true;
  } catch (err) {
    const notConf = err.code === 'not_configured' || err.code === 'sms_not_configured';
    log.status = notConf ? 'not_configured' : 'failed';
    log.error = err.code || err.message;
    await db.updateSmsLog(log);
    toast(notConf ? t('sms.notConfigured') : t('sms.sendFailed') + ' — ' + err.message, 'error', 6000);
    document.dispatchEvent(new CustomEvent('sb:smslog', { detail: log }));
    return false;
  }
}

export async function retrySmsLog(logId) {
  const user = currentUser();
  const log = await db.get('smslogs', logId);
  if (!log || log.userId !== user.id) return;
  if (log.status === 'sent') { toast(t('sms.duplicate'), 'info'); return; }

  const health = await backendHealth();
  if (!health.configured || !health.ok) {
    log.status = 'not_configured';
    log.attempts = (log.attempts || 0) + 1;
    log.error = 'backend_not_configured';
    await db.updateSmsLog(log);
    toast(t('sms.notConfigured'), 'error', 6000);
    document.dispatchEvent(new CustomEvent('sb:smslog', { detail: log }));
    return;
  }

  log.status = 'pending';
  log.attempts = (log.attempts || 0) + 1;
  await db.updateSmsLog(log);
  try {
    await postReport(
      { id: log.examResultId, date: log.date, score: log.score, stageId: log.stageId, details: [] },
      log.phone,
      log.report
    );
    log.status = 'sent';
    log.sentAt = Date.now();
    await db.updateSmsLog(log);
    toast(t('sms.sent'), 'success');
  } catch (err) {
    const notConf = err.code === 'not_configured' || err.code === 'sms_not_configured';
    log.status = notConf ? 'not_configured' : 'failed';
    log.error = err.code || err.message;
    await db.updateSmsLog(log);
    toast(notConf ? t('sms.notConfigured') : t('sms.sendFailed'), 'error', 6000);
  }
  document.dispatchEvent(new CustomEvent('sb:smslog', { detail: log }));
}

/* ---------------- permission prompt ---------------- */

export function askSendReport(result) {
  const user = currentUser();
  if (!user || user.isGuest || !user.phone) return; // nothing to send to — no fake promises

  const m = openModal({
    title: t('exam.smsTitle'),
    bodyHtml: `
      <div class="clay-callout clay-callout--info mb-8">${icon('sms')} <span>${esc(t('exam.smsDesc'))}</span></div>
      <div class="list-row" style="background:rgba(255,255,255,.6);box-shadow:none">
        <div class="list-row__icon">${icon('phone')}</div>
        <div class="grow">
          <div class="list-row__title">${esc(t('settings.smsPhone'))}</div>
          <div class="list-row__sub" style="direction:ltr;unicode-bidi:embed">${esc(user.phone)}</div>
        </div>
      </div>
      <details class="mt-8 text-xs text-soft" style="line-height:2">
        <summary>${esc(t('sms.reportTitle'))}</summary>
        <pre style="white-space:pre-wrap;font-family:inherit">${esc(buildReportText(result))}</pre>
      </details>`,
    actionsHtml: `
      <button class="clay-btn" data-skip>${esc(t('exam.smsSkip'))}</button>
      <button class="clay-btn clay-btn--primary" data-send>${icon('send')} ${esc(t('exam.smsSend'))}</button>`,
  });

  m.root.querySelector('[data-skip]').addEventListener('click', () => m.close());
  m.root.querySelector('[data-send]').addEventListener('click', async () => {
    m.close();
    await sendExamReport(result);
  });
}

/* status label helper used by history tab */
export function smsStatusChip(status) {
  const map = {
    sent: ['sent', t('sms.statusSent')],
    failed: ['failed', t('sms.statusFailed')],
    pending: ['pending', t('sms.statusPending')],
    not_configured: ['not_configured', t('sms.statusNotConfigured')],
  };
  const [cls, label] = map[status] || map.pending;
  return `<span class="sms-log-status sms-log-status--${cls}">${esc(label)}</span>`;
}
