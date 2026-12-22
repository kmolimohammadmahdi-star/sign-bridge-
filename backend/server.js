/* ============================================================
   SignBridge – backend/server.js
   Reference backend (Node.js, ZERO dependencies – node >= 18).

   Responsibilities:
   1. OTP authentication (request/verify) – codes are hashed,
      rate-limited, expire, and are only delivered through a
      real SMS provider. Without a provider (production) it
      returns 503 sms_not_configured — no fake codes over the API.
   2. Exam-report SMS with duplicate protection + logs.
   3. Static hosting of the SignBridge frontend (../).

   All secrets come from environment variables. NEVER hardcode
   API keys in the frontend (js/config.js must stay key-free).
   ============================================================ */

'use strict';

const http = require('node:http');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

/* ---------------- configuration (env only) ---------------- */

const PORT = Number(process.env.PORT || 8787);
const HOST = process.env.HOST || '0.0.0.0';
const IS_PROD = process.env.NODE_ENV === 'production';
const OTP_SALT = process.env.OTP_SALT || 'signbridge-dev-salt-change-me';
const OTP_TTL_SEC = 5 * 60;
const OTP_MAX_ATTEMPTS = 5;
const OTP_RATE_LIMIT = 3;            // per phone per window
const OTP_RATE_WINDOW_MS = 10 * 60 * 1000;
const CORS_ORIGIN = process.env.CORS_ORIGIN || '*';

/* SMS provider: 'kavenegar' | 'console' | unset */
const SMS_PROVIDER = process.env.SMS_PROVIDER || '';
const KAVENEGAR_API_KEY = process.env.KAVENEGAR_API_KEY || '';
const KAVENEGAR_SENDER = process.env.KAVENEGAR_SENDER || '';
const SMS_CONFIGURED = SMS_PROVIDER === 'kavenegar' ? !!KAVENEGAR_API_KEY : SMS_PROVIDER === 'console';

const DATA_DIR = path.join(__dirname, 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });

/* ---------------- tiny JSON file store ---------------- */

function loadJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(path.join(DATA_DIR, file), 'utf8')); }
  catch { return fallback; }
}
function saveJson(file, value) {
  fs.writeFileSync(path.join(DATA_DIR, file), JSON.stringify(value, null, 2));
}
const store = {
  otps: loadJson('otps.json', {}),        // phone -> { hash, purpose, expires, attempts, sentAt[] }
  users: loadJson('users.json', {}),      // userId -> { id, phone, name, createdAt }
  sessions: loadJson('sessions.json', {}),// token -> { userId, createdAt }
  smsLogs: loadJson('sms-logs.json', []), // { examResultId, phone, status, date, error? }
};

function persist() {
  saveJson('otps.json', store.otps);
  saveJson('users.json', store.users);
  saveJson('sessions.json', store.sessions);
  saveJson('sms-logs.json', store.smsLogs);
}

/* ---------------- helpers ---------------- */

const PHONE_RE = /^09\d{9}$/;
const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

function json(res, status, body) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': CORS_ORIGIN,
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  });
  res.end(payload);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (c) => {
      raw += c;
      if (raw.length > 1e6) { reject(new Error('body too large')); req.destroy(); }
    });
    req.on('end', () => {
      try { resolve(raw ? JSON.parse(raw) : {}); } catch (e) { reject(e); }
    });
    req.on('error', reject);
  });
}

function authUser(req) {
  const h = req.headers['authorization'] || '';
  const m = /^Bearer\s+(.+)$/.exec(h);
  if (!m) return null;
  const sess = store.sessions[m[1]];
  if (!sess) return null;
  return store.users[sess.userId] || null;
}

async function sendSms(phone, message) {
  if (SMS_PROVIDER === 'console') {
    console.log(`[SMS:console] to ${phone}:\n${message}`);
    return { provider: 'console', ok: true };
  }
  if (SMS_PROVIDER === 'kavenegar') {
    const url = `https://api.kavenegar.com/v1/${KAVENEGAR_API_KEY}/sms/send.json?receptor=${encodeURIComponent(phone)}&sender=${encodeURIComponent(KAVENEGAR_SENDER)}&message=${encodeURIComponent(message)}`;
    const r = await fetch(url);
    const data = await r.json().catch(() => ({}));
    if (!r.ok || (data.return && data.return.status !== 200)) {
      throw new Error('kavenegar_error_' + (data.return?.status || r.status));
    }
    return { provider: 'kavenegar', ok: true };
  }
  const e = new Error('sms_not_configured');
  e.code = 'sms_not_configured';
  throw e;
}

