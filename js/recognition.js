/* ============================================================
   SignBridge – recognition.js
   MediaPipe Hand Landmarker (21 keypoints) + an HONEST,
   rule-based hand-pose classifier over a small, well-defined
   gesture set. No fake outputs: when nothing matches with
   enough confidence, the UI says so.

   Scope note (displayed in the UI too): this is NOT full sign
   language translation. Real sign language needs movement,
   location and facial expression and a properly trained model.
   ============================================================ */

import { VISION } from './config.js';
import { getLesson } from './questions.js';

/* ---------- library / model loading (cached singleton) ---------- */

let landmarker = null;
let loadPromise = null;

export function ensureLandmarker() {
  if (landmarker) return Promise.resolve(landmarker);
  if (loadPromise) return loadPromise;

  loadPromise = (async () => {
    const mod = await import(/* @vite-ignore */ VISION.bundle);
    const fileset = await mod.FilesetResolver.forVisionTasks(VISION.wasmPath);
    landmarker = await mod.HandLandmarker.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: VISION.handLandmarkerModel, delegate: 'GPU' },
      runningMode: 'VIDEO',
      numHands: 2,
      minHandDetectionConfidence: 0.5,
      minHandPresenceConfidence: 0.5,
      minTrackingConfidence: 0.5,
    });
    return landmarker;
  })();

  loadPromise.catch(() => { loadPromise = null; });
  return loadPromise;
}

export function isModelReady() { return !!landmarker; }
export function getLandmarker() { return landmarker; }

/* ---------- landmark drawing ---------- */

export const HAND_CONNECTIONS = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20],
  [0, 17],
];

