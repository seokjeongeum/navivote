import { ALL_PROVIDERS, maneuverToKo, PROVIDER_LABEL_KO } from '@navivote/consensus';
import { BarChart3, CheckCircle2, Download, History, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  formatConsensusStatusKo,
  formatDistanceKo,
  formatDurationKo,
  formatEtaDeltaKo,
  formatTimeKo,
  PROVIDER_COLOR,
  TIE_REASON_KO,
} from '../services/format';
import {
  downloadDriveHistoryCsv,
  downloadDriveHistoryJson,
  downloadVoteLogCsv,
  downloadVoteLogJson,
} from '../services/storage';
import { summarizeCommuteCorridors } from '../services/tripCost';
import type { DriveHistoryEntry, VoteLogEntry } from '../types/app';

interface VoteLogScreenProps {
  entries: VoteLogEntry[];
  driveHistory: DriveHistoryEntry[];
  onClear: () => void;
  onClearDriveHistory: () => void;
}

type LogViewMode = 'report' | 'votes';
type HistoryFilter = 'all' | 'live' | 'mock';

function formatDateShortKo(ts: number): string {
  const d = new Date(ts);
  const m = d.getMonth() + 1;
  const day = d.getDate();
  const h = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  return `${m}/${day} ${h}:${min}`;
}

