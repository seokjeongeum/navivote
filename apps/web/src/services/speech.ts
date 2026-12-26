import { TextToSpeech } from '@capacitor-community/text-to-speech';
import { maneuverToKo, PROVIDER_LABEL_KO, type NextTurnVote } from '@navivote/consensus';
import { NaviVoteAudioPrompt } from '@navivote/native-bridge';
import { isNativeRuntime } from './platform';
import { playTurnChime } from './soundEffects';

const THRESHOLDS_M = [500, 200, 60] as const;

let speechUnlocked = false;

async function speakNativeWithDucking(text: string, volume = 1.0): Promise<void> {
  try {
    const res = await NaviVoteAudioPrompt.speak({
      text,
      lang: 'ko-KR',
      rate: 1.05,
      duckOthers: true,
    });
    if (res.spoken) return;
  } catch {
    // Fall back to @capacitor-community/text-to-speech below
  }
  await TextToSpeech.speak({
    text,
    lang: 'ko-KR',
    rate: 1.05,
    volume,
    category: 'playback',
  }).catch(() => {});
}

export function isSpeechSupported(): boolean {
  if (isNativeRuntime()) return true;
  return typeof window !== 'undefined' && 'speechSynthesis' in window;
}

export function isSpeechUnlocked(): boolean {
  return isNativeRuntime() ? true : speechUnlocked;
}

export function getKoVoices(): SpeechSynthesisVoice[] {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return [];
  try {
    return window.speechSynthesis
      .getVoices()
      .filter((v) => v.lang.toLowerCase().startsWith('ko'));
  } catch {
    return [];
  }
}

/**
 * Must be invoked directly inside a user tap/click handler on iOS Safari so
 * subsequent timer/GPS-triggered speechSynthesis.speak() calls are allowed.
 * On Capacitor native iOS/Android, invokes NaviVoteAudioPrompt (AVAudioSession duckOthers / Android AudioFocus ducking).
 */
export function unlockSpeechKo(): {
  unlocked: boolean;
  voiceCount: number;
  message: string;
} {
  if (isNativeRuntime()) {
    speechUnlocked = true;
    void speakNativeWithDucking('음성 안내가 준비되었습니다.', 0.9);
    return {
      unlocked: true,
      voiceCount: 1,
      message: '네이티브 TTS(ko-KR · 음악 오디오 덕킹) 준비 완료',
    };
  }

  if (!isSpeechSupported()) {
    return {
      unlocked: false,
      voiceCount: 0,
      message: '이 브라우저에서는 speechSynthesis를 지원하지 않습니다.',
    };
  }
  try {
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance('음성 안내가 준비되었습니다.');
    utter.lang = 'ko-KR';
    utter.volume = 0.8;
    utter.rate = 1.05;
    const koVoices = getKoVoices();
    if (koVoices[0]) utter.voice = koVoices[0];
    window.speechSynthesis.speak(utter);
    speechUnlocked = true;
    return {
      unlocked: true,
      voiceCount: koVoices.length,
      message:
        koVoices.length > 0
          ? `잠금 해제 완료 (한국어 음성 ${koVoices.length}개 감지)`
          : '잠금 해제됨 (브라우저 기본 ko-KR 음성 사용)',
    };
  } catch (err) {
    return {
      unlocked: false,
      voiceCount: 0,
      message: err instanceof Error ? err.message : '음성 잠금 해제 실패',
    };
  }
}

export function speakKo(text: string): void {
  if (isNativeRuntime()) {
    void speakNativeWithDucking(text, 1.0);
    speechUnlocked = true;
    return;
  }

  if (!isSpeechSupported()) return;
  try {
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = 'ko-KR';
    utter.rate = 1.05;
    const koVoice = getKoVoices()[0];
    if (koVoice) utter.voice = koVoice;
    window.speechSynthesis.speak(utter);
    speechUnlocked = true;
  } catch {
    // Gracefully ignore speech errors in headless or restricted browsers
  }
}

