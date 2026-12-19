import { maneuverToKo, PROVIDER_LABEL_KO, type NormalizedRoute } from '@navivote/consensus';
import { Milestone, X } from 'lucide-react';
import { formatDistanceKo, formatDurationKo, formatTollKo } from '../services/format';
import { ManeuverIcon } from './ManeuverIcon';

interface TurnListSheetProps {
  open: boolean;
  route: NormalizedRoute | null;
  destinationName: string;
  onClose: () => void;
}

const HIGHWAY_PATTERN = /(IC|JC|분기점|고속도로|터널|요금소|휴게소|나들목)/i;

export function TurnListSheet({
  open,
  route,
  destinationName,
  onClose,
}: TurnListSheetProps) {
  if (!open || !route) return null;

  const highwayNodes = route.steps.filter(
    (s) =>
      s.maneuver === 'HIGHWAY_ENTER' ||
      s.maneuver === 'HIGHWAY_EXIT' ||
      HIGHWAY_PATTERN.test(s.roadName) ||
      HIGHWAY_PATTERN.test(s.instruction),
  );

  return (
    <div className="sheet-backdrop" onClick={onClose} role="dialog" aria-modal="true" aria-label="전체 경로 상세">
      <div className="sheet-card" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-header">
          <div>
            <div style={{ fontSize: 15, fontWeight: 800 }}>
              전체 경로 상세 · {PROVIDER_LABEL_KO[route.provider]} 기준
            </div>
            <div className="muted" style={{ fontSize: 12, marginTop: 2 }}>
              {destinationName} · {formatDurationKo(route.summary.totalDurationSec)} ·{' '}
              {formatDistanceKo(route.summary.totalDistanceM)} ·{' '}
              {formatTollKo(route.summary.tollFareKrw)}
            </div>
          </div>
          <button type="button" className="icon-close-btn" onClick={onClose} aria-label="닫기">
            <X size={18} />
          </button>
        </div>

        {highwayNodes.length > 0 && (
          <div className="highway-timeline-strip">
            <div className="highway-strip-label">
              <Milestone size={13} /> 주요 IC · JC · 터널 타임라인
            </div>
            <div className="highway-chips">
              {highwayNodes.map((step) => (
                <div key={`hw-${step.index}`} className="highway-chip">
                  <span className="highway-chip-name">{step.roadName || maneuverToKo(step.maneuver)}</span>
                  <span className="highway-chip-dist">
                    {formatDistanceKo(step.cumulativeDistanceM)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="turn-list-scroll">
          {route.steps.map((step) => (
            <div key={step.index} className="turn-list-row">
              <div className="turn-list-icon">
                <ManeuverIcon maneuver={step.maneuver} size={20} />
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 13.5, fontWeight: 700, lineHeight: 1.3 }}>
                  {step.roadName || maneuverToKo(step.maneuver)}
                </div>
                <div className="muted" style={{ fontSize: 12, marginTop: 2 }}>
                  {step.instruction}
                </div>
              </div>
              <div style={{ textAlign: 'right', flexShrink: 0 }}>
                <div style={{ fontSize: 12.5, fontWeight: 800 }}>
                  {formatDistanceKo(step.stepDistanceM)}
                </div>
                <div className="muted" style={{ fontSize: 10.5 }}>
                  누적 {formatDistanceKo(step.cumulativeDistanceM)}
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
