# NaviVote — TMAP · 네이버 지도 · 카카오내비 실시간 턴바이턴 다수결 내비게이션

TMAP, Naver Maps, KakaoNavi 경로를 실시간으로 비교해 **매 다음 회전(교차로/분기점)**과 **3사 차로 안내**마다 다수결 투표를 수행하는 한국어 운전용 **크로스 플랫폼(Web PWA · Capacitor iOS · Capacitor Android)** 모노레포입니다.

## 구조
- `packages/consensus`: 경로 정규화, 1 Hz 폴리라인 스냅, 시차 분기점/램프 보호 기반 다음·다다음 회전 다수결 투표 엔진, 3사 차로 다수결(`voteLaneGuidance`), NOAA 천문 태양고도 기반 주/야간 자동 테마(`solar.ts`), 터널 GPS 보호 및 8초 자동 재투표 쿨다운 상태 머신
- `packages/native-bridge`: Capacitor 9 로컬 워크스페이스 네이티브 플러그인 (iOS SPM ActivityKit Live Activity + WidgetKit/ReplayKit 확장 소스, Android Java `AccessibilityService` 차로 캡처 + `<queries>` 매니페스트, Web 안전 폴백)
- `apps/api`: Fastify API 프록시 (TMAP / Naver / Kakao 어댑터 + Kakao Local / TMAP POI 중복 제거 검색 + KST 일일 메모리 쿼터 추적·20초 캐시 + 3종 Mock 시나리오)
- `apps/web`: 단일 React + Vite UI (Web PWA + Capacitor 9 iOS/Android 래퍼, MapLibre GL JS + SVG 폴백, 네이티브 우선 `ko-KR` TTS/KeepAwake/GPS/AppLauncher, 브라우저 `<canvas>` 차로 스크린샷 분석기, 모의 주행 시뮬레이터, 크로스 플랫폼 진단 화면)
- `.github/workflows/ci.yml`: `ubuntu-latest` (테스트·타입체크·PWA 빌드·Android Debug APK 아티팩트) + `macos-latest` (Xcode iOS Simulator SPM 빌드·WidgetKit/ReplayKit `swiftc -typecheck`) 자동 크로스 플랫폼 CI

## 실행 방법
```bash
npm install
npm test
npm run typecheck
npm run build:web
```

개발 서버 실행 (터미널 2개):
```bash
npm run dev:api   # http://127.0.0.1:8787
npm run dev:web   # http://127.0.0.1:5173 (/api 프록시 포함)
```

## Capacitor iOS / Android 프로젝트 생성 및 동기화
`apps/web/android/` 및 `apps/web/ios/`는 gitignore되며 아래 명령으로 언제든 재현 생성됩니다:
```bash
npm run cap:prepare          # Android + iOS 모두 생성 및 네이티브 패치
npm run cap:prepare:android  # Android만 생성 (이후 apps/web/android에서 ./gradlew assembleDebug)
npm run cap:prepare:ios      # iOS SPM만 생성 (macOS Xcode 또는 GitHub Actions macos-latest에서 빌드)
npm run cap:sync             # 웹 빌드 후 기존 네이티브 프로젝트 동기화
```

## 실시간 API 환경 변수 (`apps/api/.env`)
`apps/api/.env.example`을 복사해 아래 키를 입력하면 **실시간 모드(`live`)**가 동작합니다. 키 없이 사용할 때는 UI에서 **데모 모드(`mock`)**를 사용하세요.
- `TMAP_APP_KEY`
- `NAVER_CLIENT_ID`
- `NAVER_CLIENT_SECRET`
- `KAKAO_REST_API_KEY`
