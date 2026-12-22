/* ============================================================
   SignBridge – auth.js
   Account system: phone + OTP through the real backend only.
   When the backend is not configured, OTP/SMS buttons are
   disabled with an honest notice — nothing is simulated.
   Guest mode (local storage only) keeps the app usable.

   Also exports the change-phone flow used by Settings.
   ============================================================ */

import { BACKEND, PHONE_REGEX } from './config.js';
import { db } from './database.js';
import { t, L, faNum } from './i18n.js';
import { el, icon, esc, toast, openModal, uid } from './ui.js';
import { navigate } from './router.js';

/* ---------------- session state ---------------- */

let _user = null;

export async function restoreSession() {
  const s = await db.getSession();
  _user = s?.user || null;
  return _user;
}

export function currentUser() { return _user; }

async function setUser(u) {
  _user = u;
  await db.setSession(u);
  document.dispatchEvent(new CustomEvent('sb:auth'));
}

export async function logout() {
  _user = null;
  await db.clearSession();
  document.dispatchEvent(new CustomEvent('sb:auth'));
  navigate('auth');
}

/* ---------------- backend adapter ---------------- */

function apiUrl(path) { return BACKEND.baseURL.replace(/\/+$/, '') + path; }

/*
 * Same-origin auto-detection: when the app is served BY its backend
 * (node backend/server.js), a relative /api works even with an empty
 * BACKEND.baseURL. If no same-origin API exists, we keep the honest
 * "not configured" state.
 */
let _sameOriginOk = null;
async function sameOriginAvailable() {
  if (_sameOriginOk !== null) return _sameOriginOk;
  try {
    const r = await fetch('/api/health', { method: 'GET' });
    _sameOriginOk = r.ok;
  } catch {
    _sameOriginOk = false;
  }
  return _sameOriginOk;
}

async function httpPost(path, body, token) {
  if (!BACKEND.configured()) {
    const sameOrigin = await sameOriginAvailable();
    if (!sameOrigin) {
      const e = new Error('backend_not_configured'); e.code = 'not_configured'; throw e;
    }
  }
  const base = BACKEND.configured() ? BACKEND.baseURL.replace(/\/+$/, '') : '';
  let res;
  try {
    res = await fetch(base + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
      body: JSON.stringify(body || {}),
    });
  } catch {
    const e = new Error('network_error'); e.code = 'network'; throw e;
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const e = new Error(data.error || 'http_' + res.status);
    e.code = data.code || 'http_' + res.status;
    throw e;
  }
  return data;
}

export const requestOtp = (phone, purpose = 'login') => httpPost(BACKEND.endpoints.requestOtp, { phone, purpose });
export const verifyOtp = (phone, code, purpose = 'login') => httpPost(BACKEND.endpoints.verifyOtp, { phone, code, purpose });

export async function backendHealth() {
  if (!BACKEND.configured()) {
    const sameOrigin = await sameOriginAvailable();
    if (!sameOrigin) return { configured: false };
    try {
      const res = await fetch('/api/health');
      return { configured: true, ok: res.ok, data: await res.json().catch(() => ({})) };
    } catch {
      return { configured: true, ok: false };
    }
  }
  try {
    const res = await fetch(apiUrl(BACKEND.endpoints.health));
    return { configured: true, ok: res.ok, data: await res.json().catch(() => ({})) };
  } catch {
    return { configured: true, ok: false };
  }
}

/* ---------------- helpers ---------------- */

function normalizePhone(raw) {
  const fa = '۰۱۲۳۴۵۶۷۸۹';
  let s = String(raw || '').replace(/[۰-۹]/g, (d) => fa.indexOf(d)).replace(/\D/g, '');
  if (s.startsWith('98')) s = '0' + s.slice(2);
  if (s.startsWith('9') && s.length === 10) s = '0' + s;
  return s;
}

export const validPhone = (raw) => PHONE_REGEX.test(normalizePhone(raw));

/* ---------------- auth screen ---------------- */

