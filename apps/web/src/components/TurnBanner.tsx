import { maneuverToKo, type NextTurnVote } from '@navivote/consensus';
import { RefreshCw, Volume2, VolumeX } from 'lucide-react';
import { formatConsensusStatusKo, formatDistanceKo, TIE_REASON_KO } from '../services/format';
import { ManeuverIcon } from './ManeuverIcon';

interface TurnBannerProps {
  vote: NextTurnVote;
  cooldownRemainingMs: number;
  loading: boolean;
  ttsEnabled: boolean;
  theme?: 'day' | 'night';
  onToggleTts: () => void;
  onManualRevote: () => void;
}

export function TurnBanner({
  vote,
  cooldownRemainingMs,
  loading,
  ttsEnabled,
  theme = 'night',
  onToggleTts,
  onManualRevote,
}: TurnBannerProps) {
  const pillClass =
    vote.status === 'UNANIMOUS'
      ? 'pill pill-unanimous'
      : vote.status === 'MAJORITY'
        ? 'pill pill-majority'
        : vote.status === 'NO_ROUTE'
          ? 'pill pill-error'
          : 'pill pill-tie';

  const borderColor =
    vote.status === 'UNANIMOUS'
      ? 'rgba(16,185,129,0.65)'
      : vote.status === 'MAJORITY'
        ? 'rgba(56,189,248,0.65)'
        : vote.status === 'NO_ROUTE'
          ? 'rgba(244,63,94,0.65)'
          : 'rgba(245,158,11,0.7)';

  const isDay = theme === 'day';
  const bannerBg = isDay
    ? 'linear-gradient(135deg, #1d4ed8 0%, #1e40af 100%)'
    : 'linear-gradient(135deg, #162340 0%, #0f172a 100%)';

  const cooldownSec = Math.ceil(cooldownRemainingMs / 1000);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      <div
        className="card-elevated"
        style={{
          padding: '8px 10px',
          borderColor,
          background: bannerBg,
          boxShadow: '0 6px 18px rgba(0, 0, 0, 0.32)',
        }}
      >
        <div className="row-between" style={{ alignItems: 'center', gap: 8 }}>
          <div className="row" style={{ alignItems: 'center', gap: 9, flex: 1, minWidth: 0 }}>
            <div
              style={{
                width: 44,
                height: 44,
                minWidth: 44,
                borderRadius: 12,
                background: 'rgba(255,255,255,0.14)',
                border: `1px solid ${borderColor}`,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: '#ffffff',
              }}
            >
              <ManeuverIcon maneuver={vote.maneuver} size={26} />
            </div>
            <div style={{ minWidth: 0, flex: 1 }}>
              <div className="row" style={{ gap: 5, flexWrap: 'nowrap', overflow: 'hidden', marginBottom: 2 }}>
                <span
                  className="tabular"
                  style={{ fontSize: 23, fontWeight: 900, lineHeight: 1.05, color: '#ffffff', flexShrink: 0 }}
                >
                  {vote.status === 'NO_ROUTE' ? '—' : formatDistanceKo(vote.distanceToTurnM)}
                </span>
                <span className={pillClass} style={{ fontSize: 10.5, padding: '2px 7px' }}>
                  {formatConsensusStatusKo(
                    vote.status,
                    vote.agreeingProviders.length,
                    vote.providerVotes.length,
                  )}
                </span>
                {vote.tieBreakReason !== 'NONE' && TIE_REASON_KO[vote.tieBreakReason] && (
                  <span className="pill" style={{ fontSize: 10, padding: '2px 6px' }}>
                    {TIE_REASON_KO[vote.tieBreakReason]}
                  </span>
                )}
              </div>
              <div
                style={{
                  fontSize: 14,
                  fontWeight: 700,
                  color: '#ffffff',
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                {vote.roadName ? `${vote.roadName} · ` : ''}
                {maneuverToKo(vote.maneuver)}
              </div>
            </div>
          </div>

          <div className="row" style={{ gap: 5, flexShrink: 0 }}>
            <button
              type="button"
              className="turn-icon-btn"
              onClick={onManualRevote}
              disabled={loading}
              aria-label="재투표"
              title="수동 재투표"
            >
              <RefreshCw size={15} className={loading ? 'spin' : undefined} />
            </button>
            <button
              type="button"
              className={`turn-icon-btn ${ttsEnabled ? 'on' : ''}`}
              onClick={onToggleTts}
              aria-label={ttsEnabled ? '음성 안내 끄기' : '음성 안내 켜기'}
              title={ttsEnabled ? '음성 안내 ON' : '음성 안내 OFF'}
            >
              {ttsEnabled ? <Volume2 size={15} /> : <VolumeX size={15} />}
            </button>
          </div>
        </div>

        {cooldownSec > 0 && (
          <div
            style={{
              marginTop: 5,
              fontSize: 10.5,
              color: '#bae6fd',
              background: 'rgba(15,23,42,0.45)',
              border: '1px solid rgba(56,189,248,0.35)',
              borderRadius: 7,
              padding: '2px 7px',
            }}
            className="tabular"
          >
            자동 재투표 대기 중 ({cooldownSec}초)
          </div>
        )}
      </div>

      {/* Secondary (next-after-next) turn sub-pill + tunnel context tag */}
      {(vote.secondaryTurn || vote.tunnelContext) && (
        <div className="row" style={{ gap: 5, flexWrap: 'wrap' }}>
          {vote.secondaryTurn && (
            <div
              className="row"
              style={{
                background: isDay ? 'rgba(30, 58, 138, 0.94)' : 'rgba(15, 23, 42, 0.92)',
                border: '1px solid rgba(148,163,184,0.35)',
                borderRadius: 9,
                padding: '3px 9px',
                gap: 5,
                color: '#ffffff',
                fontSize: 11.5,
                fontWeight: 800,
              }}
            >
              <ManeuverIcon maneuver={vote.secondaryTurn.maneuver} size={14} />
              <span className="tabular">{formatDistanceKo(vote.secondaryTurn.distanceAfterPrimaryM)}</span>
              {vote.secondaryTurn.roadName && (
                <span style={{ fontWeight: 600, opacity: 0.88, fontSize: 11 }}>
                  {vote.secondaryTurn.roadName}
                </span>
              )}
            </div>
          )}
          {vote.tunnelContext && (
            <div
              className="pill"
              style={{
                background: 'rgba(15, 23, 42, 0.88)',
                borderColor: 'rgba(56,189,248,0.45)',
                color: '#bae6fd',
                fontSize: 10.5,
                padding: '2px 8px',
              }}
            >
              {vote.tunnelContext}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