export function drawLandmarks(canvas, landmarks, mirrored) {
  const ctx = canvas.getContext('2d');
  const w = canvas.width, h = canvas.height;
  ctx.clearRect(0, 0, w, h);
  if (!landmarks?.length) return;

  const X = (p) => (mirrored ? (1 - p.x) : p.x) * w;
  const Y = (p) => p.y * h;

  ctx.lineWidth = Math.max(2, w / 320);
  ctx.strokeStyle = 'rgba(47,185,188,0.9)';
  for (const [a, b] of HAND_CONNECTIONS) {
    ctx.beginPath();
    ctx.moveTo(X(landmarks[a]), Y(landmarks[a]));
    ctx.lineTo(X(landmarks[b]), Y(landmarks[b]));
    ctx.stroke();
  }

  ctx.fillStyle = '#a58be0';
  for (const p of landmarks) {
    ctx.beginPath();
    ctx.arc(X(p), Y(p), Math.max(3, w / 190), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = '#ffffff';
  for (const idx of [4, 8, 12, 16, 20]) {
    ctx.beginPath();
    ctx.arc(X(landmarks[idx]), Y(landmarks[idx]), Math.max(2.5, w / 260), 0, Math.PI * 2);
    ctx.fill();
  }
}

/* ---------- feature extraction ---------- */

function angleAt(a, b, c) {
  const v1 = [a.x - b.x, a.y - b.y];
  const v2 = [c.x - b.x, c.y - b.y];
  const dot = v1[0] * v2[0] + v1[1] * v2[1];
  const m1 = Math.hypot(v1[0], v1[1]);
  const m2 = Math.hypot(v2[0], v2[1]);
  if (m1 * m2 === 0) return 180;
  const cos = Math.max(-1, Math.min(1, dot / (m1 * m2)));
  return (Math.acos(cos) * 180) / Math.PI;
}

function dist(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }

/**
 * Compute which fingers are extended.
 * Returns [thumb, index, middle, ring, pinky] booleans.
 */
export function fingerStates(lm) {
  const palm = dist(lm[0], lm[9]) || 1e-6; // wrist -> middle MCP = hand size reference
  const finger = (mcp, pip, dip, tip) => angleAt(lm[mcp], lm[pip], lm[tip]) > 150 && angleAt(lm[pip], lm[dip], lm[tip]) > 150;
  const index = finger(5, 6, 7, 8);
  const middle = finger(9, 10, 11, 12);
  const ring = finger(13, 14, 15, 16);
  const pinky = finger(17, 18, 19, 20);
  // thumb: straight joint AND tip far from the index MCP (not folded across the palm)
  const thumb = angleAt(lm[2], lm[3], lm[4]) > 150 && dist(lm[4], lm[5]) > 0.45 * palm;
  return [thumb, index, middle, ring, pinky];
}

/* ---------- rule-based gesture set (kept honest & small) ---------- */

const RULES = {
  'pose-open':     { ext: [1, 1, 1, 1, 1] },
  'pose-fist':     { ext: [0, 0, 0, 0, 0] },
  'pose-point':    { ext: [0, 1, 0, 0, 0] },
  'pose-victory':  { ext: [0, 1, 1, 0, 0] },
  'pose-three':    { ext: [0, 1, 1, 1, 0] },
  'pose-four':     { ext: [0, 1, 1, 1, 1] },
  'pose-thumbsup': { ext: [1, 0, 0, 0, 0], thumbUp: true },
};

/**
 * Classify one frame's landmarks. Returns { id, confidence } or null.
 * confidence = 1 - mismatches/5, so 0.8+ means at most one wrong finger.
 */
export function classifyPose(lm) {
  if (!lm || lm.length !== 21) return null;
  const st = fingerStates(lm);
  const palm = dist(lm[0], lm[9]) || 1e-6;

  let best = null;
  for (const [id, rule] of Object.entries(RULES)) {
    let mismatches = 0;
    for (let i = 0; i < 5; i++) if (st[i] !== !!rule.ext[i]) mismatches++;
    if (rule.thumbUp) {
      // thumb tip must clearly be above the wrist (screen coords: smaller y = up)
      const up = (lm[4].y < lm[0].y - 0.35 * palm) && (lm[9].y - lm[4].y) > 0.5 * palm;
      if (!up) mismatches++;
    }
    const score = 1 - mismatches / 6;
    if (!best || score > best.score) best = { id, score };
  }

  if (!best || best.score < 0.82) return null; // honest "uncertain" instead of a fake label
  return { id: best.id, confidence: Math.min(0.97, best.score) };
}

/* ---------- temporal smoothing ---------- */

export class GestureStabilizer {
  constructor(windowSize = 9, minStable = 5) {
    this.window = [];
    this.windowSize = windowSize;
    this.minStable = minStable;
    this.current = null; // { id, confidence }
  }

  push(result) {
    if (result) this.window.push(result);
    else this.window.push(null);
    if (this.window.length > this.windowSize) this.window.shift();

    const counts = {};
    for (const r of this.window) {
      if (!r) continue;
      const key = r.id;
      if (!counts[key]) counts[key] = { n: 0, conf: 0 };
      counts[key].n++;
      counts[key].conf += r.confidence;
    }

    let bestKey = null, bestN = 0;
    for (const [key, c] of Object.entries(counts)) {
      if (c.n > bestN) { bestN = c.n; bestKey = key; }
    }

    if (bestKey && bestN >= this.minStable) {
      const avg = counts[bestKey].conf / counts[bestKey].n;
      if (!this.current || this.current.id !== bestKey) {
        this.current = { id: bestKey, confidence: avg, isNew: true };
      } else {
        this.current = { id: bestKey, confidence: avg, isNew: false };
      }
      return this.current;
    }

    this.current = null;
    return null;
  }

  reset() { this.window = []; this.current = null; }
}

/* ---------- gesture title via shared lesson data ---------- */

export function gestureTitle(id) {
  const lesson = getLesson(id);
  return lesson ? lesson.title : id;
}

export function gestureList() {
  return Object.keys(RULES).map((id) => {
    const lesson = getLesson(id);
    return { id, title: lesson?.title || id, img: lesson?.media?.img || null };
  });
}
