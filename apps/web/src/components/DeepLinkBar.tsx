import type { LatLng } from '@navivote/consensus';
import { ExternalLink, Globe, X } from 'lucide-react';
import { useState } from 'react';
import { buildProviderDeepLinks } from '../services/deepLinks';
import { PROVIDER_COLOR } from '../services/format';
import { isNativeRuntime, openExternalNavLink } from '../services/platform';

interface DeepLinkBarProps {
  origin: LatLng;
  originName: string;
  destination: LatLng;
  destinationName: string;
}

export function DeepLinkBar({
  origin,
  originName,
  destination,
  destinationName,
}: DeepLinkBarProps) {
  const [sheetOpen, setSheetOpen] = useState(false);
  const links = buildProviderDeepLinks(origin, originName, destination, destinationName);
  const native = isNativeRuntime();

  return (
    <>
      <div className="row" style={{ gap: 6 }}>
        {links.map((item) => (
          <a
            key={item.provider}
            href={item.appUrl}
            onClick={
              native
                ? (e) => {
                    e.preventDefault();
                    void openExternalNavLink(item);
                  }
                : undefined
            }
            className="btn btn-sm"
            style={{
              flex: 1,
              textDecoration: 'none',
              fontSize: 12,
              borderColor: PROVIDER_COLOR[item.provider],
              padding: '0 6px',
            }}
          >
            <ExternalLink size={12} />
            {item.provider === 'tmap'
              ? '티맵'
              : item.provider === 'naver'
                ? '네이버'
                : '카카오'}
          </a>
        ))}
        <button
          type="button"
          className="btn btn-sm"
          onClick={() => setSheetOpen(true)}
          aria-label="웹 폴백 열기"
          style={{ padding: '0 10px' }}
        >
          <Globe size={14} />
        </button>
      </div>

      {sheetOpen && (
        <div className="sheet-backdrop" onClick={() => setSheetOpen(false)}>
          <div className="sheet-panel" onClick={(e) => e.stopPropagation()}>
            <div className="row-between">
              <strong style={{ fontSize: 16 }}>외부 앱 / 웹 폴백 열기</strong>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => setSheetOpen(false)}
                aria-label="닫기"
              >
                <X size={16} />
              </button>
            </div>
            <div className="muted" style={{ fontSize: 12 }}>
              모바일 브라우저에서는 앱 설치 여부를 사전 확인할 수 없어 앱 스킴과 웹 폴백 링크를 함께 제공합니다.
            </div>
            {links.map((item) => (
              <div key={item.provider} className="card" style={{ padding: 12 }}>
                <div className="row-between" style={{ marginBottom: 6 }}>
                  <strong style={{ color: PROVIDER_COLOR[item.provider] }}>{item.label}</strong>
                  <span className="muted" style={{ fontSize: 11 }}>{item.note}</span>
                </div>
                <div className="row" style={{ flexWrap: 'wrap' }}>
                  <a
                    href={item.appUrl}
                    className="btn btn-sm btn-primary"
                    style={{ flex: 1, minWidth: 100, textDecoration: 'none' }}
                  >
                    <ExternalLink size={13} /> 앱 스킴
                  </a>
                  {item.universalUrl && (
                    <a
                      href={item.universalUrl}
                      className="btn btn-sm btn-warning"
                      style={{ flex: 1, minWidth: 118, textDecoration: 'none' }}
                    >
                      <ExternalLink size={13} /> 유니버설 링크
                    </a>
                  )}
                  <a
                    href={item.webUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="btn btn-sm"
                    style={{ flex: 1, minWidth: 92, textDecoration: 'none' }}
                  >
                    <Globe size={13} /> 웹 폴백
                  </a>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </>
  );
}
