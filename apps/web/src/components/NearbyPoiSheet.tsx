import type { LatLng, NearbyPoiCategory, PlaceCandidate } from '@navivote/consensus';
import { Coffee, Fuel, MapPinPlus, ParkingSquare, X, Zap } from 'lucide-react';
import { useEffect, useState } from 'react';
import { searchNearbyCategory } from '../services/apiClient';
import { formatDistanceKo, NEARBY_CATEGORY_LABEL_KO } from '../services/format';
import type { ApiMode } from '../types/app';

interface NearbyPoiSheetProps {
  open: boolean;
  near: LatLng;
  apiBaseUrl: string;
  mode: ApiMode;
  actionLabel: string;
  initialCategory?: NearbyPoiCategory;
  onSelectPlace: (place: PlaceCandidate) => void;
  onClose: () => void;
}

const CATEGORIES: Array<{ id: NearbyPoiCategory; icon: typeof Fuel }> = [
  { id: 'gas', icon: Fuel },
  { id: 'ev', icon: Zap },
  { id: 'parking', icon: ParkingSquare },
  { id: 'rest', icon: Coffee },
];

export function NearbyPoiSheet({
  open,
  near,
  apiBaseUrl,
  mode,
  actionLabel,
  initialCategory = 'gas',
  onSelectPlace,
  onClose,
}: NearbyPoiSheetProps) {
  const [category, setCategory] = useState<NearbyPoiCategory>(initialCategory);
  const [places, setPlaces] = useState<PlaceCandidate[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) setCategory(initialCategory);
  }, [open, initialCategory]);

  useEffect(() => {
    if (!open) return;
    let active = true;
    setLoading(true);
    setError(null);
    searchNearbyCategory({
      apiBaseUrl,
      category,
      near,
      radiusM: category === 'rest' ? 20000 : 5000,
      mode,
    })
      .then((res) => {
        if (!active) return;
        setPlaces(res.places);
        if (res.places.length === 0 && res.errors.length > 0) {
          setError(res.errors[0].message);
        }
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : '주변 시설을 불러오지 못했습니다.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [open, category, near.lat, near.lng, apiBaseUrl, mode]);

  if (!open) return null;

  return (
    <div className="sheet-backdrop" onClick={onClose} role="dialog" aria-modal="true" aria-label="주변 편의시설 검색">
      <div className="sheet-card" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-header">
          <div>
            <div style={{ fontSize: 15, fontWeight: 800 }}>주변 시설 빠른 검색</div>
            <div className="muted" style={{ fontSize: 11.5 }}>
              현재 위치 반경 기준 · 탭하여 {actionLabel}
            </div>
          </div>
          <button type="button" className="icon-close-btn" onClick={onClose} aria-label="닫기">
            <X size={18} />
          </button>
        </div>

        <div className="nearby-tabs">
          {CATEGORIES.map(({ id, icon: Icon }) => (
            <button
              key={id}
              type="button"
              className={`nearby-tab-btn ${category === id ? 'active' : ''}`}
              onClick={() => setCategory(id)}
            >
              <Icon size={14} />
              <span>{NEARBY_CATEGORY_LABEL_KO[id]}</span>
            </button>
          ))}
        </div>

        <div className="turn-list-scroll">
          {loading && <div className="muted" style={{ padding: 18, textAlign: 'center' }}>주변 {NEARBY_CATEGORY_LABEL_KO[category]} 검색 중…</div>}
          {!loading && error && (
            <div className="status-banner warning" style={{ margin: '8px 0' }}>{error}</div>
          )}
          {!loading && !error && places.length === 0 && (
            <div className="muted" style={{ padding: 18, textAlign: 'center' }}>
              반경 내에 검색된 {NEARBY_CATEGORY_LABEL_KO[category]}이(가) 없습니다.
            </div>
          )}
          {!loading &&
            places.map((p) => (
              <div key={p.id} className="nearby-poi-row">
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 13.5, fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {p.name}
                  </div>
                  <div className="muted" style={{ fontSize: 11.5, marginTop: 2 }}>
                    {p.roadAddress || p.address}
                    {p.distanceM !== undefined ? ` · ${formatDistanceKo(p.distanceM)}` : ''}
                  </div>
                </div>
                <button
                  type="button"
                  className="btn-primary"
                  style={{ padding: '7px 11px', fontSize: 12, whiteSpace: 'nowrap' }}
                  onClick={() => {
                    onSelectPlace(p);
                    onClose();
                  }}
                >
                  <MapPinPlus size={13} /> {actionLabel}
                </button>
              </div>
            ))}
        </div>
      </div>
    </div>
  );
}
