import type { HighwayFacilityKind, HighwayModeState } from '@navivote/consensus';
import { ChevronDown, ChevronUp, Signpost } from 'lucide-react';
import { useState } from 'react';
import { formatDistanceKo } from '../services/format';

interface HighwayModeCardProps {
  highwayState: HighwayModeState;
  theme?: 'day' | 'night';
}

const KIND_META: Record<
  HighwayFacilityKind,
  { badge: string; bg: string; color: string }
> = {
  IC: { badge: 'IC', bg: '#0284c7', color: '#ffffff' },
  JC: { badge: 'JC', bg: '#7c3aed', color: '#ffffff' },
  TOLLGATE: { badge: 'TG', bg: '#d97706', color: '#ffffff' },
  REST_AREA: { badge: '휴게', bg: '#059669', color: '#ffffff' },
};

/**
 * Slim TMAP/Naver-style vertical highway facility strip (IC · JC · Tollgate · Rest Area).
 * Auto-shown only on highway/expressway segments and auto-hidden on regular city streets.
 * Uses solid opaque styling (zero backdrop-filter) to protect iPhone GPU/battery budget.
 */
export function HighwayModeCard({
  highwayState,
  theme = 'night',
}: HighwayModeCardProps) {
  const [collapsed, setCollapsed] = useState(false);

  if (!highwayState.isHighwayMode || highwayState.facilities.length === 0) {
    return null;
  }

  const headerTitle = highwayState.currentHighwayName || '고속도로';

  return (
    <div
      className={`hud-highway-card ${theme === 'day' ? 'day' : ''} ${collapsed ? 'collapsed' : ''}`}
      aria-label="고속도로 주요 시설 안내"
    >
      <button
        type="button"
        className="hud-highway-header"
        onClick={() => setCollapsed((v) => !v)}
        aria-expanded={!collapsed}
        aria-label={collapsed ? '고속도로 시설 펼치기' : '고속도로 시설 접기'}
      >
        <span className="hud-highway-title">
          <Signpost size={11} color="#34d399" />
          <span className="hud-highway-title-text">{headerTitle}</span>
        </span>
        <span className="hud-highway-toggle">
          {collapsed ? <ChevronDown size={12} /> : <ChevronUp size={12} />}
        </span>
      </button>

      {!collapsed && (
        <div className="hud-highway-list">
          {highwayState.facilities.map((item) => {
            const meta = KIND_META[item.kind];
            return (
              <div key={item.id} className="hud-highway-item">
                <div className="hud-highway-item-top">
                  <span
                    className="hud-highway-kind"
                    style={{ background: meta.bg, color: meta.color }}
                  >
                    {meta.badge}
                  </span>
                  <span className="hud-highway-name">{item.name}</span>
                </div>
                <div className="hud-highway-meta tabular">
                  <span>{formatDistanceKo(item.distanceAheadM)}</span>
                  <span>{item.etaMin}분</span>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
