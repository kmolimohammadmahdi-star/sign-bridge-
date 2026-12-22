/* ============================================================
   SignBridge – detect.js
   Detection view: camera preview, live landmark overlay,
   start/stop, honest result + confidence, guide and limits.
   ============================================================ */

import { t, L, esc, faNum, fmtDateTime } from './i18n.js';
import { icon, emptyState, toast, progressBar } from './ui.js';
import { currentUser } from './auth.js';
import { db } from './database.js';
import { CameraController } from './camera.js';
import {
  ensureLandmarker, getLandmarker, drawLandmarks, classifyPose,
  GestureStabilizer, gestureList, gestureTitle,
} from './recognition.js';

export async function renderDetect(root) {
  const user = currentUser();
  const settings = await db.getSettings(user.id);
  const facing = settings.camFacing || 'user';
  const mirror = settings.mirror !== false;

  let cam = null;
  let rafId = null;
  let running = false;
  let lastVideoTime = -1;
  let lastLoggedGesture = null;
  const stabilizer = new GestureStabilizer();

  const poses = gestureList();

  root.innerHTML = `
    <h1 class="page__title">${esc(t('detect.title'))}</h1>
    <p class="page__subtitle">${esc(t('detect.subtitle'))}</p>

    <div id="model-status" class="clay-callout clay-callout--info mb-16">${icon('info')} <span>${esc(t('detect.modelLoading'))}</span></div>

    <div class="camera-shell">
      <div class="camera-stage is-idle" id="cam-stage">
        <video id="cam-video" playsinline autoplay muted></video>
        <canvas class="overlay" id="cam-canvas"></canvas>
        <div class="camera-badge hidden" id="cam-badge"><span class="rec-dot"></span><span id="hands-count"></span></div>
        <div class="camera-placeholder" id="cam-placeholder">
          <div class="clay-card__icon clay-card__icon--primary">${icon('camera', 'icon icon--lg')}</div>
          <div class="text-sm">${esc(t('detect.subtitle'))}</div>
        </div>
      </div>
    </div>

    <div class="row row--wrap mt-16" style="gap:10px">
      <button class="clay-btn clay-btn--primary clay-btn--lg" id="btn-start">${icon('play')} ${esc(t('detect.start'))}</button>
      <button class="clay-btn clay-btn--lg" id="btn-stop" disabled>${icon('stop')} ${esc(t('detect.stop'))}</button>
      <button class="clay-btn" id="btn-flip" title="camera">${icon('flip')}</button>
      <button class="clay-btn clay-btn--ghost" id="btn-clear">${icon('eraser')} ${esc(t('detect.clear'))}</button>
    </div>

    <div class="clay-card detect-result mt-16">
      <div class="text-xs text-soft">${esc(t('detect.resultPlaceholder'))}</div>
      <div class="detect-result__text" id="result-text">—</div>
      <div class="confidence-bar hidden" id="conf-wrap">
        <div class="row row--between text-xs text-soft"><span>${esc(t('detect.confidence'))}</span><span id="conf-num"></span></div>
        <div id="conf-bar" class="mt-8"></div>
      </div>
      <div class="text-xs text-soft mt-8" id="result-time"></div>
    </div>

    <div class="clay-card mt-16">
      <h2 class="section-title" style="margin-top:0">${icon('bulb')} ${esc(t('detect.guideTitle'))}</h2>
      <div class="guide-grid">
        ${[1, 2, 3, 4].map((i) => `<div class="guide-item"><span class="clay-chip clay-chip--primary">${faNum(i)}</span><span>${esc(t('detect.guide' + i))}</span></div>`).join('')}
      </div>
    </div>

    <div class="clay-card mt-16">
      <h2 class="section-title" style="margin-top:0">${icon('info')} ${esc(t('detect.limitsTitle'))}</h2>
      ${[1, 2, 3].map((i) => `<div class="clay-callout clay-callout--warning mb-8 text-sm">${icon('info')} <span>${esc(t('detect.limits' + i))}</span></div>`).join('')}
    </div>

    <div class="clay-card mt-16">
      <h2 class="section-title" style="margin-top:0">${icon('hand')} ${esc(t('detect.legendTitle'))}</h2>
      <div class="pose-gallery">
        ${poses.map((p) => `
          <div class="clay-card pose-item clay-card--click" data-goto="${p.id}">
            ${p.img ? `<img src="${p.img}" alt="${esc(L(p.title))}">` : `<div class="clay-card__icon clay-card__icon--accent" style="margin-inline:auto">${icon('hand')}</div>`}
            <div class="pose-item__name">${esc(L(p.title))}</div>
          </div>`).join('')}
      </div>
    </div>
  `;

  /* ---- elements ---- */
  const video = root.querySelector('#cam-video');
  const canvas = root.querySelector('#cam-canvas');
  const stage = root.querySelector('#cam-stage');
  const badge = root.querySelector('#cam-badge');
  const handsCount = root.querySelector('#hands-count');
  const modelStatus = root.querySelector('#model-status');
  const resultText = root.querySelector('#result-text');
  const confWrap = root.querySelector('#conf-wrap');
  const confNum = root.querySelector('#conf-num');
  const confBar = root.querySelector('#conf-bar');
  const resultTime = root.querySelector('#result-time');
  const btnStart = root.querySelector('#btn-start');
  const btnStop = root.querySelector('#btn-stop');
  const btnFlip = root.querySelector('#btn-flip');
  const btnClear = root.querySelector('#btn-clear');
  const placeholder = root.querySelector('#cam-placeholder');

  cam = new CameraController(video);

  root.querySelectorAll('[data-goto]').forEach((card) => {
    card.addEventListener('click', () => location.hash = '#/lesson/' + card.dataset.goto);
  });

  /* ---- model loading (honest status) ---- */
  ensureLandmarker()
    .then(() => {
      modelStatus.className = 'clay-callout clay-callout--info mb-16';
      modelStatus.innerHTML = `${icon('check')} <span>${esc(t('detect.modelReady'))}</span>`;
    })
    .catch((err) => {
      console.error('model load failed', err);
      modelStatus.className = 'clay-callout clay-callout--error mb-16';
      modelStatus.innerHTML = `${icon('x')} <span>${esc(t('detect.modelFailed'))}</span>`;
    });

  /* ---- controls ---- */
  btnStart.addEventListener('click', startCamera);
  btnStop.addEventListener('click', stopCamera);
  btnClear.addEventListener('click', () => {
    resultText.textContent = '—';
    resultTime.textContent = '';
    confWrap.classList.add('hidden');
    lastLoggedGesture = null;
    stabilizer.reset();
    toast(t('common.success'), 'success', 1500);
  });
  btnFlip.addEventListener('click', async () => {
    const next = (settings.camFacing || 'user') === 'user' ? 'environment' : 'user';
    settings.camFacing = next;
    await db.saveSettings(user.id, { ...(await db.getSettings(user.id)), camFacing: next });
    if (running) { stopCamera(); startCamera(); }
  });

  async function startCamera() {
    btnStart.disabled = true;
    placeholder.innerHTML = `<div class="clay-loader" style="color:#bfe3ea"><span class="clay-spinner"></span><span>${esc(t('detect.camStarting'))}</span></div>`;
    try {
      const facingMode = settings.camFacing || 'user';
      await cam.start(facingMode);
      stage.classList.remove('is-idle');
      video.style.transform = (facingMode === 'user' && mirror) ? 'scaleX(-1)' : 'none';
      placeholder.classList.add('hidden');
      badge.classList.remove('hidden');
      btnStop.disabled = false;
      running = true;
      loop();
    } catch (err) {
      console.error(err);
      btnStart.disabled = false;
      placeholder.innerHTML = `
        <div class="clay-callout clay-callout--error" style="max-width:420px">${icon('x')} <span>${esc(CameraController.friendlyError(err))}</span></div>
        <button class="clay-btn clay-btn--primary mt-8" id="retry-cam">${icon('refresh')} ${esc(t('common.retry'))}</button>`;
      placeholder.querySelector('#retry-cam').addEventListener('click', startCamera);
    }
  }

  function stopCamera() {
    running = false;
    if (rafId) cancelAnimationFrame(rafId);
    rafId = null;
    cam.stop();
    stage.classList.add('is-idle');
    placeholder.classList.remove('hidden');
    placeholder.innerHTML = `
      <div class="clay-card__icon clay-card__icon--primary">${icon('camera', 'icon icon--lg')}</div>
      <div class="text-sm">${esc(t('detect.subtitle'))}</div>`;
    badge.classList.add('hidden');
    btnStart.disabled = false;
    btnStop.disabled = true;
    stabilizer.reset();
  }

  /* ---- recognition loop ---- */
  function loop() {
    if (!running) return;
    rafId = requestAnimationFrame(loop);

    const lmk = getLandmarker();
    if (!lmk) return;

    if (video.readyState < 2 || video.videoWidth === 0) return;
    if (canvas.width !== video.videoWidth) {
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
    }

    if (video.currentTime === lastVideoTime) return;
    lastVideoTime = video.currentTime;

    let result;
    try {
      result = lmk.detectForVideo(video, performance.now());
    } catch (e) {
      console.error('detectForVideo failed', e);
      return;
    }

    const hands = result?.landmarks || [];
    handsCount.textContent = `${t('detect.frameInfo')}: ${faNum(hands.length)}`;

    const mirrored = (settings.camFacing || 'user') === 'user' && mirror;
    drawLandmarks(canvas, hands, mirrored);

    if (hands.length) {
      const cls = classifyPose(hands[0]);
      const stable = stabilizer.push(cls);
      if (stable) {
        const title = gestureTitle(stable.id);
        resultText.textContent = L(title);
        confWrap.classList.remove('hidden');
        confNum.textContent = faNum(Math.round(stable.confidence * 100)) + '٪';
        confBar.innerHTML = progressBar(stable.confidence * 100);
        resultTime.textContent = `${t('history.detectedAt')}: ${fmtDateTime(Date.now())}`;

        /* log stable gesture changes (throttled by label change) */
        if (stable.isNew && lastLoggedGesture !== stable.id) {
          lastLoggedGesture = stable.id;
          db.addDetection(user.id, { gesture: stable.id, gestureTitle: title, confidence: stable.confidence })
            .catch(() => {});
        }
      } else {
        resultText.textContent = t('detect.uncertain');
        confWrap.classList.add('hidden');
        resultTime.textContent = '';
      }
    } else {
      stabilizer.push(null);
      resultText.textContent = t('detect.noHand');
      confWrap.classList.add('hidden');
      resultTime.textContent = '';
    }
  }

  /* ---- teardown on navigation ---- */
  return () => {
    running = false;
    if (rafId) cancelAnimationFrame(rafId);
    cam?.stop();
  };
}
