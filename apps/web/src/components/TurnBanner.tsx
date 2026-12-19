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
    ? 'linear-gradient(135deg, #1d4ed8 0%, #1e3a8a 100%)'
    : 'linear-gradient(135deg, #162340 0%, #0f172a 100%)';

  const cooldownSec = Math.ceil(cooldownRemainingMs / 1000);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      <div
        className="card-elevated"
        style={{
          padding: 11,
          borderColor,
          background: bannerBg,
          boxShadow: '0 8px 22px rgba(0, 0, 0, 0.35)',
        }}
      >
        <div className="row-between" style={{ alignItems: 'flex-start', gap: 10 }}>
          <div className="row" style={{ alignItems: 'center', gap: 10, flex: 1, minWidth: 0 }}>
            <div
              style={{
                width: 52,
                height: 52,
                minWidth: 52,
                borderRadius: 14,
                background: 'rgba(255,255,255,0.12)',
                border: `1px solid ${borderColor}`,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: '#ffffff',
              }}
            >
              <ManeuverIcon maneuver={vote.maneuver} size={30} />
            </div>
            <div style={{ minWidth: 0, flex: 1 }}>
              <div className="row" style={{ gap: 5, flexWrap: 'wrap', marginBottom: 2 }}>
                <span
                  className="tabular"
                  style={{ fontSize: 26, fontWeight: 800, lineHeight: 1.05, color: '#ffffff' }}
                >
                  {vote.status === 'NO_ROUTE' ? '—' : formatDistanceKo(vote.distanceToTurnM)}
                </span>
                <span className={pillClass}>
                  {formatConsensusStatusKo(
                    vote.status,
                    vote.agreeingProviders.length,
                    vote.providerVotes.length,
                  )}
                </span>
                {vote.providerVotes.length === 2 && vote.offlineProviders.length === 1 && (
                  <span className="pill">2사 모드</span>
                )}
                {vote.tieBreakReason !== 'NONE' && TIE_REASON_KO[vote.tieBreakReason] && (
                  <span className="pill">{TIE_REASON_KO[vote.tieBreakReason]}</span>
                )}
              </div>
              <div
                style={{
                  fontSize: 15,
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
              <div
                style={{
                  fontSize: 11,
                  color: isDay ? '#dbeafe' : 'var(--text-secondary)',
                  marginTop: 2,
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                {vote.summaryKo}
              </div>
            </div>
          </div>

          <div className="stack" style={{ gap: 5 }}>
            <button
              type="button"
              className="btn btn-sm"
              onClick={onManualRevote}
              disabled={loading}
              aria-label="재투표"
              style={{
                minWidth: 70,
                background: 'rgba(15,23,42,0.45)',
                borderColor: 'rgba(255,255,255,0.28)',
                color: '#ffffff',
              }}
            >
              <RefreshCw size={13} className={loading ? 'spin' : undefined} />
              재투표
            </button>
            <button
              type="button"
              className="btn btn-sm"
              onClick={onToggleTts}
              aria-label={ttsEnabled ? '음성 안내 끄기' : '음성 안내 켜기'}
              style={{
                background: 'rgba(15,23,42,0.45)',
                borderColor: 'rgba(255,255,255,0.28)',
                color: '#ffffff',
              }}
            >
              {ttsEnabled ? <Volume2 size={13} /> : <VolumeX size={13} />}
              {ttsEnabled ? '음성 ON' : '음성 OFF'}
            </button>
          </div>
        </div>

        {cooldownSec > 0 && (
          <div
            style={{
              marginTop: 6,
              fontSize: 11,
              color: '#bae6fd',
              background: 'rgba(15,23,42,0.45)',
              border: '1px solid rgba(56,189,248,0.4)',
              borderRadius: 8,
              padding: '3px 8px',
            }}
            className="tabular"
          >
            자동 재투표 대기 중 ({cooldownSec}초 후 갱신 · 수동 재투표는 즉시 실행)
          </div>
        )}
      </div>

      {/* Secondary (next-after-next) turn sub-pill + tunnel context tag (like Naver/TMAP/KakaoNavi) */}
      {(vote.secondaryTurn || vote.tunnelContext) && (
        <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
          {vote.secondaryTurn && (
            <div
              className="row"
              style={{
                background: isDay ? 'rgba(30, 58, 138, 0.92)' : 'rgba(15, 23, 42, 0.92)',
                border: '1px solid rgba(148,163,184,0.35)',
                borderRadius: 10,
                padding: '4px 10px',
                gap: 6,
                color: '#ffffff',
                fontSize: 12,
                fontWeight: 800,
              }}
            >
              <ManeuverIcon maneuver={vote.secondaryTurn.maneuver} size={15} />
              <span className="tabular">{formatDistanceKo(vote.secondaryTurn.distanceAfterPrimaryM)}</span>
              {vote.secondaryTurn.roadName && (
                <span style={{ fontWeight: 600, opacity: 0.85, fontSize: 11 }}>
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
                fontSize: 11,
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
