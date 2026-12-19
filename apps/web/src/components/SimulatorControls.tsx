import { ALL_PROVIDERS, PROVIDER_LABEL_KO, type ProviderId } from '@navivote/consensus';
import { GitFork, NavigationOff, Pause, Play, Radio, WifiOff } from 'lucide-react';

interface SimulatorControlsProps {
  playing: boolean;
  speed: 1 | 2 | 5;
  forceTie: boolean;
  forceOutage: ProviderId[];
  simTunnel: boolean;
  onTogglePlay: () => void;
  onChangeSpeed: (speed: 1 | 2 | 5) => void;
  onInjectOffRoute: () => void;
  onToggleForceTie: () => void;
  onToggleOutage: (provider: ProviderId) => void;
  onToggleTunnel: () => void;
}

export function SimulatorControls({
  playing,
  speed,
  forceTie,
  forceOutage,
  simTunnel,
  onTogglePlay,
  onChangeSpeed,
  onInjectOffRoute,
  onToggleForceTie,
  onToggleOutage,
  onToggleTunnel,
}: SimulatorControlsProps) {
  return (
    <div className="card" style={{ padding: 9, display: 'flex', flexDirection: 'column', gap: 6 }}>
      <div className="row-between" style={{ gap: 6 }}>
        <button
          type="button"
          className={`btn btn-sm ${playing ? 'btn-warning' : 'btn-success'}`}
          onClick={onTogglePlay}
          style={{ minWidth: 78 }}
        >
          {playing ? <Pause size={13} /> : <Play size={13} />}
          {playing ? '일시정지' : '재생'}
        </button>

        <div className="row" style={{ gap: 4 }}>
          {([1, 2, 5] as const).map((s) => (
            <button
              key={s}
              type="button"
              className={`btn btn-sm ${speed === s ? 'btn-primary' : ''}`}
              onClick={() => onChangeSpeed(s)}
              style={{ minWidth: 40, padding: '0 6px' }}
            >
              {s}x
            </button>
          ))}
        </div>

        <button
          type="button"
          className="btn btn-sm btn-danger"
          onClick={onInjectOffRoute}
          aria-label="경로 이탈 주입"
        >
          <NavigationOff size={13} />
          경로 이탈
        </button>
      </div>

      <div className="row" style={{ gap: 5, flexWrap: 'wrap' }}>
        <button
          type="button"
          className={`btn btn-sm ${forceTie ? 'btn-warning' : ''}`}
          onClick={onToggleForceTie}
          style={{ fontSize: 11, padding: '0 8px' }}
        >
          <GitFork size={12} />
          1-1-1 동률 {forceTie ? 'ON' : 'OFF'}
        </button>
        <button
          type="button"
          className={`btn btn-sm ${simTunnel ? 'btn-warning' : ''}`}
          onClick={onToggleTunnel}
          style={{ fontSize: 11, padding: '0 8px' }}
        >
          <Radio size={12} />
          터널 주행 {simTunnel ? 'ON' : 'OFF'}
        </button>
        {ALL_PROVIDERS.map((p) => {
          const off = forceOutage.includes(p);
          return (
            <button
              key={p}
              type="button"
              className={`btn btn-sm ${off ? 'btn-danger' : ''}`}
              onClick={() => onToggleOutage(p)}
              style={{ fontSize: 11, padding: '0 7px' }}
            >
              <WifiOff size={11} />
              {PROVIDER_LABEL_KO[p]} {off ? '장애' : '정상'}
            </button>
          );
        })}
      </div>
    </div>
  );
}
