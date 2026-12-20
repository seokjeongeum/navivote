import type { LatLng, PlaceCandidate } from '@navivote/consensus';
import {
  Check,
  LocateFixed,
  MapPin,
  RotateCcw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { reverseGeocode, searchPlaces } from '../services/apiClient';
import { formatDistanceKo } from '../services/format';
import { getCurrentPlatformPosition } from '../services/platform';
import { isFavoriteRegistered } from '../services/storage';
import type { ApiMode, FavoritePlace } from '../types/app';
import { MapCanvas } from './MapCanvas';

export interface FavoriteEditorDraft {
  mode: 'create' | 'edit';
  editIndex?: number;
  slot: 'home' | 'work' | 'custom';
  label: string;
  name: string;
  address: string;
  location: LatLng | null;
}

interface FavoriteEditorModalProps {
  draft: FavoriteEditorDraft | null;
  apiBaseUrl: string;
  apiMode: ApiMode;
  near: LatLng;
  onSave: (next: FavoritePlace, editIndex?: number) => void;
  onResetSlot?: (editIndex: number) => void;
  onDeleteCustom?: (editIndex: number) => void;
  onClose: () => void;
}

type PickerTab = 'search' | 'gps' | 'pin';

export function FavoriteEditorModal({
  draft,
  apiBaseUrl,
  apiMode,
  near,
  onSave,
  onResetSlot,
  onDeleteCustom,
  onClose,
}: FavoriteEditorModalProps) {
  const [label, setLabel] = useState('');
  const [selectedName, setSelectedName] = useState('');
  const [selectedAddress, setSelectedAddress] = useState('');
  const [selectedLoc, setSelectedLoc] = useState<LatLng | null>(null);

  const [tab, setTab] = useState<PickerTab>('search');
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState<PlaceCandidate[]>([]);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [locatingGps, setLocatingGps] = useState(false);

  useEffect(() => {
    if (!draft) return;
    setLabel(draft.label);
    setSelectedName(draft.name);
    setSelectedAddress(draft.address);
    setSelectedLoc(draft.location);
    setTab('search');
    setQuery('');
    setResults([]);
    setStatusMsg(null);
  }, [draft]);

  if (!draft) return null;

  const isFixedSlot = draft.slot === 'home' || draft.slot === 'work';
  const wasRegistered = isFavoriteRegistered({
    slot: draft.slot,
    label: draft.label,
    name: draft.name,
    address: draft.address,
    location: draft.location,
  });

  const modalTitle =
    draft.slot === 'home'
      ? wasRegistered
        ? '집 위치 변경'
        : '집 등록'
      : draft.slot === 'work'
        ? wasRegistered
          ? '회사 위치 변경'
          : '회사 등록'
        : draft.mode === 'create'
          ? '자주 가는 곳 추가'
          : '자주 가는 곳 편집';

  const handleSearch = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const trimmed = query.trim();
    if (!trimmed) return;
    setSearching(true);
    setStatusMsg(null);
    try {
      const res = await searchPlaces({
        apiBaseUrl,
        query: trimmed,
        mode: apiMode,
        near,
      });
      setResults(res.places);
      if (res.places.length === 0) {
        setStatusMsg(
          res.errors.length > 0
            ? res.errors[0].message
            : '일치하는 장소가 없습니다. 다른 검색어를 입력하거나 지도 핀을 지정해 보세요.',
        );
      }
    } catch (err) {
      setResults([]);
      setStatusMsg(err instanceof Error ? err.message : '검색 요청에 실패했습니다.');
    } finally {
      setSearching(false);
    }
  };

  const handlePickCurrentGps = async () => {
    setLocatingGps(true);
    setStatusMsg(null);
    try {
      const fix = await getCurrentPlatformPosition(8000);
      if (!fix) {
        setStatusMsg('현재 GPS 위치를 가져오지 못했습니다. 위치 권한을 확인하거나 지도 핀을 사용해 주세요.');
        return;
      }
      const pt: LatLng = { lat: fix.latitude, lng: fix.longitude };
      let resolvedName = `현재 위치 (${pt.lat.toFixed(4)}, ${pt.lng.toFixed(4)})`;
      let resolvedAddr = `${pt.lat.toFixed(5)}, ${pt.lng.toFixed(5)}`;
      const rev = await reverseGeocode({ apiBaseUrl, point: pt, mode: apiMode }).catch(() => null);
      if (rev?.label) {
        resolvedName = rev.label;
        resolvedAddr = rev.label;
      }
      setSelectedLoc(pt);
      setSelectedName(resolvedName);
      setSelectedAddress(resolvedAddr);
      if (!isFixedSlot && !label.trim()) {
        setLabel(resolvedName.slice(0, 10));
      }
      setStatusMsg('현재 GPS 위치가 선택되었습니다. 저장을 눌러 완료하세요.');
    } finally {
      setLocatingGps(false);
    }
  };

  const handleMapPin = async (pt: LatLng) => {
    setSelectedLoc(pt);
    const coordStr = `${pt.lat.toFixed(5)}, ${pt.lng.toFixed(5)}`;
    setSelectedName(`지도 핀 (${pt.lat.toFixed(4)}, ${pt.lng.toFixed(4)})`);
    setSelectedAddress(coordStr);
    setStatusMsg(null);
    const rev = await reverseGeocode({ apiBaseUrl, point: pt, mode: apiMode }).catch(() => null);
    if (rev?.label) {
      setSelectedName(rev.label);
      setSelectedAddress(`${rev.label} (${pt.lat.toFixed(4)}, ${pt.lng.toFixed(4)})`);
      if (!isFixedSlot && !label.trim()) {
        setLabel(rev.label.slice(0, 10));
      }
    }
  };

  const handleConfirmSave = () => {
    if (!selectedLoc) return;
    const finalName = selectedName.trim() || `선택한 위치 (${selectedLoc.lat.toFixed(4)}, ${selectedLoc.lng.toFixed(4)})`;
    const finalLabel = isFixedSlot
      ? draft.slot === 'home'
        ? '집'
        : '회사'
      : label.trim() || finalName.slice(0, 10);

    onSave(
      {
        id:
          draft.slot === 'home'
            ? 'slot:home'
            : draft.slot === 'work'
              ? 'slot:work'
              : `custom:${Date.now()}`,
        slot: draft.slot,
        label: finalLabel,
        name: finalName,
        address: selectedAddress.trim() || `${selectedLoc.lat.toFixed(5)}, ${selectedLoc.lng.toFixed(5)}`,
        location: selectedLoc,
      },
      draft.editIndex,
    );
  };

  return (
    <div
      className="sheet-backdrop"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={modalTitle}
    >
      <div
        className="sheet-card favorite-editor-modal"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sheet-header">
          <div>
            <div style={{ fontSize: 16, fontWeight: 800 }}>{modalTitle}</div>
            <div className="muted" style={{ fontSize: 11.5, marginTop: 2 }}>
              이 기기(localStorage)에만 안전하게 저장됩니다
            </div>
          </div>
          <button type="button" className="icon-close-btn" onClick={onClose} aria-label="닫기">
            <X size={18} />
          </button>
        </div>

        {/* Custom alias input */}
        {!isFixedSlot && (
          <div className="stack" style={{ gap: 4 }}>
            <label className="section-label" style={{ margin: 0 }} htmlFor="fav-alias-input">
              별칭
            </label>
            <input
              id="fav-alias-input"
              className="input-field"
              style={{ minHeight: 42 }}
              placeholder="예: 본가, 헬스장, 어린이집"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
            />
          </div>
        )}

        {/* Selected location preview */}
        <div className={`favorite-selected-box ${selectedLoc ? 'filled' : ''}`}>
          {selectedLoc ? (
            <>
              <div style={{ fontSize: 13, fontWeight: 800, display: 'flex', alignItems: 'center', gap: 5 }}>
                <Check size={14} color="#34d399" /> {selectedName}
              </div>
              <div className="muted" style={{ fontSize: 11.5, marginTop: 2 }}>
                {selectedAddress}
              </div>
            </>
          ) : (
            <div className="muted" style={{ fontSize: 12 }}>
              아래에서 <strong>장소 검색</strong>, <strong>현재 GPS 위치</strong>, 또는{' '}
              <strong>지도 핀</strong>으로 위치를 선택해 주세요.
            </div>
          )}
        </div>

        {/* 3-way location picker tabs */}
        <div className="segmented" style={{ gridTemplateColumns: 'repeat(3, 1fr)' }}>
          <button
            type="button"
            className={tab === 'search' ? 'active' : ''}
            style={{ fontSize: 12.5, minHeight: 36 }}
            onClick={() => setTab('search')}
          >
            <Search size={12} style={{ marginRight: 4, verticalAlign: '-1px' }} />
            장소 검색
          </button>
          <button
            type="button"
            className={tab === 'gps' ? 'active' : ''}
            style={{ fontSize: 12.5, minHeight: 36 }}
            onClick={() => setTab('gps')}
          >
            <LocateFixed size={12} style={{ marginRight: 4, verticalAlign: '-1px' }} />
            현재 위치
          </button>
          <button
            type="button"
            className={tab === 'pin' ? 'active' : ''}
            style={{ fontSize: 12.5, minHeight: 36 }}
            onClick={() => setTab('pin')}
          >
            <MapPin size={12} style={{ marginRight: 4, verticalAlign: '-1px' }} />
            지도 핀
          </button>
        </div>

        {/* Tab 1: POI Search */}
        {tab === 'search' && (
          <div className="stack" style={{ gap: 8 }}>
            <form onSubmit={handleSearch} className="row" style={{ gap: 6 }}>
              <input
                className="input-field"
                style={{ minHeight: 42, flex: 1 }}
                placeholder="장소명 또는 주소 검색 (예: 강남역, 동탄9동)"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              <button
                type="submit"
                className="btn btn-sm btn-primary"
                style={{ minHeight: 42, padding: '0 14px' }}
                disabled={searching}
              >
                {searching ? '검색…' : '검색'}
              </button>
            </form>

            {results.length > 0 && (
              <div className="fav-search-results">
                {results.slice(0, 8).map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    className="fav-search-item"
                    onClick={() => {
                      setSelectedLoc(p.location);
                      setSelectedName(p.name);
                      setSelectedAddress(p.roadAddress || p.address);
                      if (!isFixedSlot && !label.trim()) {
                        setLabel(p.name.slice(0, 10));
                      }
                      setStatusMsg(null);
                    }}
                  >
                    <div style={{ minWidth: 0, textAlign: 'left', flex: 1 }}>
                      <div style={{ fontSize: 13.5, fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {p.name}
                      </div>
                      <div className="muted" style={{ fontSize: 11, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {p.roadAddress || p.address}
                      </div>
                    </div>
                    {p.distanceM !== undefined && (
                      <span className="muted tabular" style={{ fontSize: 11, flexShrink: 0 }}>
                        {formatDistanceKo(p.distanceM)}
                      </span>
                    )}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Tab 2: Current GPS */}
        {tab === 'gps' && (
          <div className="card stack" style={{ alignItems: 'center', padding: 14, gap: 10 }}>
            <div className="muted" style={{ fontSize: 12, textAlign: 'center' }}>
              현재 기기의 GPS 좌표와 행정동을 조회해 바로 등록합니다.
            </div>
            <button
              type="button"
              className="btn btn-primary"
              style={{ width: '100%' }}
              disabled={locatingGps}
              onClick={() => void handlePickCurrentGps()}
            >
              <LocateFixed size={16} />
              {locatingGps ? '현재 위치 측위 중…' : '현재 GPS 위치 불러오기'}
            </button>
          </div>
        )}

        {/* Tab 3: Interactive Map Pin */}
        {tab === 'pin' && (
          <MapCanvas
            routes={[]}
            origin={near}
            destination={selectedLoc}
            pinDropEnabled
            onPinDrop={(pt) => void handleMapPin(pt)}
            height={190}
          />
        )}

        {statusMsg && (
          <div className="muted" style={{ fontSize: 11.5, padding: '0 2px' }}>
            {statusMsg}
          </div>
        )}

        {/* Footer Actions */}
        <div className="row" style={{ gap: 6, marginTop: 4 }}>
          {isFixedSlot && wasRegistered && draft.editIndex !== undefined && onResetSlot && (
            <button
              type="button"
              className="btn btn-sm btn-danger"
              style={{ minHeight: 44 }}
              onClick={() => onResetSlot(draft.editIndex!)}
            >
              <RotateCcw size={14} /> 초기화
            </button>
          )}
          {!isFixedSlot && draft.mode === 'edit' && draft.editIndex !== undefined && onDeleteCustom && (
            <button
              type="button"
              className="btn btn-sm btn-danger"
              style={{ minHeight: 44 }}
              onClick={() => onDeleteCustom(draft.editIndex!)}
            >
              <Trash2 size={14} /> 삭제
            </button>
          )}
          <button
            type="button"
            className="btn btn-sm"
            style={{ minHeight: 44, flex: 0.7 }}
            onClick={onClose}
          >
            취소
          </button>
          <button
            type="button"
            className="btn btn-primary"
            style={{ minHeight: 44, flex: 1.3 }}
            disabled={!selectedLoc}
            onClick={handleConfirmSave}
          >
            저장
          </button>
        </div>
      </div>
    </div>
  );
}
