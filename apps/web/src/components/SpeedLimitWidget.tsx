import type { SafetyEvaluationResult } from '@navivote/consensus';
import { Camera } from 'lucide-react';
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

function SchoolZoneTriangleIcon({ size = 40 }: { size?: number }) {
  return (
    <svg width={size} height={Math.round(size * 0.9)} viewBox="0 0 44 40" aria-hidden="true">
      <path
        d="M22 3 L41 36 Q42 38 39.5 38 L4.5 38 Q2 38 3 36 Z"
        fill="#facc15"
        stroke="#dc2626"
        strokeWidth="3.2"
        strokeLinejoin="round"
      />
      {/* Two children walking silhouette */}
      <circle cx="17.5" cy="17.5" r="2.3" fill="#0f172a" />
      <path d="M15 21 L20 21 L21 29 L19 29 L18.5 34 L16.2 34 L15.7 29 L14 29 Z" fill="#0f172a" />
      <circle cx="26.5" cy="19.5" r="2.0" fill="#0f172a" />
      <path d="M24.2 22.5 L28.5 22.5 L29.2 30 L27.5 30 L27 34 L25.2 34 L24.8 30 L23.5 30 Z" fill="#0f172a" />
      <path d="M19.8 23.5 L24.4 24.5" stroke="#0f172a" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

function SpeedBumpTriangleIcon({ size = 40 }: { size?: number }) {
  return (
    <svg width={size} height={Math.round(size * 0.9)} viewBox="0 0 44 40" aria-hidden="true">
      <path
        d="M22 3 L41 36 Q42 38 39.5 38 L4.5 38 Q2 38 3 36 Z"
        fill="#facc15"
        stroke="#dc2626"
        strokeWidth="3.2"
        strokeLinejoin="round"
      />
      {/* Korean speed bump hump silhouette */}
      <path
        d="M10 31 L14 31 C16 25 28 25 30 31 L34 31 L34 33 L10 33 Z"
        fill="#0f172a"
      />
    </svg>
  );
}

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
  const bump = evaluation.upcomingSpeedBump;
  const showSchoolSign = evaluation.inSchoolZone || Boolean(school);

  return (
    <div
      className={`speed-limit-stack ${isOverspeed ? 'overspeed' : ''} ${
        theme === 'day' ? 'day' : 'night'
      }`}
      aria-label={`제한속도 ${evaluation.speedLimitKmh} km/h`}
    >
      <div className="speed-signs-row">
        <div
          className={`speed-sign-circle ${isHighOverspeed ? 'pulse-danger' : isOverspeed ? 'pulse-warn' : ''}`}
          style={compact ? { width: 42, height: 42, fontSize: 16 } : undefined}
          title={`제한속도 ${evaluation.speedLimitKmh} km/h (${SOURCE_CAPTION_KO[evaluation.limitSource]} · 실제 도로 표지판 우선)`}
        >
          <span>{evaluation.speedLimitKmh}</span>
        </div>

        {showSchoolSign && (
          <div className="safety-triangle-badge" role="status" aria-label="어린이 보호구역">
            <SchoolZoneTriangleIcon size={compact ? 36 : 42} />
            <span className="safety-tri-dist school">
              {evaluation.inSchoolZone
                ? '보호구역'
                : school
                  ? formatDistanceKo(school.distanceM)
                  : '30'}
            </span>
          </div>
        )}

        {bump && (
          <div className="safety-triangle-badge" role="status" aria-label="과속방지턱 주의">
            <SpeedBumpTriangleIcon size={compact ? 36 : 42} />
            <span className="safety-tri-dist bump">{formatDistanceKo(bump.distanceM)}</span>
          </div>
        )}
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

      {!compact && (
        <span className="safety-source-hint">
          {SOURCE_CAPTION_KO[evaluation.limitSource]} · 표지판 우선
        </span>
      )}
    </div>
  );
}
