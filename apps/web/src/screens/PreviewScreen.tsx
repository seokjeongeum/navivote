import { PROVIDER_LABEL_KO } from '@navivote/consensus';
import { ArrowLeft, Navigation, PlayCircle } from 'lucide-react';
import { DeepLinkBar } from '../components/DeepLinkBar';
import { MapCanvas } from '../components/MapCanvas';
import { VoterBadges } from '../components/VoterBadges';
import {
  formatConsensusStatusKo,
  formatDistanceKo,
  formatDurationKo,
  formatEtaDeltaKo,
  formatTollKo,
  PROVIDER_COLOR,
} from '../services/format';
import type { DriveMode, TripPlan } from '../types/app';

interface PreviewScreenProps {
  trip: TripPlan;
  onBack: () => void;
  onStartDrive: (driveMode: DriveMode) => void;
}

export function PreviewScreen({ trip, onBack, onStartDrive }: PreviewScreenProps) {
  const { routes, errors, vote } = trip.consensus;
  const winnerEta = vote.remainingDurationSec;
  const runtimeErrors = errors.filter((e) => e.code !== 'MISSING_KEY' || routes.length === 0);
  const missingKeyErrors =
    routes.length > 0 ? errors.filter((e) => e.code === 'MISSING_KEY') : [];

  return (
    <div className="screen-scroll">
      <div className="row-between">
        <button type="button" className="btn btn-sm" onClick={onBack}>
          <ArrowLeft size={16} /> 뒤로
        </button>
        <div className="row" style={{ gap: 6 }}>
          {vote.providerVotes.length === 2 && vote.offlineProviders.length === 1 && (
            <span className="pill">2사 모드</span>
          )}
          <span
            className={`pill ${
              vote.status === 'UNANIMOUS'
                ? 'pill-unanimous'
                : vote.status === 'MAJORITY'
                  ? 'pill-majority'
                  : vote.status === 'NO_ROUTE'
                    ? 'pill-error'
                    : 'pill-tie'
            }`}
          >
            {formatConsensusStatusKo(
              vote.status,
              vote.agreeingProviders.length,
              vote.providerVotes.length,
            )}
          </span>
        </div>
      </div>

      <div>
        <div className="muted" style={{ fontSize: 12 }}>
          {trip.originName} →
        </div>
        <h2 style={{ margin: '2px 0 0', fontSize: 20, fontWeight: 800 }}>
          {trip.destinationName}
        </h2>
      </div>

      <MapCanvas
        routes={routes}
        winningProvider={vote.winningProvider}
        decisionPoint={vote.decisionPoint}
        origin={trip.origin}
        destination={trip.destination}
        height={240}
      />

      {runtimeErrors.length > 0 && (
        <div className="alert-box">
          {runtimeErrors.map((err, i) => (
            <div key={`${err.provider}-${i}`}>
              <strong>{PROVIDER_LABEL_KO[err.provider]}</strong> ({err.code}): {err.message}
            </div>
          ))}
        </div>
      )}

      {missingKeyErrors.length > 0 && (
        <div className="alert-box alert-info" style={{ fontSize: 12 }}>
          {routes.length}사 모드로 동작 중 ·{' '}
          {missingKeyErrors.map((e) => PROVIDER_LABEL_KO[e.provider]).join('·')} 키 미연결
          (설정/실기기 진단에서 상세 확인)
        </div>
      )}

      {trip.consensus.quota && trip.consensus.quota.warnings.length > 0 && (
        <div
          className="alert-box"
          style={{
            borderColor: 'rgba(245,158,11,0.55)',
            background: 'rgba(245,158,11,0.14)',
            color: '#fde68a',
            fontSize: 12,
          }}
        >
          {trip.consensus.quota.warnings.map((w, i) => (
            <div key={i}>{w}</div>
          ))}
        </div>
      )}

      <div className="stack">
        <p className="section-label">첫 분기점 투표 요약</p>
        <div className="card" style={{ padding: 12, fontSize: 13 }}>
          <strong>{vote.summaryKo}</strong>
          <div className="muted" style={{ marginTop: 4 }}>
            {vote.instruction}
          </div>
        </div>
        <VoterBadges vote={vote} errors={errors} />
      </div>

      <div className="stack">
        <p className="section-label">공급자별 전체 경로 비교</p>
        {routes.map((route) => {
          const isWinner = route.provider === vote.winningProvider;
          const delta = route.summary.totalDurationSec - winnerEta;
          return (
            <div
              key={route.provider}
              className="card"
              style={{
                borderColor: isWinner ? PROVIDER_COLOR[route.provider] : 'var(--border)',
              }}
            >
              <div className="row-between">
                <div className="row">
                  <span
                    style={{
                      width: 10,
                      height: 10,
                      borderRadius: 999,
                      background: PROVIDER_COLOR[route.provider],
                      display: 'inline-block',
                    }}
                  />
                  <strong style={{ fontSize: 15 }}>
                    {PROVIDER_LABEL_KO[route.provider]}
                  </strong>
                  {isWinner && <span className="pill pill-majority">선택됨</span>}
                </div>
                <span className="tabular" style={{ fontWeight: 800, fontSize: 16 }}>
                  {formatDurationKo(route.summary.totalDurationSec)}
                </span>
              </div>
              <div className="row-between muted tabular" style={{ fontSize: 12, marginTop: 6 }}>
                <span>
                  {formatDistanceKo(route.summary.totalDistanceM)} · 통행료{' '}
                  {formatTollKo(route.summary.tollFareKrw)}
                </span>
                <span
                  style={{
                    color: !isWinner && delta <= -30 ? '#fcd34d' : 'var(--text-secondary)',
                    fontWeight: !isWinner && delta <= -30 ? 700 : 500,
                  }}
                >
                  {formatEtaDeltaKo(delta, isWinner)}
                </span>
              </div>
            </div>
          );
        })}
      </div>

      <div className="stack">
        <p className="section-label">외부 내비 앱으로 열기</p>
        <DeepLinkBar
          origin={trip.origin}
          originName={trip.originName}
          destination={trip.destination}
          destinationName={trip.destinationName}
        />
      </div>

      <div className="stack" style={{ gap: 8, marginTop: 4 }}>
        <button
          type="button"
          className="btn btn-primary"
          disabled={routes.length === 0}
          onClick={() => onStartDrive('sim')}
        >
          <PlayCircle size={18} /> 모의 주행 시뮬레이터 시작
        </button>
        <button
          type="button"
          className="btn btn-success"
          disabled={routes.length === 0}
          onClick={() => onStartDrive('gps')}
        >
          <Navigation size={18} /> 실제 주행 시작 (GPS)
        </button>
      </div>
    </div>
  );
}
