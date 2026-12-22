/* ============================================================
   SignBridge – settings.js
   Language, account, change phone, SMS management, camera
   prefs, data management, about, logout.
   ============================================================ */

import { t, L, esc, faNum, fmtDate, setLang, lang } from './i18n.js';
import { icon, toast, confirmDialog } from './ui.js';
import { currentUser, logout, openChangePhoneModal, backendHealth } from './auth.js';
import { navigate } from './router.js';
import { db } from './database.js';
import { APP, BACKEND } from './config.js';

export async function renderSettings(root) {
  const user = currentUser();
  const settings = await db.getSettings(user.id);
  const health = await backendHealth();

  let smsOn = settings.smsEnabled !== false; // default ON (sending still asks permission)
  let facing = settings.camFacing || 'user';
  let mirror = settings.mirror !== false;

  async function persist(patch) {
    const s = await db.getSettings(user.id);
    await db.saveSettings(user.id, { ...s, ...patch });
  }

  root.innerHTML = `
    <h1 class="page__title">${esc(t('settings.title'))}</h1>
    <p class="page__subtitle">${esc(t('settings.subtitle'))}</p>

    ${user.isGuest ? `<div class="clay-callout clay-callout--info mb-16">${icon('info')} <span>${esc(t('settings.guestNotice'))}</span></div>` : ''}

    <h2 class="section-title">${icon('globe')} ${esc(t('settings.language'))}</h2>
    <div class="list-row">
      <div class="list-row__icon">${icon('globe')}</div>
      <div class="grow">
        <div class="list-row__title">${esc(t('settings.language'))}</div>
        <div class="list-row__sub">فارسی / English</div>
      </div>
      <button class="clay-btn clay-btn--sm ${lang() === 'fa' ? 'clay-btn--primary' : ''}" data-lang="fa">${esc(t('settings.langFa'))}</button>
      <button class="clay-btn clay-btn--sm ${lang() === 'en' ? 'clay-btn--primary' : ''}" data-lang="en">${esc(t('settings.langEn'))}</button>
    </div>

    <h2 class="section-title">${icon('user')} ${esc(t('settings.account'))}</h2>
    <div class="list-row">
      <div class="list-row__icon">${icon('user')}</div>
      <div class="grow">
        <div class="list-row__title">${esc(user.name || t('common.guest'))}</div>
        <div class="list-row__sub">${esc(t('auth.accountType'))}: ${esc(user.isGuest ? t('auth.typeGuest') : t('auth.typePhone'))} · ${esc(t('auth.joinDate'))}: ${esc(fmtDate(user.createdAt))}</div>
      </div>
    </div>
    ${user.isGuest
      ? `<div class="list-row"><div class="list-row__icon" style="background:linear-gradient(135deg,var(--c-accent),var(--c-accent-deep))">${icon('phone')}</div>
          <div class="grow"><div class="list-row__title">${esc(t('auth.upgradeBtn'))}</div></div>
          <button class="clay-btn clay-btn--sm clay-btn--accent" id="goto-auth">${icon('logout')}</button></div>`
      : `<div class="list-row">
          <div class="list-row__icon" style="background:linear-gradient(135deg,var(--c-accent),var(--c-accent-deep))">${icon('phone')}</div>
          <div class="grow">
            <div class="list-row__title">${esc(t('settings.changePhone'))}</div>
            <div class="list-row__sub" style="direction:ltr;unicode-bidi:embed;text-align:${'inherit'}">${esc(user.phone || '—')}</div>
            <div class="list-row__sub">${esc(t('settings.changePhoneDesc'))}</div>
          </div>
          <button class="clay-btn clay-btn--sm clay-btn--accent" id="change-phone">${icon('refresh')}</button>
        </div>`}
    <div class="list-row">
      <div class="list-row__icon" style="background:linear-gradient(135deg,var(--c-error),#c94f4f)">${icon('logout')}</div>
      <div class="grow"><div class="list-row__title">${esc(t('settings.logoutBtn'))}</div></div>
      <button class="clay-btn clay-btn--sm clay-btn--danger" id="logout-btn">${icon('logout')}</button>
    </div>

    <h2 class="section-title">${icon('sms')} ${esc(t('settings.smsSection'))}</h2>
    <div class="list-row">
      <div class="list-row__icon" style="background:linear-gradient(135deg,var(--c-success),#3d9e6d)">${icon('sms')}</div>
      <div class="grow">
        <div class="list-row__title">${esc(t('settings.smsEnabled'))}</div>
        <div class="list-row__sub">${esc(t('settings.smsNote'))}</div>
      </div>
      <button class="clay-switch ${smsOn ? 'is-on' : ''}" id="sms-switch" role="switch" aria-checked="${smsOn}" aria-label="${esc(t('settings.smsEnabled'))}"></button>
    </div>
    <div class="list-row">
      <div class="list-row__icon">${icon('phone')}</div>
      <div class="grow">
        <div class="list-row__title">${esc(t('settings.smsPhone'))}</div>
        <div class="list-row__sub">${user.phone ? `<span style="direction:ltr;unicode-bidi:embed">${esc(user.phone)}</span>` : esc(t('sms.noPhone'))}</div>
      </div>
    </div>
    <div class="list-row">
      <div class="list-row__icon">${icon('shield')}</div>
      <div class="grow">
        <div class="list-row__title">${esc(t('settings.backend'))}</div>
        <div class="list-row__sub">${esc(t('settings.backendHint'))}</div>
      </div>
      <span class="clay-chip ${health.configured && health.ok ? 'clay-chip--success' : 'clay-chip--error'}">
        ${health.configured ? (health.ok ? esc(t('settings.backendOk')) : esc(t('settings.backendOff'))) : esc(t('settings.backendOff'))}
      </span>
    </div>

    <h2 class="section-title">${icon('camera')} ${esc(t('settings.camera'))}</h2>
    <div class="list-row cam-preview">
      <div class="list-row__icon">${icon('camera')}</div>
      <div class="grow">
        <div class="list-row__title">${esc(t('settings.camFacing'))}</div>
        <div class="list-row__sub">${esc(t('settings.facingUser'))} / ${esc(t('settings.facingEnvironment'))}</div>
      </div>
      <button class="clay-btn clay-btn--sm" id="facing-btn">${icon('flip')} <span id="facing-label">${facing === 'user' ? esc(t('settings.facingUser')) : esc(t('settings.facingEnvironment'))}</span></button>
    </div>
    <div class="list-row">
      <div class="list-row__icon">${icon('eye')}</div>
      <div class="grow"><div class="list-row__title">${esc(t('settings.mirror'))}</div></div>
      <button class="clay-switch ${mirror ? 'is-on' : ''}" id="mirror-switch" role="switch" aria-checked="${mirror}" aria-label="${esc(t('settings.mirror'))}"></button>
    </div>

    <h2 class="section-title">${icon('trash')} ${esc(t('settings.data'))}</h2>
    <div class="list-row">
      <div class="list-row__icon" style="background:linear-gradient(135deg,var(--c-error),#c94f4f)">${icon('trash')}</div>
      <div class="grow"><div class="list-row__title">${esc(t('settings.clearHistory'))}</div></div>
      <button class="clay-btn clay-btn--sm clay-btn--danger" id="wipe-btn">${icon('trash')}</button>
    </div>

    <h2 class="section-title">${icon('info')} ${esc(t('settings.about'))}</h2>
    <div class="clay-card about-box">
      <div class="auth-logo-badge" style="margin:0 auto 12px">${icon('hand', 'icon icon--lg')}</div>
      <div class="clay-card__title">SignBridge</div>
      <div class="about-box__slogan">${esc(t('app.slogan'))}</div>
      <p class="clay-card__desc mt-8">${esc(t('settings.aboutText'))}</p>
      <div class="about-box__version mt-8">${esc(t('settings.version'))}: ${APP.version} · ${APP.buildDate}</div>
    </div>
  `;

  /* ---- handlers ---- */
  root.querySelectorAll('[data-lang]').forEach((btn) => {
    btn.addEventListener('click', () => { setLang(btn.dataset.lang); toast(t('common.success'), 'success'); });
  });

  root.querySelector('#goto-auth')?.addEventListener('click', async () => {
    await logout();
    navigate('auth');
  });

  root.querySelector('#change-phone')?.addEventListener('click', () => openChangePhoneModal());

  root.querySelector('#logout-btn').addEventListener('click', async () => {
    const ok = await confirmDialog(t('auth.logout'), t('auth.logoutConfirm'), t('common.yes'), 'clay-btn--danger');
    if (ok) await logout();
  });

  const smsSwitch = root.querySelector('#sms-switch');
  smsSwitch.addEventListener('click', async () => {
    smsOn = !smsOn;
    smsSwitch.classList.toggle('is-on', smsOn);
    smsSwitch.setAttribute('aria-checked', String(smsOn));
    await persist({ smsEnabled: smsOn });
    toast(t('common.success'), 'success');
  });

  const facingBtn = root.querySelector('#facing-btn');
  facingBtn.addEventListener('click', async () => {
    facing = facing === 'user' ? 'environment' : 'user';
    facingBtn.querySelector('#facing-label').textContent = facing === 'user' ? t('settings.facingUser') : t('settings.facingEnvironment');
    await persist({ camFacing: facing });
  });

  const mirrorSwitch = root.querySelector('#mirror-switch');
  mirrorSwitch.addEventListener('click', async () => {
    mirror = !mirror;
    mirrorSwitch.classList.toggle('is-on', mirror);
    mirrorSwitch.setAttribute('aria-checked', String(mirror));
    await persist({ mirror });
  });

  root.querySelector('#wipe-btn').addEventListener('click', async () => {
    const ok = await confirmDialog(t('common.deleteConfirmTitle'), t('settings.clearHistoryConfirm'), t('common.delete'), 'clay-btn--danger');
    if (!ok) return;
    await db.wipeUserData(user.id);
    toast(t('common.success'), 'success');
  });
}
