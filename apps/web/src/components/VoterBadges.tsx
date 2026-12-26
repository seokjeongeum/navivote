import {
  ALL_PROVIDERS,
  maneuverToKo,
  PROVIDER_LABEL_KO,
  type NextTurnVote,
  type ProviderError,
} from '@navivote/consensus';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { useState } from 'react';
import { formatDurationKo, formatEtaDeltaKo, PROVIDER_COLOR } from '../services/format';

interface VoterBadgesProps {
  vote: NextTurnVote;
  errors: ProviderError[];
  /** Compact 1-row strip for active driving HUD (hides unconfigured MISSING_KEY providers, tap to expand). */
  compact?: boolean;
}

export function VoterBadges({ vote, errors, compact = false }: VoterBadgesProps) {
  const [expanded, setExpanded] = useState(false);

  const visibleProviders = compact
    ? ALL_PROVIDERS.filter((provider) => {
        const opt = vote.providerVotes.find((v) => v.provider === provider);
        const err = errors.find((e) => e.provider === provider);
        const isUnconfiguredKey =
          !opt && err?.code === 'MISSING_KEY' && vote.providerVotes.length > 0;
        return !isUnconfiguredKey;
      })
    : [...ALL_PROVIDERS];

  if (compact && !expanded) {
    return (
      <button
        type="button"
        className="voter-compact-strip"
        onClick={() => setExpanded(true)}
        aria-label="공급자별 투표 상세 펼치기"
      >
        <div className="voter-compact-items">
          {visibleProviders.map((provider) => {
            const opt = vote.providerVotes.find((v) => v.provider === provider);
            const isWinner = vote.winningProvider === provider;
            const isAgreeing = vote.agreeingProviders.includes(provider);
            const isFasterDissenter =
              !isAgreeing && (opt?.etaDeltaFromWinnerSec ?? 0) <= -30;

            return (
              <span
                key={provider}
                className={`voter-mini-chip ${isWinner ? 'winner' : ''}`}
                style={{
                  borderColor: isWinner
                    ? PROVIDER_COLOR[provider]
                    : isFasterDissenter
                      ? 'rgba(245, 158, 11, 0.7)'
                      : 'rgba(148, 163, 184, 0.25)',
                }}
              >
                <strong style={{ color: PROVIDER_COLOR[provider] }}>
                  {PROVIDER_LABEL_KO[provider]}
                </strong>
                {opt ? (
                  <>
                    <span>{maneuverToKo(opt.maneuver)}</span>
                    <span className="tabular voter-mini-eta">
                      {isWinner
                        ? formatDurationKo(opt.remainingDurationSec)
                        : formatEtaDeltaKo(opt.etaDeltaFromWinnerSec, false)}
                    </span>
                  </>
                ) : (
                  <span style={{ color: '#fda4af' }}>오류</span>
                )}
              </span>
            );
          })}
        </div>
        <ChevronDown size={14} color="#94a3b8" style={{ flexShrink: 0 }} />
      </button>
    );
  }

  const colCount = Math.max(1, visibleProviders.length);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      <div style={{ display: 'grid', gridTemplateColumns: `repeat(${colCount}, 1fr)`, gap: 6 }}>
        {visibleProviders.map((provider) => {
          const opt = vote.providerVotes.find((v) => v.provider === provider);
          const err = errors.find((e) => e.provider === provider);
          const isWinner = vote.winningProvider === provider;
          const isAgreeing = vote.agreeingProviders.includes(provider);
          const isDissenting = vote.dissentingProviders.includes(provider);
          const isFasterDissenter =
            isDissenting && (opt?.etaDeltaFromWinnerSec ?? 0) <= -30;
          const isUnconfiguredKey =
            !opt && err?.code === 'MISSING_KEY' && vote.providerVotes.length > 0;

          const statusLabel = isUnconfiguredKey
            ? '미연결'
            : !opt
              ? '오류'
              : isAgreeing
                ? '일치'
                : '이탈';
          const statusColor = isUnconfiguredKey
            ? '#94a3b8'
            : !opt
              ? '#fda4af'
              : isAgreeing
                ? '#6ee7b7'
                : '#fcd34d';

          return (
            <div
              key={provider}
              style={{
                background: isWinner
                  ? 'rgba(30, 41, 59, 0.95)'
                  : 'rgba(18, 26, 47, 0.9)',
                border: `1px solid ${
                  isWinner
                    ? PROVIDER_COLOR[provider]
                    : isFasterDissenter
                      ? 'rgba(245, 158, 11, 0.7)'
                      : 'var(--border)'
                }`,
                borderRadius: 12,
                padding: '7px 8px',
                display: 'flex',
                flexDirection: 'column',
                gap: 3,
                minWidth: 0,
              }}
            >
              <div className="row-between" style={{ gap: 4 }}>
                <span
                  style={{
                    fontSize: 12,
                    fontWeight: 800,
                    color: PROVIDER_COLOR[provider],
                  }}
                >
                  {PROVIDER_LABEL_KO[provider]}
                </span>
                <span style={{ fontSize: 11, fontWeight: 700, color: statusColor }}>
                  {statusLabel}
                </span>
              </div>

              {opt ? (
                <>
                  <div
                    style={{
                      fontSize: 12,
                      fontWeight: 700,
                      color: 'var(--text-primary)',
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                    }}
                  >
                    {maneuverToKo(opt.maneuver)}
                  </div>
                  <div
                    className="muted tabular"
                    style={{
                      fontSize: 10.5,
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                    }}
                  >
                    {opt.distanceToTurnM >= 1000
                      ? `${(opt.distanceToTurnM / 1000).toFixed(1)}km`
                      : `${Math.round(opt.distanceToTurnM)}m`}
                    {opt.roadName ? ` · ${opt.roadName}` : ''}
                  </div>
                  <div className="row-between" style={{ gap: 4 }}>
                    <span className="tabular muted" style={{ fontSize: 11 }}>
                      {formatDurationKo(opt.remainingDurationSec)}
                    </span>
                    <span
                      className="tabular"
                      style={{
                        fontSize: 10,
                        fontWeight: 800,
                        padding: '1px 5px',
                        borderRadius: 6,
                        background: isWinner
                          ? 'rgba(59,130,246,0.2)'
                          : isFasterDissenter
                            ? 'rgba(245,158,11,0.25)'
                            : 'rgba(148,163,184,0.14)',
                        color: isWinner
                          ? '#bfdbfe'
                          : isFasterDissenter
                            ? '#fde68a'
                            : '#cbd5e1',
                      }}
                    >
                      {formatEtaDeltaKo(opt.etaDeltaFromWinnerSec, isWinner)}
                    </span>
                  </div>
                </>
              ) : isUnconfiguredKey ? (
                <div style={{ fontSize: 11, color: '#94a3b8', lineHeight: 1.3 }}>
                  키 미설정
                </div>
              ) : (
                <div style={{ fontSize: 11, color: '#fda4af', lineHeight: 1.3 }}>
                  {err?.code ?? 'OFFLINE'}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {compact && (
        <button
          type="button"
          className="voter-collapse-btn"
          onClick={() => setExpanded(false)}
          aria-label="공급자 투표 카드 접기"
        >
          <ChevronUp size={13} /> 접기
        </button>
      )}
    </div>
  );
}
