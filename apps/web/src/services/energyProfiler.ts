export type NetworkRequestKind = 'consensus' | 'reverse' | 'safety' | 'places' | 'health';
export type EnergyAudioState = 'uninitialized' | 'running' | 'suspended' | 'closed';
export type EnergyLoadGrade = 'LOW' | 'MODERATE' | 'HIGH' | 'SEVERE';

export interface BatteryDriveSession {
  id: string;
  startedAt: number;
  endedAt: number;
  durationMs: number;
  startPct: number;
  endPct: number;
  drainPctPerHour: number;
  runtime: string;
  note?: string;
}

export interface EnergyFrameProbe {
  sampledAt: number;
  avgFps: number;
  lowPowerSuspected: boolean;
}

export interface EnergySnapshot {
  startedAt: number;
  elapsedSec: number;
  counts: {
    styleMutations: number;
    initStyleMutations: number;
    geojsonSetData: number;
    domMarkerCreates: number;
    domMarkerHtmlWrites: number;
    cameraEaseCalls: number;
    cameraSkippedStationary: number;
    hudRenders: number;
    gpsTicksReceived: number;
    gpsTicksSkippedStationary: number;
    liveActivityUpdates: number;
    liveActivitySkippedThrottle: number;
    networkConsensus: number;
    networkReverse: number;
    networkSafety: number;
    networkOther: number;
    coalescedNetworkBursts: number;
    visibilityHiddenTransitions: number;
  };
  ratesPerMin: {
    styleMutations: number;
    geojsonSetData: number;
    domMarkerChurn: number;
    cameraEaseCalls: number;
    hudRenders: number;
    gpsTicksReceived: number;
    networkTotal: number;
    liveActivityUpdates: number;
  };
  gpu: {
    pixelRatio: number;
    devicePixelRatio: number;
    canvasWidth: number;
    canvasHeight: number;
    backingMegapixels: number;
    renderMode: 'vector' | 'raster' | 'svg' | 'none';
    mapPausedHidden: boolean;
  };
  audio: {
    state: EnergyAudioState;
    awakeMs: number;
    awakePct: number;
    suspendCount: number;
  };
  wakeLockActive: boolean;
  thermalGuardActive: boolean;
  frameProbe: EnergyFrameProbe | null;
  energyScore: number;
  grade: EnergyLoadGrade;
  gradeKo: string;
}

const BATTERY_SESSIONS_KEY = 'navivote:battery-sessions:v1';

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function computeEnergyScore(snapshot: Omit<EnergySnapshot, 'energyScore' | 'grade' | 'gradeKo'>): {
  energyScore: number;
  grade: EnergyLoadGrade;
  gradeKo: string;
} {
  const r = snapshot.ratesPerMin;
  let score = 10; // Baseline active navigation floor

  // Style mutations during driving are the #1 MapLibre GPU/worker killer
  score += Math.min(35, r.styleMutations * 0.15);
  // Per-tick GeoJSON setData re-tiling on worker
  score += Math.min(20, r.geojsonSetData * 0.2);
  // DOM marker recreation / innerHTML thrashing
  score += Math.min(18, r.domMarkerChurn * 0.12);
  // Backing pixel fill penalty (>2.2 MP indicates uncapped 3x Retina WebGL)
  if (snapshot.gpu.backingMegapixels > 2.2) {
    score += 14;
  } else if (snapshot.gpu.backingMegapixels > 1.5) {
    score += 5;
  }
  // Excessive HUD React renders (>70/min suggests unthrottled timers)
  if (r.hudRenders > 70) {
    score += Math.min(10, (r.hudRenders - 70) * 0.12);
  }
  // AudioContext held continuously awake (>25% of drive)
  if (snapshot.audio.awakePct > 25) {
    score += Math.min(10, (snapshot.audio.awakePct - 25) * 0.15);
  }
  // Excessive network wakeups (>6/min during steady driving)
  if (r.networkTotal > 6) {
    score += Math.min(10, (r.networkTotal - 6) * 1.2);
  }

  const clamped = Math.max(0, Math.min(100, Math.round(score)));
  if (clamped <= 28) return { energyScore: clamped, grade: 'LOW', gradeKo: '저부하 (최적)' };
  if (clamped <= 52) return { energyScore: clamped, grade: 'MODERATE', gradeKo: '보통' };
  if (clamped <= 75) return { energyScore: clamped, grade: 'HIGH', gradeKo: '주의 (발열 가능)' };
  return { energyScore: clamped, grade: 'SEVERE', gradeKo: '과부하 (배터리 급감)' };
}