export function stopSpeech(): void {
  if (isNativeRuntime()) {
    void NaviVoteAudioPrompt.stop().catch(() => {});
    void TextToSpeech.stop().catch(() => {});
    return;
  }
  if (!isSpeechSupported()) return;
  try {
    window.speechSynthesis.cancel();
  } catch {
    // ignore
  }
}

export function buildVoteAnnouncementKo(vote: NextTurnVote, spokenDistM?: number): string {
  const distText = spokenDistM && spokenDistM > 0 ? `${spokenDistM}미터 앞 ` : '';
  const trimmedRoad = (vote.roadName ?? '').trim();
  const isHighwayCue = /(IC|JC|분기점|고속도로|도시고속|진출)/i.test(
    `${trimmedRoad} ${vote.instruction ?? ''}`,
  );
  const roadText = trimmedRoad
    ? trimmedRoad.endsWith('방면')
      ? `${trimmedRoad} `
      : isHighwayCue
        ? `${trimmedRoad} 진출 방면 `
        : `${trimmedRoad} 방면 `
    : '';
  const actionText = maneuverToKo(vote.maneuver);

  let laneCue = '';
  const laneVote = vote.laneVote;
  if (laneVote && laneVote.lanes.length >= 2) {
    const recLanes = laneVote.lanes.filter((l) => l.recommended).map((l) => l.index + 1);
    if (recLanes.length > 0) {
      const first = recLanes[0];
      const last = recLanes[recLanes.length - 1];
      laneCue = first === last ? `, 추천 ${first}차로` : `, 추천 ${first}~${last}차로`;
    }
  }

  let consensusText = '';
  if (vote.status === 'UNANIMOUS') {
    consensusText = '3사 만장일치입니다.';
  } else if (vote.status === 'MAJORITY') {
    const names = vote.agreeingProviders.map((p) => PROVIDER_LABEL_KO[p]).join('과 ');
    consensusText = `${names}가 일치합니다.`;
  } else if (vote.status === 'TIE_3WAY' || vote.status === 'TIE_2WAY') {
    const winLabel = vote.winningProvider ? PROVIDER_LABEL_KO[vote.winningProvider] : '추천';
    consensusText =
      vote.tieBreakReason === 'CONTINUITY_HYSTERESIS'
        ? `의견이 갈려 기존 ${winLabel} 경로를 유지합니다.`
        : vote.tieBreakReason === 'IGNORE_EARLIEST_TURN'
          ? `의견이 갈려 직진 후 재탐색합니다.`
          : `의견 동률로 ${winLabel} 경로를 선택했습니다.`;
  } else if (vote.status === 'SINGLE_PROVIDER' && vote.winningProvider) {
    consensusText = `${PROVIDER_LABEL_KO[vote.winningProvider]} 단독 안내입니다.`;
  }

  return `${distText}${roadText}${actionText}${laneCue}입니다. ${consensusText}`.trim();
}

export function speakCameraAlertKo(
  limitKmh: number,
  distanceM: number,
  isSignalAndSpeed: boolean,
): void {
  const roundedDist = Math.max(50, Math.round(distanceM / 50) * 50);
  const kind = isSignalAndSpeed ? '신호 및 과속 단속' : '과속 단속';
  speakKo(`약 ${roundedDist}미터 앞 시속 ${limitKmh}킬로미터 ${kind} 구간입니다.`);
}

export function speakSchoolZoneAlertKo(distanceM?: number): void {
  if (distanceM && distanceM > 60) {
    const roundedDist = Math.max(50, Math.round(distanceM / 50) * 50);
    speakKo(`약 ${roundedDist}미터 앞 어린이 보호구역입니다. 시속 30킬로미터 이하로 서행하세요.`);
  } else {
    speakKo('어린이 보호구역입니다. 시속 30킬로미터 이하로 서행하세요.');
  }
}

export function speakArrivalKo(destinationName: string): void {
  speakKo(`${destinationName} 부근 목적지에 도착했습니다. 경로 안내를 종료합니다.`);
}

