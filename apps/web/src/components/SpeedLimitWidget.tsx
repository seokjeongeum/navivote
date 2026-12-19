import type { SafetyEvaluationResult } from '@navivote/consensus';
import { AlertTriangle, Camera } from 'lucide-react';
import { formatDistanceKo } from '../services/format';

interface SpeedLimitWidgetProps {
  evaluation: SafetyEvaluationResult | null;
  theme?: 'day' | 'night';
  compact?: boolean;
}

const SOURCE_CAPTION_KO: Record<SafetyEvaluationResult['limitSource'], string> = {
  SCHOOL_ZONE: '스쿨존',
  CAMERA: '단속구간',
  OSM_MAXSPEED: 'OSM 도로',
  ROAD_DEFAULT: '도로추정',
};

export function SpeedLimitWidget({
  evaluation,
  theme = 'night',
  compact = false,
}: SpeedLimitWidgetProps) {
  if (!evaluation) return null;

  const isOverspeed = evaluation.overspeedLevel !== 'NONE';
  const isHighOverspeed = evaluation.overspeedLevel === 'HIGH';
  const cam = evaluation.upcomingCamera;
  const school = evaluation.upcomingSchoolZone;

  return (
    <div
      className={`speed-limit-stack ${isOverspeed ? 'overspeed' : ''} ${
        theme === 'day' ? 'day' : 'night'
      }`}
      aria-label={`제한속도 ${evaluation.speedLimitKmh} km/h`}
    >
      <div
        className={`speed-sign-circle ${isHighOverspeed ? 'pulse-danger' : isOverspeed ? 'pulse-warn' : ''}`}
        style={compact ? { width: 42, height: 42, fontSize: 16 } : undefined}
        title={`제한속도 ${evaluation.speedLimitKmh} km/h (${SOURCE_CAPTION_KO[evaluation.limitSource]} · 실제 도로 표지판 우선)`}
      >
        <span>{evaluation.speedLimitKmh}</span>
      </div>

      {cam && (
        <div className="safety-pill camera" role="status">
          <Camera size={11} />
          <span>
            {cam.item.type === 'CAMERA_SIGNAL_SPEED' ? '신호·과속' : '과속'}{' '}
            {cam.item.speedLimitKmh}
          </span>
          <strong>{formatDistanceKo(cam.distanceM)}</strong>
        </div>
      )}

      {(evaluation.inSchoolZone || school) && (
        <div className="safety-pill school" role="status">
          <AlertTriangle size={11} />
          <span>어린이 보호</span>
          <strong>
            {evaluation.inSchoolZone
              ? '진입중'
              : school
                ? formatDistanceKo(school.distanceM)
                : '30'}
          </strong>
        </div>
      )}

      {!compact && (
        <span className="safety-source-hint">
          {SOURCE_CAPTION_KO[evaluation.limitSource]} · 표지판 우선
        </span>
      )}
    </div>
  );
}
