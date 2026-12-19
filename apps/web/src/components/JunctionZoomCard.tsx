import { maneuverToKo, type ManeuverType } from '@navivote/consensus';
import { X } from 'lucide-react';
import { formatDistanceKo } from '../services/format';

interface JunctionZoomCardProps {
  maneuver: ManeuverType;
  roadName: string;
  distanceToTurnM: number;
  secondaryRoadName?: string;
  onDismiss: () => void;
}

const COMPLEX_MANEUVERS = new Set<ManeuverType>([
  'LEFT',
  'SHARP_LEFT',
  'SLIGHT_LEFT',
  'RIGHT',
  'SHARP_RIGHT',
  'SLIGHT_RIGHT',
  'HIGHWAY_ENTER',
  'HIGHWAY_EXIT',
  'ROUNDABOUT',
  'UTURN',
]);

export function shouldShowJunctionZoom(
  maneuver: ManeuverType,
  distanceToTurnM: number,
): boolean {
  return COMPLEX_MANEUVERS.has(maneuver) && distanceToTurnM > 10 && distanceToTurnM <= 300;
}

function renderActivePath(maneuver: ManeuverType): { pathD: string; arrowPoints: string } {
  switch (maneuver) {
    case 'LEFT':
    case 'SHARP_LEFT':
      return {
        pathD: 'M 92 78 L 92 48 Q 92 34 76 34 L 34 34',
        arrowPoints: '36,27 22,34 36,41',
      };
    case 'SLIGHT_LEFT':
      return {
        pathD: 'M 98 78 L 98 52 L 62 20',
        arrowPoints: '68,16 54,14 58,27',
      };
    case 'RIGHT':
    case 'SHARP_RIGHT':
      return {
        pathD: 'M 92 78 L 92 48 Q 92 34 108 34 L 152 34',
        arrowPoints: '148,27 162,34 148,41',
      };
    case 'SLIGHT_RIGHT':
    case 'HIGHWAY_EXIT':
      return {
        pathD: 'M 86 78 L 86 52 L 128 20',
        arrowPoints: '122,16 136,14 132,27',
      };
    case 'HIGHWAY_ENTER':
      return {
        pathD: 'M 118 78 L 100 44 L 92 18',
        arrowPoints: '85,22 92,8 99,22',
      };
    case 'UTURN':
      return {
        pathD: 'M 106 78 L 106 34 Q 106 18 86 18 Q 66 18 66 34 L 66 56',
        arrowPoints: '59,52 66,66 73,52',
      };
    case 'ROUNDABOUT':
      return {
        pathD: 'M 92 78 L 92 56 A 18 18 0 1 0 74 38 L 46 38',
        arrowPoints: '48,31 35,38 48,45',
      };
    default:
      return {
        pathD: 'M 92 78 L 92 20',
        arrowPoints: '85,24 92,10 99,24',
      };
  }
}

export function JunctionZoomCard({
  maneuver,
  roadName,
  distanceToTurnM,
  secondaryRoadName,
  onDismiss,
}: JunctionZoomCardProps) {
  const isHighway =
    maneuver === 'HIGHWAY_ENTER' ||
    maneuver === 'HIGHWAY_EXIT' ||
    /(IC|JC|고속도로)/i.test(roadName);
  const { pathD, arrowPoints } = renderActivePath(maneuver);

  return (
    <div className="junction-zoom-card" aria-label="교차로 분기점 확대 안내">
      <div className={`junction-sign-header ${isHighway ? 'highway' : 'urban'}`}>
        <div className="junction-sign-title">
          <span className="junction-dist-pill">{formatDistanceKo(distanceToTurnM)}</span>
          <span className="junction-road-text">
            {roadName || maneuverToKo(maneuver)}
          </span>
        </div>
        <button
          type="button"
          className="junction-close-btn"
          onClick={onDismiss}
          aria-label="확대도 닫기"
        >
          <X size={14} />
        </button>
      </div>

      <div className="junction-diagram-body">
        <svg viewBox="0 0 184 84" className="junction-svg" aria-hidden="true">
          {/* Road deck background */}
          <rect x="0" y="0" width="184" height="84" fill="#1e293b" rx="8" />
          {/* Straight main stem */}
          <rect x="76" y="4" width="32" height="78" fill="#334155" />
          {/* Crossbar / forks */}
          <rect x="12" y="22" width="160" height="24" fill="#334155" rx="3" />
          <line x1="92" y1="8" x2="92" y2="80" stroke="rgba(255,255,255,0.22)" strokeDasharray="5 5" strokeWidth="1.5" />
          {/* Active highlighted trajectory (pink/magenta lane guide inspired by Korean navis) */}
          <path
            d={pathD}
            fill="none"
            stroke="#f472b6"
            strokeWidth="9"
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeOpacity="0.35"
          />
          <path
            d={pathD}
            fill="none"
            stroke="#ec4899"
            strokeWidth="4.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <polygon points={arrowPoints} fill="#f472b6" />
        </svg>

        <div className="junction-meta-col">
          <div className="junction-maneuver-badge">{maneuverToKo(maneuver)}</div>
          <div className="junction-sub-label">
            {secondaryRoadName ? `이후 ${secondaryRoadName}` : '분기점 유도선 준수'}
          </div>
        </div>
      </div>
    </div>
  );
}
