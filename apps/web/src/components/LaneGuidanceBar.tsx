import { PROVIDER_LABEL_KO, type LaneArrow, type LaneVoteResult } from '@navivote/consensus';
import {
  ArrowUp,
  ArrowUpLeft,
  ArrowUpRight,
  Bus,
  CornerUpLeft,
  CornerUpRight,
  Undo2,
} from 'lucide-react';
import { formatDistanceKo, PROVIDER_COLOR } from '../services/format';

interface LaneGuidanceBarProps {
  laneVote: LaneVoteResult;
  theme: 'day' | 'night';
}

function LaneArrowGlyph({ arrow, active }: { arrow: LaneArrow; active: boolean }) {
  const color = active ? '#f472b6' : '#64748b';
  const stroke = active ? 2.8 : 2;
  switch (arrow) {
    case 'BUS':
      return <Bus size={15} color={active ? '#60a5fa' : '#64748b'} strokeWidth={2.2} />;
    case 'UTURN':
      return <Undo2 size={15} color={color} strokeWidth={stroke} />;
    case 'LEFT':
      return <CornerUpLeft size={16} color={color} strokeWidth={stroke} />;
    case 'SLIGHT_LEFT':
      return <ArrowUpLeft size={16} color={color} strokeWidth={stroke} />;
    case 'RIGHT':
      return <CornerUpRight size={16} color={color} strokeWidth={stroke} />;
    case 'SLIGHT_RIGHT':
      return <ArrowUpRight size={16} color={color} strokeWidth={stroke} />;
    case 'STRAIGHT':
    default:
      return <ArrowUp size={16} color={active ? '#ffffff' : '#64748b'} strokeWidth={stroke} />;
  }
}

export function LaneGuidanceBar({ laneVote, theme }: LaneGuidanceBarProps) {
  const isDay = theme === 'day';
  const barBg = isDay ? 'rgba(15, 23, 42, 0.9)' : 'rgba(9, 14, 26, 0.92)';

  return (
    <div
      style={{
        alignSelf: 'center',
        width: '100%',
        maxWidth: 344,
        background: barBg,
        border: '1px solid rgba(148,163,184,0.34)',
        borderRadius: 12,
        padding: '6px 8px',
        boxShadow: '0 6px 16px rgba(0,0,0,0.45)',
        backdropFilter: 'blur(8px)',
      }}
    >
      <div className="row-between" style={{ marginBottom: 4, gap: 6 }}>
        <span style={{ fontSize: 10, fontWeight: 800, color: '#e2e8f0' }}>
          3사 차로 투표 · {laneVote.summaryKo}
        </span>
        {laneVote.distanceM !== undefined && (
          <span className="tabular" style={{ fontSize: 10, fontWeight: 800, color: '#93c5fd' }}>
            {formatDistanceKo(laneVote.distanceM)}
          </span>
        )}
      </div>

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: `repeat(${laneVote.lanes.length}, 1fr)`,
          gap: 2,
          alignItems: 'center',
        }}
      >
        {laneVote.lanes.map((slot, idx) => (
          <div
            key={slot.index}
            style={{
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '4px 2px',
              borderLeft:
                idx > 0
                  ? idx === 1 && laneVote.lanes[0]?.isBusOnly
                    ? '1.5px solid #38bdf8'
                    : '1px dashed rgba(148,163,184,0.32)'
                  : 'none',
              background: slot.recommended ? 'rgba(244, 114, 182, 0.14)' : 'transparent',
              borderRadius: 6,
            }}
            title={
              slot.votesFor.length > 0
                ? `${slot.index + 1}차로 찬성: ${slot.votesFor.map((p) => PROVIDER_LABEL_KO[p]).join(', ')}`
                : `${slot.index + 1}차로`
            }
          >
            <div style={{ display: 'flex', gap: 1 }}>
              {slot.arrows.slice(0, 2).map((arrow, aIdx) => (
                <LaneArrowGlyph key={aIdx} arrow={arrow} active={slot.recommended} />
              ))}
            </div>
            <div style={{ display: 'flex', gap: 2, marginTop: 3, minHeight: 5 }}>
              {slot.votesFor.map((p) => (
                <span
                  key={p}
                  style={{
                    width: 4,
                    height: 4,
                    borderRadius: 999,
                    background: PROVIDER_COLOR[p],
                    display: 'inline-block',
                  }}
                />
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
