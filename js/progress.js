/* ============================================================
   SignBridge – progress.js
   Aggregated learning progress & activity stats (per account).
   ============================================================ */

import { db, QSTATUS } from './database.js';
import { getQuestions, getQuestionsOfStage, getLessonsOfStage } from './questions.js';

export async function overallProgress(userId) {
  const map = {};
  const rows = await db.questionProgressOf(userId);
  for (const r of rows) map[r.questionId] = r.status;

  const all = getQuestions();
  let learned = 0, needsReview = 0, unseen = 0;
  for (const q of all) {
    const s = map[q.id] || QSTATUS.UNSEEN;
    if (s === QSTATUS.LEARNED) learned++;
    else if (s === QSTATUS.NEEDS_REVIEW) needsReview++;
    else unseen++;
  }
  return {
    total: all.length,
    learned,
    needsReview,
    unseen,
    percent: all.length ? Math.round((learned / all.length) * 100) : 0,
    needsReviewIds: all.filter((q) => (map[q.id] || QSTATUS.UNSEEN) === QSTATUS.NEEDS_REVIEW).map((q) => q.id),
  };
}

export async function stageProgress(userId, stageId) {
  const qs = getQuestionsOfStage(stageId);
  if (!qs.length) return { percent: 0, learned: 0, total: 0 };
  const rows = await db.questionProgressOf(userId);
  const map = {};
  for (const r of rows) map[r.questionId] = r.status;
  const learned = qs.filter((q) => map[q.id] === QSTATUS.LEARNED).length;
  return { percent: Math.round((learned / qs.length) * 100), learned, total: qs.length };
}

export async function lessonsLearnedCount(userId) {
  const rows = await db.eduProgressOf(userId);
  return rows.filter((r) => r.learned).length;
}

export async function lastActivity(userId) {
  let latest = null;
  const exams = await db.examResultsOf(userId);
  const dets = await db.detectionsOf(userId);
  const edu = await db.eduProgressOf(userId);
  for (const r of [...exams, ...dets, ...edu]) {
    const d = r.date || r.lastViewedAt;
    if (d && (!latest || d > latest)) latest = d;
  }
  return latest;
}
