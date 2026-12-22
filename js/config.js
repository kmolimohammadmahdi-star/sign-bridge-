/* ============================================================
   SignBridge – config.js
   Central configuration: app metadata, backend endpoints,
   MediaPipe assets, gesture set. NO secrets live here.
   ============================================================ */

export const APP = {
  name: 'SignBridge',
  version: '1.0.0',
  slogan: { fa: 'ارتباطی فراتر از کلمات', en: 'Communication beyond words' },
  buildDate: '2026-12-22',
};

/*
 * Backend connection.
 * Set baseURL to your deployed backend (see backend/server.js and README.md).
 * Empty baseURL  =>  backend NOT configured: OTP/SMS features show an honest
 * "service not configured" state instead of any simulated success.
 */
export const BACKEND = {
  baseURL: '', // e.g. 'https://api.example.com' – never embed API keys here!
  endpoints: {
    health: '/api/health',
    requestOtp: '/api/auth/request-otp',
    verifyOtp: '/api/auth/verify-otp',
    me: '/api/me',
    smsReport: '/api/sms/send-report',
  },
  configured() {
    return typeof this.baseURL === 'string' && this.baseURL.trim().length > 0;
  },
};

/* MediaPipe Tasks Vision assets (public CDN; requires internet on first use) */
export const VISION = {
  bundle: 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14',
  wasmPath: 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm',
  handLandmarkerModel:
    'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/latest/hand_landmarker.task',
};

/* Gesture set recognised by the rule-based pose classifier (honest, limited scope) */
export const GESTURE_IDS = ['pose-fist', 'pose-open', 'pose-point', 'pose-victory', 'pose-three', 'pose-four', 'pose-thumbsup'];

/* Storage keys (IndexedDB is the primary store; localStorage only for pre-login prefs) */
export const LS_LANG_KEY = 'sb_lang';
export const SESSION_KEY = 'session';

export const PHONE_REGEX = /^09\d{9}$/; // Iranian mobile numbers
