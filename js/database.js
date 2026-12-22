/* ============================================================
   SignBridge – database.js
   IndexedDB wrapper + schema. All user data lives here, bound
   to the account (userId) so records never cross accounts.
   ============================================================ */

const DB_NAME = 'signbridge';
const DB_VERSION = 1;

let _db = null;

function open() {
  if (_db) return Promise.resolve(_db);
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (e) => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains('users')) db.createObjectStore('users', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv', { keyPath: 'key' });
      if (!db.objectStoreNames.contains('examResults')) {
        const s = db.createObjectStore('examResults', { keyPath: 'id' });
        s.createIndex('by_user', 'userId');
      }
      if (!db.objectStoreNames.contains('qprogress')) {
        const s = db.createObjectStore('qprogress', { keyPath: 'id' }); // id = userId|questionId
        s.createIndex('by_user', 'userId');
      }
      if (!db.objectStoreNames.contains('detections')) {
        const s = db.createObjectStore('detections', { keyPath: 'id', autoIncrement: true });
        s.createIndex('by_user', 'userId');
      }
      if (!db.objectStoreNames.contains('eduprogress')) {
        const s = db.createObjectStore('eduprogress', { keyPath: 'id' }); // id = userId|lessonId
        s.createIndex('by_user', 'userId');
      }
      if (!db.objectStoreNames.contains('smslogs')) {
        const s = db.createObjectStore('smslogs', { keyPath: 'id', autoIncrement: true });
        s.createIndex('by_user', 'userId');
        s.createIndex('by_result', 'examResultId');
      }
    };
    req.onsuccess = () => { _db = req.result; resolve(_db); };
    req.onerror = () => reject(req.error || new Error('IndexedDB open failed'));
  });
}

function tx(store, mode = 'readonly') {
  return open().then((db) => db.transaction(store, mode).objectStore(store));
}

function reqToPromise(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export const db = {
  async get(store, key) { return reqToPromise((await tx(store)).get(key)); },
  async put(store, value) { return reqToPromise((await tx(store, 'readwrite')).put(value)); },
  async del(store, key) { return reqToPromise((await tx(store, 'readwrite')).delete(key)); },
  async all(store) { return reqToPromise((await tx(store)).getAll()); },
  async byIndex(store, index, value) { return reqToPromise((await tx(store)).index(index).getAll(value)); },
  async clear(store) { return reqToPromise((await tx(store, 'readwrite')).clear()); },

  /* ---------- users & session ---------- */
  async getUser(id) { return this.get('users', id); },
  async saveUser(user) { return this.put('users', user); },

  async getSession() { return this.get('kv', 'session'); },
  async setSession(user) { return this.put('kv', { key: 'session', user }); },
  async clearSession() { return this.del('kv', 'session'); },

  /* ---------- per-user settings ---------- */
  async getSettings(userId) {
    const rec = await this.get('kv', 'settings:' + userId);
    return rec?.value || {};
  },
  async saveSettings(userId, settings) {
    return this.put('kv', { key: 'settings:' + userId, value: settings });
  },

  /* ---------- exam results ---------- */
  async addExamResult(result) { return this.put('examResults', result); },
  async examResultsOf(userId) {
    const rows = await this.byIndex('examResults', 'by_user', userId);
    return rows.sort((a, b) => b.date - a.date);
  },
  async delExamResult(id) { return this.del('examResults', id); },

  /* ---------- question progress ---------- */
  qpKey(userId, questionId) { return userId + '|' + questionId; },
  async getQuestionProgress(userId, questionId) {
    return this.get('qprogress', this.qpKey(userId, questionId));
  },
  async setQuestionProgress(userId, questionId, status, extra = {}) {
    const prev = await this.getQuestionProgress(userId, questionId);
    const rec = {
      id: this.qpKey(userId, questionId),
      userId,
      questionId,
      status, // 'learned' | 'needs_review' | 'unseen'
      updatedAt: Date.now(),
      timesCorrect: (prev?.timesCorrect || 0) + (extra.correct ? 1 : 0),
      timesWrong: (prev?.timesWrong || 0) + (extra.wrong ? 1 : 0),
    };
    await this.put('qprogress', rec);
    return rec;
  },
  async questionProgressOf(userId) { return this.byIndex('qprogress', 'by_user', userId); },

  /* ---------- detection history ---------- */
  async addDetection(userId, data) {
    return this.put('detections', { userId, date: Date.now(), ...data });
  },
  async detectionsOf(userId) {
    const rows = await this.byIndex('detections', 'by_user', userId);
    return rows.sort((a, b) => b.date - a.date);
  },
  async delDetection(id) { return this.del('detections', id); },

  /* ---------- education progress ---------- */
  async setLessonViewed(userId, lessonId) {
    const key = userId + '|' + lessonId;
    const prev = await this.get('eduprogress', key);
    return this.put('eduprogress', {
      id: key, userId, lessonId,
      firstViewedAt: prev?.firstViewedAt || Date.now(),
      lastViewedAt: Date.now(),
      learned: prev?.learned || false,
    });
  },
  async setLessonLearned(userId, lessonId, learned = true) {
    const key = userId + '|' + lessonId;
    const prev = await this.get('eduprogress', key);
    if (!prev) await this.setLessonViewed(userId, lessonId);
    const rec = await this.get('eduprogress', key);
    rec.learned = learned;
    return this.put('eduprogress', rec);
  },
  async eduProgressOf(userId) { return this.byIndex('eduprogress', 'by_user', userId); },
  async delEduProgress(id) { return this.del('eduprogress', id); },

  /* ---------- sms logs ---------- */
  async addSmsLog(log) {
    log.date = Date.now();
    const id = await this.put('smslogs', log);
    return { ...log, id };
  },
  async updateSmsLog(log) { return this.put('smslogs', log); },
  async smsLogsOf(userId) {
    const rows = await this.byIndex('smslogs', 'by_user', userId);
    return rows.sort((a, b) => b.date - a.date);
  },
  async smsLogByResult(examResultId) {
    const rows = await this.byIndex('smslogs', 'by_result', examResultId);
    return rows.sort((a, b) => b.date - a.date)[0] || null;
  },
  async delSmsLog(id) { return this.del('smslogs', id); },

  /* ---------- maintenance ---------- */
  async wipeUserData(userId) {
    await this.clear('examResults'); // per-user rows filtered below for shared stores
    const qp = await this.questionProgressOf(userId);
    for (const r of qp) await this.del('qprogress', r.id);
    const det = await this.detectionsOf(userId);
    for (const r of det) await this.del('detections', r.id);
    const edu = await this.eduProgressOf(userId);
    for (const r of edu) await this.del('eduprogress', r.id);
    const sms = await this.smsLogsOf(userId);
    for (const r of sms) await this.del('smslogs', r.id);
  },
};

/* ============================================================
   Question learning status helpers (shared rule engine).
   Rules:
   - wrong answer            -> needs_review
   - correct first answer    -> learned
   - correct after wrong     -> learned  (successful practice clears it)
   - never answered/studied  -> unseen
   ============================================================ */
export const QSTATUS = { LEARNED: 'learned', NEEDS_REVIEW: 'needs_review', UNSEEN: 'unseen' };

export async function recordAnswer(userId, questionId, correct) {
  return db.setQuestionProgress(userId, questionId, correct ? QSTATUS.LEARNED : QSTATUS.NEEDS_REVIEW, { correct: !!correct, wrong: !correct });
}

export async function markLearnedByLessonPractice(userId, questionIds) {
  for (const qid of questionIds) {
    await db.setQuestionProgress(userId, qid, QSTATUS.LEARNED, { correct: true });
  }
}
