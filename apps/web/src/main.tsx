import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './index.css';
import { escapeStaleSwToIosHub, isIosHubPathname } from './services/swReset';

const rootEl = document.getElementById('root')!;

if (isIosHubPathname(window.location.pathname)) {
  const showManualFallback = () => {
    rootEl.innerHTML =
      '<main style="min-height:100vh;display:flex;align-items:center;justify-content:center;padding:24px;background:#090e1a;color:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,sans-serif;text-align:center;">' +
      '<div style="max-width:360px;">' +
      '<h1 style="margin:0 0 8px;font-size:18px;font-weight:800;">iOS 설치 허브로 이동 중…</h1>' +
      '<p style="margin:0 0 16px;font-size:13px;color:#94a3b8;line-height:1.5;">구형 웹 캐시를 정리했습니다. 자동 이동되지 않으면 아래 버튼을 눌러 주세요.</p>' +
      '<a href="/ios/index.html" style="display:inline-flex;align-items:center;justify-content:center;padding:10px 18px;border-radius:10px;background:#2563eb;color:#ffffff;font-weight:700;font-size:13px;text-decoration:none;">iOS 설치 허브 직접 열기</a>' +
      '</div></main>';
  };
  showManualFallback();
  void escapeStaleSwToIosHub().then((redirected) => {
    if (!redirected) showManualFallback();
  });
} else {
  if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
    let reloading = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (reloading) return;
      reloading = true;
      window.location.reload();
    });
  }

  createRoot(rootEl).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}