export async function renderAuth(root, params, query) {
  const mode = query.mode === 'login' ? 'login' : 'signup';
  let step = 'phone';
  let draft = { phone: '', token: null, serverUser: null };
  let resendTimer = null;

  const health = await backendHealth().catch(() => ({ configured: false }));
  const backendOn = health.configured && health.ok;

  root.innerHTML = `
    <div class="auth-wrap">
      <div class="auth-card clay-card clay-card--pad-lg">
        <div class="auth-logo"><div class="auth-logo-badge">${icon('hand', 'icon icon--lg')}</div></div>
        <h1 class="page__title text-center" style="margin-top:0">${esc(t('app.slogan'))}</h1>
        <p class="page__subtitle text-center">${esc(t('auth.title'))}</p>
        <div id="auth-step"></div>
        ${backendOn ? '' : `
        <div class="clay-callout clay-callout--warning mt-16 text-xs" style="line-height:2">
          ${icon('info')} <span>${esc(t('auth.serviceNotice'))}</span>
        </div>`}
        <div class="row row--between mt-16">
          <button class="clay-btn clay-btn--sm" id="guest-btn">${icon('user')}<span>${esc(t('auth.guestBtn'))}</span></button>
          <button class="clay-btn clay-btn--sm clay-btn--ghost" id="mode-toggle">${esc(mode === 'login' ? t('auth.signupLink') : t('auth.loginLink'))}</button>
        </div>
      </div>
    </div>
  `;

  const stepEl = root.querySelector('#auth-step');

  root.querySelector('#guest-btn').addEventListener('click', async () => {
    const u = {
      id: 'guest_' + uid(''), name: t('common.guest'), phone: null,
      isGuest: true, type: 'guest', createdAt: Date.now(),
    };
    await db.saveUser(u);
    await setUser(u);
    navigate('home');
  });

  root.querySelector('#mode-toggle').addEventListener('click', () => {
    navigate(mode === 'login' ? 'auth' : 'auth?mode=login');
  });

  function renderStep() {
    if (step === 'phone') renderPhoneStep();
    else if (step === 'code') renderCodeStep();
    else renderProfileStep();
  }

  /* ---- step 1: phone ---- */
  function renderPhoneStep() {
    stepEl.innerHTML = `
      <label class="clay-label" for="phone-input">${esc(t('auth.phoneLabel'))}</label>
      <input id="phone-input" class="clay-input clay-input--lg" style="direction:ltr;text-align:center;letter-spacing:2px"
             inputmode="tel" placeholder="${esc(t('auth.phonePlaceholder'))}" autocomplete="tel">
      <p class="text-xs text-soft mt-8">${esc(t('auth.phoneHint'))}</p>
      <button class="clay-btn clay-btn--primary clay-btn--block clay-btn--lg mt-8" id="send-otp"
        ${backendOn ? '' : 'disabled'}>${icon('send')}<span>${esc(t('auth.sendCode'))}</span></button>
      ${backendOn ? '' : `<div class="clay-callout clay-callout--error mt-8 text-xs">${icon('x')} <span>${esc(t('common.notConfigured'))}</span></div>`}
    `;
    const input = stepEl.querySelector('#phone-input');
    const btn = stepEl.querySelector('#send-otp');
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') btn.click(); });
    btn.addEventListener('click', async () => {
      const phone = normalizePhone(input.value);
      if (!validPhone(phone)) { toast(t('auth.invalidPhone'), 'error'); input.focus(); return; }
      draft.phone = phone;
      btn.disabled = true;
      btn.innerHTML = `<span class="clay-spinner" style="width:20px;height:20px;border-width:3px"></span>`;
      try {
        await requestOtp(phone, mode === 'login' ? 'login' : 'signup');
        toast(t('auth.codeSent'), 'success');
        step = 'code'; renderStep();
      } catch (err) {
        btn.disabled = false;
        btn.innerHTML = `${icon('send')}<span>${esc(t('auth.sendCode'))}</span>`;
        if (err.code === 'not_configured') toast(t('auth.serviceNotice'), 'error', 5000);
        else if (err.code === 'network') toast(t('auth.requestFailed') + ' (network)', 'error', 5000);
        else toast(t('auth.requestFailed') + ' — ' + err.message, 'error', 5000);
      }
    });
    if (backendOn) input.focus();
  }

  /* ---- step 2: OTP code ---- */
  function renderCodeStep() {
    stepEl.innerHTML = `
      <h2 class="clay-card__title text-center">${esc(t('auth.otpTitle'))}</h2>
      <p class="text-sm text-soft text-center mb-8">${esc(t('auth.otpSubtitle'))} <b style="direction:ltr;unicode-bidi:embed">${faNum(draft.phone)}</b></p>
      <div class="otp-inputs">${Array.from({ length: 5 }, (_, i) =>
        `<input inputmode="numeric" maxlength="1" data-i="${i}" aria-label="digit ${i + 1}">`).join('')}</div>
      <button class="clay-btn clay-btn--primary clay-btn--block clay-btn--lg" id="verify-btn">${icon('check')}<span>${esc(t('auth.verify'))}</span></button>
      <button class="clay-btn clay-btn--ghost clay-btn--block clay-btn--sm mt-8" id="resend-btn" disabled>${esc(t('auth.resendCode'))} (<span id="resend-cd">60</span>)</button>
      <button class="clay-btn clay-btn--ghost clay-btn--sm mt-8" id="back-phone">${icon('chevron', 'icon icon-flip')} ${esc(t('common.back'))}</button>
    `;

    const inputs = [...stepEl.querySelectorAll('.otp-inputs input')];
    inputs[0].focus();
    inputs.forEach((inp, i) => {
      inp.addEventListener('input', () => {
        inp.value = inp.value.replace(/\D/g, '');
        if (inp.value && i < inputs.length - 1) inputs[i + 1].focus();
      });
      inp.addEventListener('keydown', (e) => {
        if (e.key === 'Backspace' && !inp.value && i > 0) inputs[i - 1].focus();
        if (e.key === 'Enter') stepEl.querySelector('#verify-btn').click();
      });
      inp.addEventListener('paste', (e) => {
        const text = (e.clipboardData.getData('text') || '').replace(/\D/g, '').slice(0, 5);
        if (text.length) {
          e.preventDefault();
          text.split('').forEach((ch, j) => { if (inputs[j]) inputs[j].value = ch; });
          inputs[Math.min(text.length, 4)].focus();
        }
      });
    });

    let cd = 60;
    clearInterval(resendTimer);
    resendTimer = setInterval(() => {
      cd--;
      const el2 = stepEl.querySelector('#resend-cd');
      if (!el2) { clearInterval(resendTimer); return; }
      el2.textContent = faNum(cd);
      if (cd <= 0) {
        clearInterval(resendTimer);
        const rb = stepEl.querySelector('#resend-btn');
        if (rb) rb.disabled = false;
      }
    }, 1000);

    stepEl.querySelector('#resend-btn').addEventListener('click', async () => {
      try { await requestOtp(draft.phone, mode === 'login' ? 'login' : 'signup'); toast(t('auth.codeSent'), 'success'); }
      catch (err) { toast(t('auth.requestFailed'), 'error'); }
    });
    stepEl.querySelector('#back-phone').addEventListener('click', () => { clearInterval(resendTimer); step = 'phone'; renderStep(); });

    stepEl.querySelector('#verify-btn').addEventListener('click', async () => {
      const code = inputs.map((x) => x.value).join('');
      if (code.length < 5) { toast(t('auth.codeInvalid'), 'error'); return; }
      const btn = stepEl.querySelector('#verify-btn');
      btn.disabled = true;
      try {
        const res = await verifyOtp(draft.phone, code, mode === 'login' ? 'login' : 'signup');
        clearInterval(resendTimer);
        draft.token = res.token;
        draft.serverUser = res.user || null;
        if (res.isNew || mode === 'signup') { step = 'profile'; renderStep(); }
        else {
          const u = {
            id: draft.serverUser?.id || ('u_' + draft.phone),
            name: draft.serverUser?.name || '',
            phone: draft.phone, isGuest: false, type: 'phone',
            token: draft.token, createdAt: Date.now(),
          };
          await db.saveUser(u);
          await setUser(u);
          toast(t('auth.welcomeBack') + ' 👋', 'success');
          navigate('home');
        }
      } catch (err) {
        btn.disabled = false;
        if (err.code === 'invalid_code') toast(t('auth.codeInvalid'), 'error');
        else toast(t('auth.requestFailed') + ' — ' + err.message, 'error', 5000);
      }
    });
  }

  /* ---- step 3: profile (only for new signups) ---- */
  function renderProfileStep() {
    stepEl.innerHTML = `
      <h2 class="clay-card__title text-center">${esc(t('auth.nameTitle'))}</h2>
      <label class="clay-label mt-8" for="name-input">${esc(t('auth.nameLabel'))}</label>
      <input id="name-input" class="clay-input clay-input--lg" placeholder="${esc(t('auth.namePlaceholder'))}" autocomplete="name">
      <p class="text-xs text-soft mt-8">${esc(t('auth.nameHint'))}</p>
      <button class="clay-btn clay-btn--primary clay-btn--block clay-btn--lg mt-8" id="finish-btn">${icon('check')}<span>${esc(t('auth.complete'))}</span></button>
    `;
    const input = stepEl.querySelector('#name-input');
    input.focus();
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') stepEl.querySelector('#finish-btn').click(); });
    stepEl.querySelector('#finish-btn').addEventListener('click', async () => {
      const name = input.value.trim();
      if (!name) { toast(t('auth.nameLabel') + ' — ' + t('common.empty'), 'error'); input.focus(); return; }
      const u = {
        id: draft.serverUser?.id || ('u_' + draft.phone),
        name, phone: draft.phone, isGuest: false, type: 'phone',
        token: draft.token, createdAt: Date.now(),
      };
      await db.saveUser(u);
      await setUser(u);
      navigate('home');
    });
  }

  renderStep();
  return () => clearInterval(resendTimer);
}