class EnergyProfiler {
  private startedAt = Date.now();
  private counts = {
    styleMutations: 0,
    initStyleMutations: 0,
    geojsonSetData: 0,
    domMarkerCreates: 0,
    domMarkerHtmlWrites: 0,
    cameraEaseCalls: 0,
    cameraSkippedStationary: 0,
    hudRenders: 0,
    gpsTicksReceived: 0,
    gpsTicksSkippedStationary: 0,
    liveActivityUpdates: 0,
    liveActivitySkippedThrottle: 0,
    networkConsensus: 0,
    networkReverse: 0,
    networkSafety: 0,
    networkOther: 0,
    coalescedNetworkBursts: 0,
    visibilityHiddenTransitions: 0,
  };
  private gpu: EnergySnapshot['gpu'] = {
    pixelRatio: 1,
    devicePixelRatio: typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1,
    canvasWidth: 0,
    canvasHeight: 0,
    backingMegapixels: 0,
    renderMode: 'none',
    mapPausedHidden: false,
  };
  private audioState: EnergyAudioState = 'uninitialized';
  private audioRunningSinceMs: number | null = null;
  private audioAwakeAccumMs = 0;
  private audioSuspendCount = 0;
  private wakeLockActive = false;
  private thermalGuardActive = false;
  private frameProbe: EnergyFrameProbe | null = null;

  public setThermalGuardActive(active: boolean): void {
    this.thermalGuardActive = active;
  }

  public recordStyleMutation(count = 1, phase: 'init' | 'runtime' = 'runtime'): void {
    if (phase === 'init') {
      this.counts.initStyleMutations += count;
    } else {
      this.counts.styleMutations += count;
    }
  }

  public recordGeoJsonSetData(count = 1): void {
    this.counts.geojsonSetData += count;
  }

  public recordDomMarkerCreate(count = 1): void {
    this.counts.domMarkerCreates += count;
  }

  public recordDomMarkerHtmlWrite(count = 1): void {
    this.counts.domMarkerHtmlWrites += count;
  }

  public recordCameraEase(skippedStationary = false): void {
    if (skippedStationary) {
      this.counts.cameraSkippedStationary += 1;
    } else {
      this.counts.cameraEaseCalls += 1;
    }
  }

  public setGpuMetrics(params: {
    pixelRatio: number;
    canvasWidth: number;
    canvasHeight: number;
    renderMode: 'vector' | 'raster' | 'svg' | 'none';
  }): void {
    const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : params.pixelRatio;
    const mp = (params.canvasWidth * params.canvasHeight) / 1_000_000;
    this.gpu = {
      pixelRatio: round1(params.pixelRatio),
      devicePixelRatio: round1(dpr),
      canvasWidth: Math.round(params.canvasWidth),
      canvasHeight: Math.round(params.canvasHeight),
      backingMegapixels: Math.round(mp * 100) / 100,
      renderMode: params.renderMode,
      mapPausedHidden: this.gpu.mapPausedHidden,
    };
  }

  public setMapPausedHidden(paused: boolean): void {
    this.gpu = { ...this.gpu, mapPausedHidden: paused };
    if (paused) {
      this.counts.visibilityHiddenTransitions += 1;
    }
  }

