import { maneuverToKo, PROVIDER_LABEL_KO } from '@navivote/consensus';
import { Download, Trash2 } from 'lucide-react';
import {
  formatConsensusStatusKo,
  formatDistanceKo,
  formatEtaDeltaKo,
  formatTimeKo,
  PROVIDER_COLOR,
  TIE_REASON_KO,
} from '../services/format';
import { downloadVoteLogJson } from '../services/storage';
import type { VoteLogEntry } from '../types/app';

interface VoteLogScreenProps {
  entries: VoteLogEntry[];
  onClear: () => void;
}

export function VoteLogScreen({ entries, onClear }: VoteLogScreenProps) {
  return (
    <div className="screen-scroll">
      <div className="row-between">
        <div>
          <h2 style={{ margin: 0, fontSize: 20, fontWeight: 800 }}>투표 기록</h2>
          <div className="muted" style={{ fontSize: 12 }}>
            누적 {entries.length}건 (로컬 저장소 보관)
          </div>
        </div>
        <div className="row" style={{ gap: 6 }}>
          <button
            type="button"
            className="btn btn-sm"
            disabled={entries.length === 0}
            onClick={() => downloadVoteLogJson(entries)}
          >
            <Download size={14} /> JSON
          </button>
          <button
            type="button"
            className="btn btn-sm btn-danger"
            disabled={entries.length === 0}
            onClick={onClear}
          >
            <Trash2 size={14} /> 삭제
          </button>
        </div>
      </div>

      {entries.length === 0 ? (
        <div className="card muted" style={{ fontSize: 13, textAlign: 'center', padding: 28 }}>
          아직 기록된 회전 투표가 없습니다. 모의 주행이나 실제 주행을 시작하면 자동 기록됩니다.
        </div>
      ) : (
        entries.map((entry) => (
          <div key={entry.id} className="card stack" style={{ gap: 6 }}>
            <div className="row-between">
              <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                <span
                  className={`pill ${
                    entry.status === 'UNANIMOUS'
                      ? 'pill-unanimous'
                      : entry.status === 'MAJORITY'
                        ? 'pill-majority'
                        : entry.status === 'NO_ROUTE'
                          ? 'pill-error'
                          : 'pill-tie'
                  }`}
                >
                  {formatConsensusStatusKo(
                    entry.status,
                    entry.agreeingCount ?? (entry.status === 'UNANIMOUS' ? 3 : 2),
                    entry.providerVotes.length,
                  )}
                </span>
                <span className="pill" style={{ fontSize: 10 }}>
                  {entry.trigger}
                </span>
                {entry.tieBreakReason !== 'NONE' && TIE_REASON_KO[entry.tieBreakReason] && (
                  <span className="pill" style={{ fontSize: 10 }}>
                    {TIE_REASON_KO[entry.tieBreakReason]}
                  </span>
                )}
              </div>
              <span className="muted tabular" style={{ fontSize: 11 }}>
                {formatTimeKo(entry.timestamp)}
              </span>
            </div>

            <div style={{ fontSize: 14, fontWeight: 700 }}>
              {entry.roadName ? `${entry.roadName} · ` : ''}
              {maneuverToKo(entry.maneuver)} ({formatDistanceKo(entry.distanceToTurnM)})
            </div>
            <div className="muted" style={{ fontSize: 12 }}>
              {entry.summaryKo}
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 6, marginTop: 2 }}>
              {entry.providerVotes.map((pv) => {
                const isWinner = pv.provider === entry.winningProvider;
                return (
                  <div
                    key={pv.provider}
                    style={{
                      background: '#0b1222',
                      border: `1px solid ${isWinner ? PROVIDER_COLOR[pv.provider] : 'var(--border)'}`,
                      borderRadius: 8,
                      padding: '5px 7px',
                      fontSize: 11,
                    }}
                  >
                    <div style={{ fontWeight: 800, color: PROVIDER_COLOR[pv.provider] }}>
                      {PROVIDER_LABEL_KO[pv.provider]}
                    </div>
                    <div>{maneuverToKo(pv.maneuver)}</div>
                    <div className="muted tabular" style={{ fontSize: 10 }}>
                      {formatEtaDeltaKo(pv.etaDeltaFromWinnerSec, isWinner)}
                    </div>
                  </div>
                );
              })}
              {entry.offlineProviders.map((op) => (
                <div
                  key={op}
                  style={{
                    background: 'rgba(244,63,94,0.08)',
                    border: '1px solid rgba(244,63,94,0.3)',
                    borderRadius: 8,
                    padding: '5px 7px',
                    fontSize: 11,
                    color: '#fda4af',
                  }}
                >
                  <div style={{ fontWeight: 800 }}>{PROVIDER_LABEL_KO[op]}</div>
                  <div>응답 없음</div>
                </div>
              ))}
            </div>
          </div>
        ))
      )}
    </div>
  );
}