/* ---------------- API handlers ---------------- */

const handlers = {
  'GET /api/health': async (req, res) => {
    json(res, 200, {
      ok: true,
      otpConfigured: IS_PROD ? SMS_CONFIGURED : true,
      smsConfigured: SMS_CONFIGURED,
      provider: SMS_PROVIDER || null,
      production: IS_PROD,
      version: '1.0.0',
    });
  },

  'POST /api/auth/request-otp': async (req, res, body) => {
    const phone = String(body.phone || '');
    const purpose = ['login', 'signup', 'change_phone'].includes(body.purpose) ? body.purpose : 'login';
    if (!PHONE_RE.test(phone)) return json(res, 400, { ok: false, code: 'invalid_phone', error: 'invalid phone' });

    const rec = store.otps[phone] || { attempts: 0 };
    rec.sentAt = (rec.sentAt || []).filter((t) => Date.now() - t < OTP_RATE_WINDOW_MS);
    if (rec.sentAt.length >= OTP_RATE_LIMIT) {
      return json(res, 429, { ok: false, code: 'rate_limited', error: 'too many requests, try later' });
    }

    const code = String(crypto.randomInt(10000, 99999));
    rec.hash = sha256(code + OTP_SALT + phone);
    rec.purpose = purpose;
    rec.expires = Date.now() + OTP_TTL_SEC * 1000;
    rec.attempts = 0;
    rec.sentAt.push(Date.now());
    store.otps[phone] = rec;
    persist();

    if (SMS_CONFIGURED) {
      try {
        await sendSms(phone, `SignBridge\nکد تأیید شما: ${code}\nاعتبار: ۵ دقیقه`);
      } catch (err) {
        console.error('SMS send failed:', err.message);
        return json(res, 503, { ok: false, code: 'sms_not_configured', error: 'sms delivery failed' });
      }
    } else if (IS_PROD) {
      // Production without a provider: refuse honestly, never leak codes.
      return json(res, 503, { ok: false, code: 'sms_not_configured', error: 'SMS provider is not configured' });
    } else {
      console.log('\n╔══════════════════════════════════════════╗');
      console.log(`║  [DEV ONLY] OTP for ${phone}: ${code}   ║`);
      console.log('║  Configure SMS_PROVIDER for real delivery ║');
      console.log('╚══════════════════════════════════════════╝\n');
    }

    json(res, 200, { ok: true, expiresIn: OTP_TTL_SEC });
  },

  'POST /api/auth/verify-otp': async (req, res, body) => {
    const phone = String(body.phone || '');
    const code = String(body.code || '');
    if (!PHONE_RE.test(phone)) return json(res, 400, { ok: false, code: 'invalid_phone', error: 'invalid phone' });

    const rec = store.otps[phone];
    if (!rec || !rec.hash) return json(res, 400, { ok: false, code: 'invalid_code', error: 'no code requested' });
    if (Date.now() > rec.expires) return json(res, 400, { ok: false, code: 'invalid_code', error: 'code expired' });
    if (rec.attempts >= OTP_MAX_ATTEMPTS) return json(res, 429, { ok: false, code: 'too_many_attempts', error: 'request a new code' });

    rec.attempts++;
    if (rec.hash !== sha256(code + OTP_SALT + phone)) {
      persist();
      return json(res, 400, { ok: false, code: 'invalid_code', error: 'wrong code' });
    }
    delete store.otps[phone];

    /* find or create the user */
    let user = Object.values(store.users).find((u) => u.phone === phone);
    let isNew = false;
    if (!user) {
      isNew = true;
      user = { id: 'u_' + crypto.randomBytes(6).toString('hex'), phone, name: '', createdAt: Date.now() };
      store.users[user.id] = user;
    }

    const token = crypto.randomBytes(32).toString('hex');
    store.sessions[token] = { userId: user.id, createdAt: Date.now() };
    persist();

    json(res, 200, { ok: true, isNew, token, user: { id: user.id, phone: user.phone, name: user.name } });
  },

  'GET /api/me': async (req, res) => {
    const user = authUser(req);
    if (!user) return json(res, 401, { ok: false, code: 'unauthorized', error: 'bad token' });
    json(res, 200, { ok: true, user: { id: user.id, phone: user.phone, name: user.name } });
  },

  'POST /api/me': async (req, res, body) => {
    const user = authUser(req);
    if (!user) return json(res, 401, { ok: false, code: 'unauthorized', error: 'bad token' });
    if (typeof body.name === 'string' && body.name.trim()) user.name = body.name.trim().slice(0, 80);
    persist();
    json(res, 200, { ok: true, user: { id: user.id, phone: user.phone, name: user.name } });
  },

  'POST /api/sms/send-report': async (req, res, body) => {
    const user = authUser(req);
    if (!user) return json(res, 401, { ok: false, code: 'unauthorized', error: 'bad token' });

    const examResultId = String(body.examResultId || '');
    const phone = String(body.phone || '');
    const report = String(body.report || '');
    if (!examResultId || !PHONE_RE.test(phone) || !report) {
      return json(res, 400, { ok: false, code: 'invalid_body', error: 'examResultId, phone, report required' });
    }
    if (phone !== user.phone) {
      return json(res, 403, { ok: false, code: 'phone_mismatch', error: 'report can only be sent to the verified number' });
    }

    /* duplicate protection — one successful send per exam result */
    if (store.smsLogs.some((l) => l.examResultId === examResultId && l.status === 'sent')) {
      return json(res, 409, { ok: false, code: 'duplicate', error: 'this report was already sent' });
    }
    if (!SMS_CONFIGURED) {
      store.smsLogs.push({ examResultId, phone, status: 'not_configured', date: Date.now(), error: 'sms_not_configured' });
      persist();
      return json(res, 503, { ok: false, code: 'sms_not_configured', error: 'SMS provider is not configured' });
    }

    try {
      const r = await sendSms(phone, report);
      store.smsLogs.push({ examResultId, phone, status: 'sent', date: Date.now(), provider: r.provider });
      persist();
      json(res, 200, { ok: true });
    } catch (err) {
      store.smsLogs.push({ examResultId, phone, status: 'failed', date: Date.now(), error: err.code || err.message });
      persist();
      json(res, 502, { ok: false, code: 'send_failed', error: err.message });
    }
  },
};

