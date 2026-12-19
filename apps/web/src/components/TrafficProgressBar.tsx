import type { TrafficLevel, TrafficSegment } from '@navivote/consensus';

interface TrafficProgressBarProps {
  segments?: TrafficSegment[];
  progressRatio: number; // 0..1
  theme?: 'day' | 'night';
}

const LEVEL_COLOR: Record<TrafficLevel, string> = {
  SMOOTH: '#22c55e',
  SLOW: '#f59e0b',
  CONGESTED: '#ef4444',
  BLOCKED: '#b91c1c',
  UNKNOWN: '#3b82f6',
};

export function TrafficProgressBar({
  segments,
  progressRatio,
  theme = 'night',
}: TrafficProgressBarProps) {
  const clamped = Math.max(0, Math.min(1, progressRatio));
  const list: TrafficSegment[] =
    segments && segments.length > 0
      ? segments
      : [{ startRatio: 0, endRatio: 1, level: 'UNKNOWN' }];

  return (
    <div
      style={{
        position: 'relative',
        height: 10,
        borderRadius: 999,
        background: theme === 'day' ? '#e2e8f0' : '#1e293b',
        overflow: 'visible',
        display: 'flex',
        alignItems: 'center',
      }}
      aria-label={`경로 교통 진행률 ${Math.round(clamped * 100)}%`}
    >
      <div
        style={{
          position: 'relative',
          width: '100%',
          height: 7,
          borderRadius: 999,
          overflow: 'hidden',
          background: theme === 'day' ? '#cbd5e1' : '#334155',
        }}
      >
        {list.map((seg, i) => {
          const leftPct = Math.max(0, Math.min(100, seg.startRatio * 100));
          const widthPct = Math.max(1, Math.min(100 - leftPct, (seg.endRatio - seg.startRatio) * 100));
          return (
            <div
              key={i}
              style={{
                position: 'absolute',
                top: 0,
                bottom: 0,
                left: `${leftPct}%`,
                width: `${widthPct}%`,
                background: LEVEL_COLOR[seg.level] ?? '#3b82f6',
              }}
            />
          );
        })}
        {/* Completed dimmed overlay */}
        <div
          style={{
            position: 'absolute',
            top: 0,
            bottom: 0,
            left: 0,
            width: `${clamped * 100}%`,
            background: theme === 'day' ? 'rgba(148,163,184,0.82)' : 'rgba(15,23,42,0.72)',
          }}
        />
      </div>

      {/* Moving progress marker */}
      <div
        style={{
          position: 'absolute',
          left: `calc(${clamped * 100}% - 8px)`,
          width: 16,
          height: 16,
          borderRadius: 999,
          background: '#ffffff',
          border: '2.5px solid #2563eb',
          boxShadow: '0 2px 6px rgba(0,0,0,0.45)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <div
          style={{
            width: 0,
            height: 0,
            borderTop: '3.5px solid transparent',
            borderBottom: '3.5px solid transparent',
            borderLeft: '6px solid #2563eb',
            marginLeft: 1,
          }}
        />
      </div>
    </div>
  );
}
