import { CheckCircle2, Flag, Star } from 'lucide-react';
import { formatDistanceKo, formatDurationKo } from '../services/format';

interface ArrivalSummaryModalProps {
  open: boolean;
  destinationName: string;
  elapsedSec: number;
  totalDistanceM: number;
  voteCounts: {
    total: number;
    unanimous: number;
    majority: number;
    tie: number;
  };
  savedFavorite: boolean;
  onSaveFavorite: () => void;
  onFinish: () => void;
}

export function ArrivalSummaryModal({
  open,
  destinationName,
  elapsedSec,
  totalDistanceM,
  voteCounts,
  savedFavorite,
  onSaveFavorite,
  onFinish,
}: ArrivalSummaryModalProps) {
  if (!open) return null;

  return (
    <div className="sheet-backdrop center" role="dialog" aria-modal="true" aria-label="목적지 도착 요약">
      <div className="arrival-modal-card">
        <div className="arrival-badge">
          <Flag size={24} />
        </div>
        <h2 style={{ margin: '10px 0 4px', fontSize: 19, fontWeight: 900 }}>목적지 도착 완료</h2>
        <div className="muted" style={{ fontSize: 13 }}>{destinationName}</div>

        <div className="arrival-stats-grid">
          <div className="arrival-stat">
            <span className="muted">실제 주행시간</span>
            <strong>{formatDurationKo(Math.max(60, elapsedSec))}</strong>
          </div>
          <div className="arrival-stat">
            <span className="muted">총 이동거리</span>
            <strong>{formatDistanceKo(totalDistanceM)}</strong>
          </div>
        </div>

        <div className="arrival-vote-box">
          <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 6 }}>
            3사 다수결 주행 요약 (총 {voteCounts.total}회 투표)
          </div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', justifyContent: 'center' }}>
            <span className="pill" style={{ color: '#22c55e', borderColor: 'rgba(34,197,94,0.35)' }}>
              만장일치 {voteCounts.unanimous}
            </span>
            <span className="pill" style={{ color: '#38bdf8', borderColor: 'rgba(56,189,248,0.35)' }}>
              다수결 {voteCounts.majority}
            </span>
            <span className="pill" style={{ color: '#f59e0b', borderColor: 'rgba(245,158,11,0.35)' }}>
              동률 해소 {voteCounts.tie}
            </span>
          </div>
        </div>

        <div style={{ display: 'flex', gap: 8, width: '100%', marginTop: 14 }}>
          <button
            type="button"
            className="btn-secondary"
            style={{ flex: 1 }}
            disabled={savedFavorite}
            onClick={onSaveFavorite}
          >
            {savedFavorite ? <CheckCircle2 size={15} /> : <Star size={15} />}
            {savedFavorite ? '즐겨찾기 저장됨' : '즐겨찾기 저장'}
          </button>
          <button
            type="button"
            className="btn-primary"
            style={{ flex: 1.2 }}
            onClick={onFinish}
          >
            안내 종료
          </button>
        </div>
      </div>
    </div>
  );
}
