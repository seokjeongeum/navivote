/**
 * Zero-asset synthesized Web Audio API sound effects for navigation cues:
 * - Turn prompt chime (2-tone)
 * - Overspeed / camera warning beep
 * - Off-route alert tone
 * - Arrival fanfare chord
 */

let sharedCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  try {
    if (!sharedCtx) {
      sharedCtx = new Ctor();
    }
    if (sharedCtx.state === 'suspended') {
      void sharedCtx.resume().catch(() => {});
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
  } catch {
    // Ignore autoplay / hardware audio errors
  }
}

export function unlockSoundEffects(): void {
  getAudioContext();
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