export function VoteLogScreen({
  entries,
  driveHistory,
  onClear,
  onClearDriveHistory,
}: VoteLogScreenProps) {
  const [viewMode, setViewMode] = useState<LogViewMode>('report');
  const [filter, setFilter] = useState<HistoryFilter>('all');

  const filteredDrives = useMemo(() => {
    if (filter === 'all') return driveHistory;
    return driveHistory.filter((d) => d.mode === filter);
  }, [driveHistory, filter]);

  const commuteCorridors = useMemo(
    () => summarizeCommuteCorridors(filteredDrives),
    [filteredDrives],
  );

  const stats = useMemo(() => {
    let totalDistanceM = 0;
    let totalElapsedSec = 0;
    let totalVotes = 0;
    let unanimous = 0;
    let majority = 0;
    let tie = 0;
    const wins = { tmap: 0, naver: 0, kakao: 0 };
    const agrees = { tmap: 0, naver: 0, kakao: 0 };

    for (const d of filteredDrives) {
      totalDistanceM += d.distanceM;
      totalElapsedSec += d.elapsedSec;
      totalVotes += d.voteCounts.total;
      unanimous += d.voteCounts.unanimous;
      majority += d.voteCounts.majority;
      tie += d.voteCounts.tie;
      for (const p of ALL_PROVIDERS) {
        wins[p] += d.providerWinCounts?.[p] ?? 0;
        agrees[p] += d.providerAgreeCounts?.[p] ?? 0;
      }
    }

    // Fallback to raw vote log statistics when driveHistory is empty so users still see consensus stats
    if (filteredDrives.length === 0 && filter === 'all' && entries.length > 0) {
      totalVotes = entries.length;
      for (const e of entries) {
        if (e.status === 'UNANIMOUS') unanimous += 1;
        else if (e.status === 'MAJORITY') majority += 1;
        else if (e.status === 'TIE_3WAY' || e.status === 'TIE_2WAY') tie += 1;
        if (e.winningProvider) wins[e.winningProvider] += 1;
      }
    }

    const denom = Math.max(1, totalVotes);
    return {
      driveCount: filteredDrives.length,
      totalDistanceM,
      totalElapsedSec,
      totalVotes,
      unanimousPct: Math.round((unanimous / denom) * 100),
      majorityPct: Math.round((majority / denom) * 100),
      tiePct: Math.round((tie / denom) * 100),
      wins,
      agrees,
    };
  }, [entries, filter, filteredDrives]);

  return (
    <div className="screen-scroll">
      <div className="row-between">
        <div>
          <h2 style={{ margin: 0, fontSize: 20, fontWeight: 800 }}>주행 리포트 · 투표 기록</h2>
          <div className="muted" style={{ fontSize: 12 }}>
            주행 {driveHistory.length}건 · 투표 {entries.length}건 (로컬 보관)
          </div>
        </div>
        <div className="row" style={{ gap: 5 }}>
          <button
            type="button"
            className="btn btn-sm"
            style={{ padding: '0 8px' }}
            disabled={viewMode === 'report' ? filteredDrives.length === 0 : entries.length === 0}
            onClick={() =>
              viewMode === 'report'
                ? downloadDriveHistoryCsv(filteredDrives)
                : downloadVoteLogCsv(entries)
            }
          >
            <Download size={13} /> CSV
          </button>
          <button
            type="button"
            className="btn btn-sm"
            style={{ padding: '0 8px' }}
            disabled={viewMode === 'report' ? filteredDrives.length === 0 : entries.length === 0}
            onClick={() =>
              viewMode === 'report'
                ? downloadDriveHistoryJson(filteredDrives)
                : downloadVoteLogJson(entries)
            }
          >
            <Download size={13} /> JSON
          </button>
          <button
            type="button"
            className="btn btn-sm btn-danger"
            style={{ padding: '0 8px' }}
            disabled={viewMode === 'report' ? driveHistory.length === 0 : entries.length === 0}
            onClick={viewMode === 'report' ? onClearDriveHistory : onClear}
          >
            <Trash2 size={13} /> 삭제
          </button>
        </div>
      </div>

      <div className="segmented" style={{ gridTemplateColumns: 'repeat(2, 1fr)' }}>
        <button
          type="button"
          className={viewMode === 'report' ? 'active' : ''}
          onClick={() => setViewMode('report')}
        >
          <BarChart3 size={14} style={{ verticalAlign: 'middle', marginRight: 4 }} />
          주행 리포트 · 통계
        </button>
        <button
          type="button"
          className={viewMode === 'votes' ? 'active' : ''}
          onClick={() => setViewMode('votes')}
        >
          <History size={14} style={{ verticalAlign: 'middle', marginRight: 4 }} />
          회전 투표 로그 ({entries.length})
        </button>
      </div>

      {viewMode === 'report' ? (
        <div className="stack" style={{ gap: 10 }}>
          <div className="row" style={{ gap: 6 }}>
            {([
              ['all', `전체 (${driveHistory.length})`],
              ['live', `실주행 (${driveHistory.filter((d) => d.mode === 'live').length})`],
              ['mock', `데모 (${driveHistory.filter((d) => d.mode === 'mock').length})`],
            ] as Array<[HistoryFilter, string]>).map(([f, label]) => (
              <button
                key={f}
                type="button"
                className={`btn btn-sm ${filter === f ? 'btn-primary' : ''}`}
                style={{ flex: 1, minHeight: 30, fontSize: 11.5 }}
                onClick={() => setFilter(f)}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="card stack" style={{ gap: 10 }}>
            <div className="energy-metric-grid">
              <div className="energy-metric-cell">
                <span className="muted">누적 주행</span>
                <strong className="tabular">{stats.driveCount}회</strong>
              </div>
              <div className="energy-metric-cell">
                <span className="muted">누적 거리 · 시간</span>
                <strong className="tabular">
                  {formatDistanceKo(stats.totalDistanceM)} · {formatDurationKo(stats.totalElapsedSec)}
                </strong>
              </div>
            </div>

            <div className="stack" style={{ gap: 5 }}>
              <div className="row-between" style={{ fontSize: 12 }}>
                <strong>3사 합의율 통계 (투표 {stats.totalVotes}건)</strong>
                <span className="muted tabular">
                  만장일치 {stats.unanimousPct}% · 다수결 {stats.majorityPct}%
                </span>
              </div>
              <div className="traffic-mini-stack" style={{ height: 9 }}>
                {stats.totalVotes > 0 ? (
                  <>
                    <span style={{ width: `${stats.unanimousPct}%`, background: '#10b981' }} />
                    <span style={{ width: `${stats.majorityPct}%`, background: '#3b82f6' }} />
                    <span style={{ width: `${stats.tiePct}%`, background: '#f59e0b' }} />
                  </>
                ) : (
                  <span style={{ width: '100%', background: '#334155' }} />
                )}
              </div>
              <div className="row-between muted tabular" style={{ fontSize: 11 }}>
                <span style={{ color: '#6ee7b7' }}>만장일치 {stats.unanimousPct}%</span>
                <span style={{ color: '#93c5fd' }}>다수결 {stats.majorityPct}%</span>
                <span style={{ color: '#fcd34d' }}>동률 {stats.tiePct}%</span>
              </div>
            </div>

            <div className="stack" style={{ gap: 6, paddingTop: 6, borderTop: '1px solid var(--border)' }}>
              <span className="muted" style={{ fontSize: 11.5, fontWeight: 700 }}>
                공급자별 최다 채택(승리) 비율
              </span>
              {ALL_PROVIDERS.map((p) => {
                const pct =
                  stats.totalVotes > 0 ? Math.round((stats.wins[p] / stats.totalVotes) * 100) : 0;
                return (
                  <div key={p} className="stack" style={{ gap: 3 }}>
                    <div className="row-between tabular" style={{ fontSize: 11.5 }}>
                      <strong style={{ color: PROVIDER_COLOR[p] }}>{PROVIDER_LABEL_KO[p]}</strong>
                      <span className="muted">
                        {stats.wins[p]}회 채택 ({pct}%)
                      </span>
                    </div>
                    <div className="traffic-mini-stack" style={{ height: 6 }}>
                      <span style={{ width: `${pct}%`, background: PROVIDER_COLOR[p] }} />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {commuteCorridors.length > 0 && (
            <div className="card stack" style={{ gap: 8 }}>
              <div className="row-between">
                <strong style={{ fontSize: 13 }}>구간 · 시간대별 평균 소요시간</strong>
                <span className="muted" style={{ fontSize: 11 }}>상위 {commuteCorridors.length}개 구간</span>
              </div>
              {commuteCorridors.map((c) => (
                <div
                  key={c.corridorKey}
                  className="stack"
                  style={{
                    background: '#0b1222',
                    border: '1px solid var(--border)',
                    borderRadius: 10,
                    padding: '8px 10px',
                    gap: 5,
                    fontSize: 11.5,
                  }}
                >
                  <div className="row-between">
                    <strong style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {c.originName} → {c.destinationName}
                    </strong>
                    <span className="muted tabular" style={{ flexShrink: 0 }}>
                      {c.count}회 · 평균 {formatDurationKo(c.avgElapsedSec)}
                    </span>
                  </div>
                  <div className="row" style={{ gap: 5, flexWrap: 'wrap' }}>
                    {c.buckets.map((b) => (
                      <span key={b.bucket} className="pill tabular" style={{ fontSize: 10.5 }}>
                        {b.labelKo}: {formatDurationKo(b.avgElapsedSec)} ({b.count})
                      </span>
                    ))}
                    <span className="pill pill-unanimous tabular" style={{ fontSize: 10.5 }}>
                      최단 {formatDurationKo(c.bestElapsedSec)}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}

          {filteredDrives.length === 0 ? (
            <div className="card muted" style={{ fontSize: 13, textAlign: 'center', padding: 24 }}>
              기록된 주행 히스토리가 없습니다. 목적지에 도착하거나 200m / 30초 이상 주행 후 안내를 종료하면 자동 저장됩니다.
            </div>
          ) : (
            filteredDrives.map((drive) => (
              <div key={drive.id} className="card stack" style={{ gap: 6 }}>
                <div className="row-between">
                  <div className="row" style={{ gap: 5, flexWrap: 'wrap' }}>
                    <span
                      className={`pill ${drive.mode === 'live' ? 'pill-unanimous' : 'pill-majority'}`}
                      style={{ fontSize: 10 }}
                    >
                      {drive.mode === 'live' ? '실주행 Live' : '데모 Mock'}
                    </span>
                    <span className="pill" style={{ fontSize: 10 }}>
                      {drive.driveMode === 'gps' ? 'GPS' : '시뮬레이터'}
                    </span>
                    {drive.arrived && (
                      <span className="pill pill-unanimous" style={{ fontSize: 10 }}>
                        <CheckCircle2 size={10} /> 도착
                      </span>
                    )}
                  </div>
                  <span className="muted tabular" style={{ fontSize: 11 }}>
                    {formatDateShortKo(drive.endedAt)}
                  </span>
                </div>
                <div style={{ fontSize: 14, fontWeight: 800 }}>
                  {drive.originName} → {drive.destinationName}
                </div>
                <div className="row-between muted tabular" style={{ fontSize: 12 }}>
                  <span>
                    {formatDistanceKo(drive.distanceM)} · {formatDurationKo(drive.elapsedSec)}
                  </span>
                  <span>
                    만장일치 {drive.voteCounts.unanimous} · 다수결 {drive.voteCounts.majority} · 동률 {drive.voteCounts.tie}
                  </span>
                </div>
              </div>
            ))
          )}
        </div>
      ) : entries.length === 0 ? (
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
