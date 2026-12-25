/**
 * Zero-asset synthesized Web Audio API sound effects for navigation cues:
 * - Turn prompt chime (2-tone)
 * - Overspeed / camera warning beep
 * - Off-route alert tone
 * - Arrival fanfare chord
 *
 * iPhone Battery Optimization:
 * Automatically calls `AudioContext.suspend()` 1.5s after the last tone completes
 * (and immediately when tab is hidden) so iOS CoreAudio / AVAudioSession hardware
 * DSP does NOT stay continuously awake during silent driving.
 */

import { energyProfiler } from './energyProfiler';

const AUTO_SUSPEND_IDLE_MS = 1500;

let sharedCtx: AudioContext | null = null;
let suspendTimer: number | null = null;
let lastToneEndWallMs = 0;
let visibilityBound = false;

function clearSuspendTimer(): void {
  if (suspendTimer !== null && typeof window !== 'undefined') {
    window.clearTimeout(suspendTimer);
    suspendTimer = null;
  }
}

function suspendNow(isAuto: boolean): void {
  clearSuspendTimer();
  if (!sharedCtx || sharedCtx.state !== 'running') return;
  void sharedCtx
    .suspend()
    .then(() => {
      energyProfiler.recordAudioState('suspended', isAuto);
    })
    .catch(() => {});
}

function scheduleAutoSuspend(extraWaitMs = 0): void {
  if (typeof window === 'undefined') return;
  clearSuspendTimer();
  const remainingToneMs = Math.max(0, lastToneEndWallMs - Date.now());
  const delayMs = remainingToneMs + extraWaitMs + AUTO_SUSPEND_IDLE_MS;
  suspendTimer = window.setTimeout(() => {
    suspendTimer = null;
    suspendNow(true);
  }, delayMs);
}

function bindVisibilitySuspendOnce(): void {
  if (visibilityBound || typeof document === 'undefined') return;
  visibilityBound = true;
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      suspendNow(true);
    }
  });
}

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  try {
    bindVisibilitySuspendOnce();
    if (!sharedCtx) {
      sharedCtx = new Ctor();
    }
    if (sharedCtx.state === 'suspended') {
      void sharedCtx
        .resume()
        .then(() => {
          energyProfiler.recordAudioState('running');
        })
        .catch(() => {});
    } else if (sharedCtx.state === 'running') {
      energyProfiler.recordAudioState('running');
    }
    return sharedCtx;
  } catch {
    return null;
  }
}

function playTone(
  freqHz: number,
  startOffsetSec: number,
  durationSec: number,
  type: OscillatorType = 'sine',
  peakGain = 0.14,
): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  try {
    const now = ctx.currentTime + startOffsetSec;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freqHz, now);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(peakGain, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + durationSec + 0.02);

    const endWall = Date.now() + (startOffsetSec + durationSec + 0.05) * 1000;
    if (endWall > lastToneEndWallMs) {
      lastToneEndWallMs = endWall;
    }
    scheduleAutoSuspend();
  } catch {
    // Ignore autoplay / hardware audio errors
  }
}

export function unlockSoundEffects(): void {
  const ctx = getAudioContext();
  if (ctx) {
    scheduleAutoSuspend();
  }
}

export function suspendSoundEffectsNow(): void {
  suspendNow(true);
}

export function playTurnChime(enabled: boolean): void {
  if (!enabled) return;
  playTone(659.25, 0, 0.12, 'sine', 0.11); // E5
  playTone(880.0, 0.11, 0.18, 'sine', 0.12); // A5
}

export function playOverspeedBeep(enabled: boolean): void {
  if (!enabled) return;
  playTone(980, 0, 0.09, 'triangle', 0.16);
  playTone(980, 0.14, 0.09, 'triangle', 0.16);
}

export function playOffRouteAlert(enabled: boolean): void {
  if (!enabled) return;
  playTone(523.25, 0, 0.14, 'triangle', 0.13);
  playTone(440.0, 0.15, 0.18, 'triangle', 0.13);
}

export function playArrivalChime(enabled: boolean): void {
  if (!enabled) return;
  playTone(523.25, 0, 0.14, 'sine', 0.12); // C5
  playTone(659.25, 0.12, 0.14, 'sine', 0.12); // E5
  playTone(783.99, 0.24, 0.22, 'sine', 0.14); // G5
  playTone(1046.5, 0.38, 0.35, 'sine', 0.13); // C6
}