/**
 * Serializes consecutive camera/school-zone TTS alerts with a 4-second spacing
 * window and a bounded pending slot (1 follow-up max) so overlapping alerts
 * never cut each other off mid-sentence.
 */
export class SafetyAlertQueue {
  private lastSpokenAtMs = -Infinity;
  private lastKey = '';
  private pending: { key: string; priority: number; text: string; enqueuedAtMs: number } | null = null;
  private readonly minSpacingMs: number;
  private readonly maxStaleMs: number;

  constructor(minSpacingMs = 4_000, maxStaleMs = 12_000) {
    this.minSpacingMs = minSpacingMs;
    this.maxStaleMs = maxStaleMs;
  }

  public reset(): void {
    this.lastSpokenAtMs = -Infinity;
    this.lastKey = '';
    this.pending = null;
  }

  public enqueue(key: string, text: string, priority: number, nowMs = Date.now()): string | null {
    if (key === this.lastKey && nowMs - this.lastSpokenAtMs < this.maxStaleMs) {
      return null;
    }
    if (nowMs - this.lastSpokenAtMs >= this.minSpacingMs) {
      this.lastSpokenAtMs = nowMs;
      this.lastKey = key;
      this.pending = null;
      return text;
    }
    if (!this.pending || priority >= this.pending.priority) {
      this.pending = { key, priority, text, enqueuedAtMs: nowMs };
    }
    return null;
  }

  public flushDue(nowMs = Date.now()): string | null {
    if (!this.pending) return null;
    if (nowMs - this.pending.enqueuedAtMs > this.maxStaleMs) {
      this.pending = null;
      return null;
    }
    if (nowMs - this.lastSpokenAtMs < this.minSpacingMs) {
      return null;
    }
    const item = this.pending;
    this.pending = null;
    this.lastSpokenAtMs = nowMs;
    this.lastKey = item.key;
    return item.text;
  }
}

export class TurnSpeechAnnouncer {
  private lastDecisionKey = '';
  private firedThresholds = new Set<number>();
  private lastSpokenText = '';
  private lastSpokenAtMs = -Infinity;
  private readonly dedupCooldownMs: number;

  constructor(dedupCooldownMs = 8_000) {
    this.dedupCooldownMs = dedupCooldownMs;
  }

  public reset(): void {
    this.lastDecisionKey = '';
    this.firedThresholds.clear();
    this.lastSpokenText = '';
    this.lastSpokenAtMs = -Infinity;
  }

  public maybeSpeak(
    vote: NextTurnVote,
    enabled: boolean,
    soundEffectsEnabled = true,
    nowMs = Date.now(),
    silentForTest = false,
  ): string | null {
    if (!enabled || vote.status === 'NO_ROUTE' || !vote.decisionPoint) return null;

    const decisionKey = `${vote.decisionPoint.lat.toFixed(4)},${vote.decisionPoint.lng.toFixed(4)}:${vote.maneuver}`;
    if (decisionKey !== this.lastDecisionKey) {
      this.lastDecisionKey = decisionKey;
      this.firedThresholds.clear();
    }

    // Pick the tightest threshold already crossed (e.g., at 190m announce 200m, not stale 500m)
    let targetThreshold: number | null = null;
    for (const threshold of THRESHOLDS_M) {
      if (vote.distanceToTurnM <= threshold) {
        targetThreshold = threshold;
      }
    }
    if (targetThreshold === null || this.firedThresholds.has(targetThreshold)) {
      return null;
    }
    for (const threshold of THRESHOLDS_M) {
      if (threshold >= targetThreshold) {
        this.firedThresholds.add(threshold);
      }
    }

    const msg = buildVoteAnnouncementKo(vote, targetThreshold);
    if (msg === this.lastSpokenText && nowMs - this.lastSpokenAtMs < this.dedupCooldownMs) {
      return null;
    }
    this.lastSpokenText = msg;
    this.lastSpokenAtMs = nowMs;
    if (!silentForTest) {
      if (soundEffectsEnabled) {
        playTurnChime(true);
      }
      speakKo(msg);
    }
    return msg;
  }
}