  public recordHudRender(): void {
    this.counts.hudRenders += 1;
  }

  public recordGpsTick(skippedStationary = false): void {
    this.counts.gpsTicksReceived += 1;
    if (skippedStationary) {
      this.counts.gpsTicksSkippedStationary += 1;
    }
  }

  public recordLiveActivityUpdate(throttled = false): void {
    if (throttled) {
      this.counts.liveActivitySkippedThrottle += 1;
    } else {
      this.counts.liveActivityUpdates += 1;
    }
  }

  public recordNetworkRequest(kind: NetworkRequestKind): void {
    if (kind === 'consensus') this.counts.networkConsensus += 1;
    else if (kind === 'reverse') this.counts.networkReverse += 1;
    else if (kind === 'safety') this.counts.networkSafety += 1;
    else this.counts.networkOther += 1;
  }

  public recordCoalescedBurst(): void {
    this.counts.coalescedNetworkBursts += 1;
  }

  public recordAudioState(state: EnergyAudioState, isAutoSuspend = false): void {
    const now = Date.now();
    if (this.audioState === 'running' && state !== 'running' && this.audioRunningSinceMs !== null) {
      this.audioAwakeAccumMs += Math.max(0, now - this.audioRunningSinceMs);
      this.audioRunningSinceMs = null;
    }
    if (state === 'running' && this.audioRunningSinceMs === null) {
      this.audioRunningSinceMs = now;
    }
    if (isAutoSuspend) {
      this.audioSuspendCount += 1;
    }
    this.audioState = state;
  }

  public setWakeLockActive(active: boolean): void {
    this.wakeLockActive = active;
  }

  public setFrameProbe(avgFps: number): void {
    const rounded = Math.round(avgFps);
    this.frameProbe = {
      sampledAt: Date.now(),
      avgFps: rounded,
      // iOS Low Power Mode caps Safari/WKWebView requestAnimationFrame at 30 fps
      lowPowerSuspected: rounded > 0 && rounded <= 34,
    };
  }

  public getSnapshot(nowMs = Date.now()): EnergySnapshot {
    const elapsedMs = Math.max(1000, nowMs - this.startedAt);
    const elapsedSec = Math.round(elapsedMs / 1000);
    const elapsedMin = Math.max(1 / 60, elapsedMs / 60_000);

    const liveAudioExtra =
      this.audioState === 'running' && this.audioRunningSinceMs !== null
        ? Math.max(0, nowMs - this.audioRunningSinceMs)
        : 0;
    const totalAudioAwakeMs = this.audioAwakeAccumMs + liveAudioExtra;
    const audioAwakePct = Math.min(100, round1((totalAudioAwakeMs / elapsedMs) * 100));

    const networkTotal =
      this.counts.networkConsensus +
      this.counts.networkReverse +
      this.counts.networkSafety +
      this.counts.networkOther;

    const base = {
      startedAt: this.startedAt,
      elapsedSec,
      counts: { ...this.counts },
      ratesPerMin: {
        styleMutations: round1(this.counts.styleMutations / elapsedMin),
        geojsonSetData: round1(this.counts.geojsonSetData / elapsedMin),
        domMarkerChurn: round1(
          (this.counts.domMarkerCreates + this.counts.domMarkerHtmlWrites) / elapsedMin,
        ),
        cameraEaseCalls: round1(this.counts.cameraEaseCalls / elapsedMin),
        hudRenders: round1(this.counts.hudRenders / elapsedMin),
        gpsTicksReceived: round1(this.counts.gpsTicksReceived / elapsedMin),
        networkTotal: round1(networkTotal / elapsedMin),
        liveActivityUpdates: round1(this.counts.liveActivityUpdates / elapsedMin),
      },
      gpu: { ...this.gpu },
      audio: {
        state: this.audioState,
        awakeMs: Math.round(totalAudioAwakeMs),
        awakePct: audioAwakePct,
        suspendCount: this.audioSuspendCount,
      },
      wakeLockActive: this.wakeLockActive,
      thermalGuardActive: this.thermalGuardActive,
      frameProbe: this.frameProbe ? { ...this.frameProbe } : null,
    };

    const score = computeEnergyScore(base);
    return { ...base, ...score };
  }