/* ---------------- static frontend hosting ---------------- */

const WEB_ROOT = path.resolve(__dirname, '..');
const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.woff': 'font/woff',
  '.mp4': 'video/mp4', '.ico': 'image/x-icon', '.task': 'application/octet-stream',
};

function serveStatic(req, res, pathname) {
  const safe = path.normalize(pathname).replace(/^(\.\.[/\\])+/, '');
  let filePath = path.join(WEB_ROOT, safe === '/' ? 'index.html' : safe);
  if (!filePath.startsWith(WEB_ROOT)) { res.writeHead(403); res.end(); return; }
  fs.readFile(filePath, (err, buf) => {
    if (err) {
      // SPA fallback for hash-less deep links
      fs.readFile(path.join(WEB_ROOT, 'index.html'), (e2, index) => {
        if (e2) { res.writeHead(404); res.end('Not found'); return; }
        res.writeHead(200, { 'Content-Type': MIME['.html'] });
        res.end(index);
      });
      return;
    }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(filePath)] || 'application/octet-stream' });
    res.end(buf);
  });
}

/* ---------------- server ---------------- */

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const route = `${req.method} ${url.pathname}`;

  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': CORS_ORIGIN,
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    });
    return res.end();
  }

  if (url.pathname.startsWith('/api/')) {
    const handler = handlers[route];
    if (!handler) return json(res, 404, { ok: false, code: 'not_found', error: 'unknown endpoint' });
    try {
      const body = req.method === 'POST' ? await readBody(req) : {};
      return await handler(req, res, body);
    } catch (err) {
      console.error('API error:', err);
      return json(res, 500, { ok: false, code: 'server_error', error: err.message });
    }
  }

  return serveStatic(req, res, url.pathname);
});

server.listen(PORT, HOST, () => {
  console.log(`SignBridge backend ready → http://localhost:${PORT}`);
  console.log(`  SMS provider : ${SMS_PROVIDER || 'NOT SET (OTP/Report will return sms_not_configured in production)'}`);
  console.log(`  NODE_ENV     : ${IS_PROD ? 'production' : 'development'}`);
  console.log(`  Frontend     : open http://localhost:${PORT} in your browser`);
  console.log(`  Set js/config.js BACKEND.baseURL = "${'http://localhost:' + PORT}" to connect the app`);
});
