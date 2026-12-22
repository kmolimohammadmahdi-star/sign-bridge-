/* ============================================================
   SignBridge – camera.js
   Browser camera access with clear, honest error handling
   (permissions, missing device, generic failures).
   ============================================================ */

import { t } from './i18n.js';

export class CameraController {
  constructor(videoEl) {
    this.videoEl = videoEl;
    this.stream = null;
    this.active = false;
  }

  async start(facingMode = 'user') {
    if (!navigator.mediaDevices?.getUserMedia) {
      const e = new Error('getUserMedia unsupported'); e.code = 'unsupported'; throw e;
    }
    this.stop();

    const constraints = {
      video: { facingMode, width: { ideal: 1280 }, height: { ideal: 720 } },
      audio: false,
    };

    this.stream = await navigator.mediaDevices.getUserMedia(constraints);
    this.videoEl.srcObject = this.stream;
    await new Promise((resolve) => {
      if (this.videoEl.readyState >= 1) resolve();
      else this.videoEl.onloadedmetadata = () => resolve();
    });
    await this.videoEl.play();
    this.active = true;
    return this.stream;
  }

  stop() {
    if (this.stream) {
      this.stream.getTracks().forEach((tr) => tr.stop());
      this.stream = null;
    }
    this.videoEl.srcObject = null;
    this.active = false;
  }

  static friendlyError(err) {
    const name = err?.name || '';
    if (name === 'NotAllowedError' || name === 'SecurityError' || err?.code === 'denied') return t('detect.camDenied');
    if (name === 'NotFoundError' || name === 'OverconstrainedError' || name === 'NotReadableError') return t('detect.camNotFound');
    if (err?.code === 'unsupported') return t('detect.camError') + ' (getUserMedia)';
    return t('detect.camError') + (err?.message ? ` — ${err.message}` : '');
  }
}