/* ---------------- change phone (used by Settings) ---------------- */

export function openChangePhoneModal() {
  if (!BACKEND.configured()) {
    openModal({
      title: t('settings.changePhone'),
      bodyHtml: `<div class="clay-callout clay-callout--warning">${icon('info')} <span>${esc(t('auth.serviceNotice'))}</span></div>`,
    });
    return;
  }
  if (!_user || _user.isGuest) {
    toast(t('auth.guestInfo'), 'info', 4000);
    return;
  }

  const m = openModal({
    title: t('settings.changePhone'),
    bodyHtml: `
      <label class="clay-label">${esc(t('auth.phoneLabel'))}</label>
      <input class="clay-input" style="direction:ltr;text-align:center" inputmode="tel" id="cp-phone" placeholder="${esc(t('auth.phonePlaceholder'))}">
      <div id="cp-step2" class="hidden mt-16">
        <p class="text-sm text-soft">${esc(t('auth.otpSubtitle'))}</p>
        <div class="otp-inputs">${Array.from({ length: 5 }, (_, i) => `<input maxlength="1" inputmode="numeric" data-i="${i}">`).join('')}</div>
      </div>`,
    actionsHtml: `
      <button class="clay-btn" data-cancel>${esc(t('common.cancel'))}</button>
      <button class="clay-btn clay-btn--primary" data-next>${esc(t('auth.sendCode'))}</button>`,
  });

  const rootEl = m.root;
  let newPhone = '';
  const nextBtn = rootEl.querySelector('[data-next]');

  nextBtn.addEventListener('click', async () => {
    if (!nextBtn.dataset.stage) {
      const phone = normalizePhone(rootEl.querySelector('#cp-phone').value);
      if (!validPhone(phone)) { toast(t('auth.invalidPhone'), 'error'); return; }
      if (_user.phone && phone === _user.phone) { toast(t('settings.changePhoneDesc'), 'info'); return; }
      newPhone = phone;
      try {
        await requestOtp(phone, 'change_phone');
        rootEl.querySelector('#cp-step2').classList.remove('hidden');
        nextBtn.dataset.stage = 'verify';
        nextBtn.textContent = t('auth.verify');
        toast(t('auth.codeSent'), 'success');
      } catch (err) {
        toast(t('auth.requestFailed') + ' — ' + (err.message || ''), 'error', 5000);
      }
    } else {
      const code = [...rootEl.querySelectorAll('#cp-step2 input')].map((x) => x.value).join('');
      if (code.length < 5) { toast(t('auth.codeInvalid'), 'error'); return; }
      try {
        const res = await verifyOtp(newPhone, code, 'change_phone');
        _user.phone = newPhone;
        _user.token = res.token;
        await db.saveUser(_user);
        await db.setSession(_user);
        document.dispatchEvent(new CustomEvent('sb:auth'));
        toast(t('common.success'), 'success');
        m.close();
      } catch (err) {
        toast(err.code === 'invalid_code' ? t('auth.codeInvalid') : t('auth.requestFailed'), 'error');
      }
    }
  });

  rootEl.querySelector('[data-cancel]').addEventListener('click', () => m.close());
}