  public reset(): void {
    const now = Date.now();
    this.startedAt = now;
    this.counts = {
      styleMutations: 0,
      initStyleMutations: 0,
      geojsonSetData: 0,
      domMarkerCreates: 0,
      domMarkerHtmlWrites: 0,
      cameraEaseCalls: 0,
      cameraSkippedStationary: 0,
      hudRenders: 0,
      gpsTicksReceived: 0,
      gpsTicksSkippedStationary: 0,
      liveActivityUpdates: 0,
      liveActivitySkippedThrottle: 0,
      networkConsensus: 0,
      networkReverse: 0,
      networkSafety: 0,
      networkOther: 0,
      coalescedNetworkBursts: 0,
      visibilityHiddenTransitions: 0,
    };
    this.audioAwakeAccumMs = 0;
    this.audioRunningSinceMs = this.audioState === 'running' ? now : null;
    this.audioSuspendCount = 0;
  }

  public exportReportJson(devicePower?: unknown): string {
    return JSON.stringify(
      {
        exportedAt: new Date().toISOString(),
        userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : 'node',
        devicePower: devicePower ?? null,
        telemetry: this.getSnapshot(),
        sessions: loadBatterySessions(),
      },
      null,
      2,
    );
  }
}

export const energyProfiler = new EnergyProfiler();

if (typeof window !== 'undefined') {
  (window as unknown as { __NAVIVOTE_ENERGY__?: unknown }).__NAVIVOTE_ENERGY__ = {
    getSnapshot: () => energyProfiler.getSnapshot(),
    reset: () => energyProfiler.reset(),
    exportReportJson: (power?: unknown) => energyProfiler.exportReportJson(power),
  };
}

/**
 * On-demand 1.2s requestAnimationFrame cadence probe (never runs continuously).
 * Detects iOS Low Power Mode (~30 fps cap) vs standard 60/120 fps.
 */
export function probeFrameRateAndLowPower(durationMs = 1200): Promise<EnergyFrameProbe> {
  if (typeof window === 'undefined' || typeof window.requestAnimationFrame !== 'function') {
    const fallback: EnergyFrameProbe = { sampledAt: Date.now(), avgFps: 0, lowPowerSuspected: false };
    return Promise.resolve(fallback);
  }
  return new Promise((resolve) => {
    let frames = 0;
    let firstTs = 0;
    const step = (ts: number) => {
      if (firstTs === 0) {
        firstTs = ts;
      } else {
        frames += 1;
      }
      const elapsed = ts - firstTs;
      if (elapsed >= durationMs) {
        const avgFps = elapsed > 0 ? (frames / elapsed) * 1000 : 0;
        energyProfiler.setFrameProbe(avgFps);
        resolve(energyProfiler.getSnapshot().frameProbe!);
        return;
      }
      window.requestAnimationFrame(step);
    };
    window.requestAnimationFrame(step);
  });
}

export function loadBatterySessions(): BatteryDriveSession[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(BATTERY_SESSIONS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as BatteryDriveSession[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveBatterySession(session: BatteryDriveSession): BatteryDriveSession[] {
  const next = [session, ...loadBatterySessions()].slice(0, 20);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(BATTERY_SESSIONS_KEY, JSON.stringify(next));
    } catch {
      // ignore storage quota
    }
  }
  return next;
}

export function clearBatterySessions(): BatteryDriveSession[] {
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(BATTERY_SESSIONS_KEY, '[]');
    } catch {
      // ignore
    }
  }
  return [];
}
