import {
  ALL_PROVIDERS,
  maneuverToKo,
  PROVIDER_LABEL_KO,
  type NextTurnVote,
  type ProviderError,
} from '@navivote/consensus';
import { formatDurationKo, formatEtaDeltaKo, PROVIDER_COLOR } from '../services/format';

interface VoterBadgesProps {
  vote: NextTurnVote;
  errors: ProviderError[];
}

export function VoterBadges({ vote, errors }: VoterBadgesProps) {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 6 }}>
      {ALL_PROVIDERS.map((provider) => {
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
              padding: '8px 8px',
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
  );
}
