# NaviVote 실시간 API 검증 및 iOS 실기기 테스트 가이드

이 문서는 **실제 3사 API 키 발급 → `verify:live` CLI 점검 → Render/Vercel HTTPS 배포 → iPhone(iOS Safari/PWA) 실기기 진단**까지의 전체 절차를 정리합니다.

---

## 1. 3사 API 키 발급 절차

모든 키는 **서버(`apps/api/.env` 또는 Render 환경 변수)** 에만 저장하며, 클라이언트(`apps/web`) 번들에 절대 넣지 않습니다.

### TMAP (`TMAP_APP_KEY`)
> 참고: **`https://tmapapi.tmapmobility.com/`** 는 **문서/가이드 사이트**이며, 실제 `appKey` 발급은 **`https://openapi.sk.com/`** 대시보드에서 진행합니다.

1. [SK open API 대시보드](https://openapi.sk.com/) 로그인 → **대시보드 → 앱(App) → 앱 만들기**
2. 생성된 앱에 **`무료사용(Free)`** 상품 연결 (자동차 경로탐색 무료 한도: 보통 일 1,000건):
   - *주의 (`HTTP 403 INVALID_API_KEY` 해결)*: 앱 생성 직후 대시보드에 **`0개 상품 이용 중`**으로 표시되면 키가 존재해도 TMAP API 호출이 `403 Forbidden`으로 거절됩니다.
   - `TMAP 기능` 하단의 **문의하기**는 내비게이션 SDK·유가정보 별도 계약용이므로 문의할 필요가 없습니다.
   - 대신 좌측 메뉴에서 **`API 사용 요금`** 클릭 → **`무료사용(Free)`** 카드의 **`사용하기`** → **`앱 선택`**에서 생성해 둔 앱(`NaviVote`) 선택 → 약관 동의 → **`사용 신청하기`**를 누르면 즉시 **`1개 상품 이용 중`**으로 활성화됩니다.
3. 앱 상세의 **앱키(appKey)** 탭에서 발급된 키를 `TMAP_APP_KEY`에 입력

#### 무료 쿼터 보호 및 메모리 캐시 (`apps/api`)
- `apps/api`는 KST(`Asia/Seoul`) 자정 기준으로 공급자별 일일 호출량을 **메모리**에 집계합니다 (디스크 파일 미생성, 서버 재시작 시 초기화).
- 기본 임계값(환경 변수로 조정 가능): `TMAP_DAILY_LIMIT=1000`, `NAVER_DAILY_LIMIT=2000`(월 60,000건 무료 기준), `KAKAO_DAILY_LIMIT=5000`, `ROUTE_CACHE_TTL_MS=20000` (~50 m 반경 20초 캐시).
- **90% / 100% 도달 시 경고 전용(`warn_90` / `warn_100`)** 배너를 Preview·HUD·`실기기 진단`·`/health`에 표시하며, 주행 안내가 중단되지 않도록 호출을 차단하지 않습니다. 정확한 과금·사용량은 각 포털 대시보드에서 교차 확인하세요.

### Kakao Mobility + Local (`KAKAO_REST_API_KEY`)
1. [Kakao Developers](https://developers.kakao.com/) → **앱 → + 앱 생성** 모달 입력 예시:
   - **앱 이름 (필수)**: `NaviVote`
   - **회사명 (필수)**: 본인 이름 또는 개인 프로젝트명 (예: `NaviVote Personal`)
   - **카테고리 (필수)**: 지도 / 교통 / 내비게이션 관련 항목 선택
   - **앱 대표 도메인**: 선택 사항 (비워두거나 추후 배포한 Vercel HTTPS 주소 입력)
   - 운영정책 동의 체크 후 **저장**
2. 생성된 앱 → **앱 키 → REST API 키**를 `KAKAO_REST_API_KEY`에 입력
3. **제품 설정 → 카카오모빌리티 길찾기(Directions API)** 및 **카카오맵 → 활성화 설정 `ON`** 확인
   - *참고*: `카카오 길찾기`는 정상(200)인데 `POI 검색 / 역지오코딩`만 **`HTTP 403`**이 발생하면, **Kakao Developers → 앱 → 제품 설정 → 카카오맵(Local) → 활성화 설정을 `ON`**으로 켜야 합니다.
   - 참고: iOS 카카오 핸드오프는 **키리스 `kakaomap://route?by=CAR` + `https://m.map.kakao.com/scheme/route?...` Universal Link**를 사용하므로 별도 `VITE_KAKAO_JS_KEY`는 필요 없습니다.

### Naver Cloud Platform 신규 Maps — Directions 5 + Reverse Geocoding (`NAVER_CLIENT_ID`, `NAVER_CLIENT_SECRET`)
> **중요 (2026년 기준)**: 구 **`AI NAVER API`** 내 지도 API는 **2026년 11월 24일 종료**되었습니다. 반드시 신규 **`Maps`** 상품([console.ncloud.com/maps/subscription](https://console.ncloud.com/maps/subscription))에서 신청하세요.

#### 1) `'서비스 이용이 불가능한 계정입니다'` 복구 체크리스트
- **결제수단 미등록/만료**: 콘솔 → **`My Account > 과금 정보 및 비용 관리 > 청구 및 결제 관리 > 결제수단 관리`**에서 카드 등록
  - *시간 제한*: **23:00~09:00** 사이에는 **체크카드·계좌이체 등록 불가** (`개인 신용카드`는 24시간 등록 가능)
- **미납 요금**: **`청구서`** 메뉴에서 미납분 확인·납부 (카드 등록 후 자동 납부가 안 되면 **포털 → 고객지원 → 문의하기** 또는 `1544-5876`으로 복구 요청)
- **장기 미사용 탈퇴 계정**: 탈퇴 계정은 복구 불가 → 동일 전화번호/사업자번호로 재가입 (동일 ID 재가입 시 신규 크레딧 제한)
- **대표 계정 확인**: 동일 전화번호(개인)/사업자번호(법인) 계정이 여러 개면 **대표 계정 1개에만 무료 이용량** 제공

#### 2) 신규 `Maps` Application 등록 및 `$0` 한도 고정
1. [NCP Maps 이용 신청](https://console.ncloud.com/maps/subscription)에서 **Maps** 이용 신청
2. **`Menu > All Services > Application Services > Maps > Application`** → **Application 등록** (`NaviVote`)
3. 선택 API:
   - **`Directions 5`** (필수, 월 **60,000건** 무료 · 초과 시 건당 5원, 엔드포인트 `https://maps.apigw.ntruss.com/map-direction/v1/driving`)
   - **`Reverse Geocoding`** (권장, 월 **3,000,000건** 무료 · 카카오 장애 시 자동 폴백, 엔드포인트 `https://maps.apigw.ntruss.com/map-reversegeocode/v2/gc`)
4. **`한도 및 알림 설정`**에서 `Directions 5` 월 한도 **`60,000건`** (또는 일 `2,000건`), `한도 초과 사용` **OFF**, 임계치 알림 `80%`/`90%` 설정 (`Reverse Geocoding`도 `3,000,000건` 이하 설정)
5. 발급된 **Client ID** → `NAVER_CLIENT_ID`, **Client Secret** → `NAVER_CLIENT_SECRET`을 Vercel Production 환경 변수에 등록 후 재배포하면 **3사 실시간 다수결 + 역지오코딩 자동 폴백**이 즉시 활성화됩니다.

---

## 2. 로컬 `verify:live` 스모크 테스트 (2사 부분 키 즉시 지원)

1. 환경 파일 생성:
   ```bash
   cp apps/api/.env.example apps/api/.env
   ```
2. 발급된 키만 `apps/api/.env`에 입력 (예: **`TMAP_APP_KEY` + `KAKAO_REST_API_KEY` 2개만 있어도 테스트 가능** — 네이버는 `SKIPPED (MISSING_KEY)`로 표시되고 TMAP·카카오 통과 시 exit code `0`).
3. 스모크 테스트 실행 (기본 경로: **동탄9동 시립도담어린이집 → 판교역**):
   ```bash
   npm run verify:live
   ```
   좌표 직접 지정 예시:
   ```bash
   npm run verify:live -- --origin 37.174961,127.133409 --dest 37.39476,127.11121
   ```
- 원본 키 값은 출력되지 않고 `SET (len=...)` / `MISSING_KEY`만 표시됩니다.
- 설정된 모든 공급자가 통과하면 exit code `0`, 하나라도 실패하면 `1`을 반환합니다.

---

## 3. HTTPS 배포 (Render + Vercel)

iOS Safari는 `http://192.168.x.x` 같은 비보안 원격 출처에서 `navigator.geolocation.watchPosition`, Wake Lock, PWA 홈 화면 추가를 차단하므로 반드시 **HTTPS**로 배포해야 합니다.

### A. Backend (`apps/api`) — Render Blueprint
1. 저장소를 GitHub에 푸시한 뒤 Render에서 **New → Blueprint** 선택 → 루트의 `render.yaml` 인식
2. 환경 변수 입력:
   - `TMAP_APP_KEY`, `NAVER_CLIENT_ID`, `NAVER_CLIENT_SECRET`, `KAKAO_REST_API_KEY`
   - `CORS_ORIGIN`: Vercel 배포 후 `https://<your-project>.vercel.app` 지정
3. 배포 완료 후 `https://<your-render-service>.onrender.com/health` 응답 확인
   - *참고*: Render 무료 플랜은 유휴 시 슬립 후 첫 요청에 30~50초 콜드 스타트가 발생할 수 있습니다.

### B. Frontend PWA (`apps/web`) — Vercel
1. Vercel에서 같은 저장소를 연결 (루트의 `vercel.json`이 자동 적용됨)
2. **Environment Variables**에 추가:
   - `VITE_API_BASE_URL=https://<your-render-service>.onrender.com`
3. 배포 후 생성된 HTTPS 주소를 Render의 `CORS_ORIGIN`에 등록하고 Render 서비스 재시작

---

## 4. iPhone(iOS Safari / PWA) 실기기 검증 체크리스트

1. iPhone Safari로 Vercel HTTPS URL 접속
2. 하단 **공유 → 홈 화면에 추가** 후 홈 화면 아이콘으로 실행 (전체 화면 + Dynamic Island safe area 확인)
3. **설정 → 실기기 진단 열기** (또는 주행 HUD 우측 **진단** 아이콘) 진입:
   - `window.isSecureContext`가 **`HTTPS (보안)`** 인지 확인
   - **실시간 API 스모크 테스트** 버튼 실행 → 3사 키 상태·지연 시간(ms)·오류 코드 확인
   - **iOS 딥링크 테스트**: `티맵`, `네이버지도`, `카카오맵(스킴)`, `카카오맵(유니버설 링크)` 순서로 실행 확인
   - **음성 안내(`speechSynthesis`)**: 반드시 **`음성 잠금 해제 (Unlock)`** 를 먼저 탭한 뒤 `ko-KR` 음성 목록 및 테스트 재생 확인 (iOS Safari는 사용자 제스처 이전 타이머/GPS 음성 호출을 차단함)
   - **실시간 GPS `watchPosition`**: 시작 버튼 탭 → 위치 허용 → `정확도(m)`, `속도(km/h)`, `방위각(°)` 실시간 갱신 확인
4. 동탄9동 실제 위치에서 **실제 주행 시작 (GPS)** 실행:
   - 3D 틸트 지도(`pitch 55°`, course-up), 좌측 속도(`km/h`), 하단 현재 행정동 배지(`화성시 동탄구 동탄9동`), 우측 `3D/2D`·`재정렬`·`음성` 버튼, 하단 `안내종료` 버튼 동작 확인
   - 체크리스트 항목을 PASS로 체크해 결과를 로컬에 기록합니다.

---

## 5. 크로스 플랫폼 Capacitor 9 (Android / iOS) 빌드 및 GitHub Actions CI

`apps/web`은 Capacitor 9과 로컬 네이티브 플러그인(`packages/native-bridge`)을 통해 단일 코드베이스로 Android/iOS 네이티브 앱을 빌드합니다.

### A. 로컬 생성 및 동기화
```bash
npm run cap:prepare:android   # apps/web/android 생성 + @navivote/native-bridge Java AccessibilityService 병합
npm run cap:prepare:ios       # apps/web/ios (SPM) 생성 + Info.plist (tmap/nmap/kakaomap 스킴, Live Activities, GPS) 패치
```
- **Android APK 로컬/CI 빌드**: `cd apps/web/android && ./gradlew assembleDebug` (Java 21 + Android SDK 필요)
- **iOS Xcode 빌드 (macOS)**: `npx --workspace=apps/web cap open ios` → `App` 타깃 실행
  - 잠금화면 Live Activity 위젯 및 ReplayKit 화면 방송 확장을 실기기 iPhone에 올리려면 Xcode에서 **File → New → Target**으로 Widget Extension / Broadcast Upload Extension을 추가하고 `packages/native-bridge/ios/Extensions/`의 `NaviVoteLiveActivityWidget.swift` · `SampleHandler.swift`와 `NaviVoteActivityAttributes.swift` 및 App Group(`group.com.navivote.app`)을 연결합니다.

### B. Linux 환경에서 GitHub Actions로 자동 크로스 플랫폼 빌드
저장소를 GitHub에 푸시하면 `.github/workflows/ci.yml`이 자동으로 3개 잡을 병렬 실행합니다:
1. `test-and-web` (`ubuntu-latest`): 전 워크스페이스 단위 테스트, TypeScript 타입체크, Vite PWA 빌드
2. `android-capacitor-build` (`ubuntu-latest`): Java 21 + Gradle로 **`navivote-android-release-apk` (`app-release.apk`, `debuggable=false`, `targetSdk 35`, v1+v2+v3 서명)** 및 `navivote-android-debug-apk` (`app-debug.apk`) 빌드·`apksigner verify`/`aapt2` 검증 후 아티팩트 업로드
3. `ios-capacitor-build` (`macos-latest`): Xcode `xcodebuild` iOS Simulator 빌드(서명 불필요) + `swiftc -typecheck`로 WidgetKit·ReplayKit Swift 파일 검증

### C. Samsung Galaxy (One UI 7/8) 실기기 APK 설치 체크리스트
1. GitHub Actions 아티팩트 중 **`navivote-android-release-apk`** (`app-release.apk`, `debuggable=false` + v1/v2/v3 서명 + 커스텀 NaviVote 아이콘)를 우선 다운로드해 설치합니다.
2. 기존에 다른 서명 키로 설치된 `NaviVote` (`com.navivote.app`)가 폰에 남아 있다면 **먼저 완전히 삭제**한 뒤 새 APK를 설치하세요.
   - 매 CI 실행마다 서명 키가 바뀌지 않고 덮어쓰기 업데이트를 원한다면 GitHub 저장소 **Settings → Secrets and variables → Actions**에 `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD` 4개 시크릿을 등록하세요.
3. Samsung One UI에서 `앱이 설치되지 않았습니다.`가 표시되는 경우 아래 3가지를 순서대로 확인하세요:
   - **삼성 보안 위험 자동 차단 (Auto Blocker)**: `설정 → 보안 및 개인정보 보호 → 보안 위험 자동 차단`을 일시적으로 **끄기**
   - **알 수 없는 앱 설치 허용**: `설정 → 애플리케이션 → 우측 상단 ⋮ → 특별한 접근 → 알 수 없는 앱 설치`에서 **내 파일 / Chrome** 허용
   - **Google Play 프로텍트**: `Play 스토어 → 프로필 → Play 프로텍트 → ⚙ → Play 프로텍트로 앱 검사` 일시 해제 (또는 팝업 시 `무시하고 설치`)
4. 여전히 거부된다면 PC에 USB로 연결해 정확한 `PackageManager` 거부 코드를 확인하세요:
   ```bash
   adb install -r app-release.apk
   ```
   (출력되는 `Failure [INSTALL_FAILED_...]` 코드로 원인을 즉시 특정할 수 있습니다.)

---

## 6. iPhone 배터리 실측 프로파일링 가이드 (Safari PWA & Capacitor iOS)

NaviVote는 **3D 벡터 지도·한국어 라벨·슬림 HUD의 시각 품질을 유지**하면서 iPhone 발열과 배터리 소모를 최소화하도록 내부 엔진이 최적화되어 있습니다:
- **MapLibre GPU/WebWorker**: iPhone 3x Retina에서 `pixelRatio`를 `2`로 제한(픽셀 연산 55.6% 절감), `fadeDuration: 0`, `maxTileCacheSize: 40`, 주행 중 `setLayoutProperty`/GeoJSON `setData`/DOM 마커 재생성 0회, 정차 시 카메라 `easeTo` 스킵 및 백그라운드 숨김 정지.
- **WebKit Metal 합성기**: 실시간 3D WebGL 위 `backdrop-filter: blur()`를 전부 고대비 솔리드 레이어로 대체해 매 프레임 오프스크린 Gaussian blur 패스를 제거.
- **오디오·모뎀·GPS·Live Activity**: 효과음 종료 `1.5초` 후 `AudioContext.suspend()`, 정차 중 `75초` 정기 경로 재조회 일시 중단, 행정동+안전운전 `60초/500m` 단일 버스트 병합, 네이티브 GPS 1 Hz(`1000ms`), iOS ActivityKit `≥12초` 또는 회전/합의 변경 시에만 갱신.

### 실기기 측정 절차
1. **앱 내 실시간 프로파일러 (Safari PWA · iOS 앱 공통)**:
   - `설정 → 실기기 진단 열기 → 8. iPhone 배터리 & 에너지 프로파일러`로 이동합니다.
   - 주행 시작 전 **시작 배터리(%)**를 입력하고 `기록 시작`을 누른 뒤 15~30분 주행 후 **종료 배터리(%)**를 입력하면 실제 **`%/시간`** 소모율과 GPU/GeoJSON/마커/네트워크/AudioContext 세부 지표를 JSON으로 내보낼 수 있습니다.
   - Safari WebKit은 개인정보 정책상 `navigator.getBattery()`를 숨기므로, **`FPS / 저전력 측정 (1.2초)`** 버튼으로 iOS 저전력 모드(30fps 제한) 여부를 즉시 점검할 수 있습니다. (Capacitor iOS 네이티브 앱에서는 `UIDevice.batteryLevel`과 `ProcessInfo.thermalState`가 자동 표시됩니다.)
2. **Mac + iPhone Safari Web Inspector (정밀 타임라인)**:
   - iPhone `설정 → 앱 → Safari → 고급 → 웹 속성(Web Inspector)` ON → Mac USB 연결 → Mac Safari `개발자용 → [내 iPhone] → navivote.vercel.app`.
   - **Timelines → CPU / Energy Impact** 탭에서 주행 중 `Energy Impact`가 `Low`~`Medium`으로 유지되는지, 그리고 콘솔에서 `window.__NAVIVOTE_ENERGY__.getSnapshot()`으로 실시간 카운터를 교차 확인할 수 있습니다.
3. **Xcode Instruments Energy Log (Capacitor iOS 네이티브 앱)**:
   - Xcode에서 실기기 연결 후 `Product → Profile (⌘I) → Energy Log`로 GPU / Network / Location / Overhead 4개 트랙의 20점 척도 에너지 점수를 기록합니다.

---

## 7. Mac 없이 무료 개인 Apple ID로 iPhone 네이티브 앱 설치하기 (SideStore / Sideloadly)

`main` 브랜치에 푸시할 때마다 GitHub Actions(`macos-latest`)가 실기기 `arm64` 무서명 `.ipa` 2종과 **SideStore / AltStore 소스 JSON**을 빌드해 **`ios-latest` GitHub Release**에 자동 게시합니다.
Windows PC나 iPhone Safari에서 **`https://navivote.vercel.app/ios`** 에 접속하면 최신 `.ipa` 2종 직링크, SideStore 1탭 추가 버튼, 그리고 Windows Sideloadly Local Anisette 4단계 가이드를 한눈에 바로 사용할 수 있습니다.

### 변형 2종 비교 (무료 Apple ID 3 App ID 제한 대응)
| 파일 / 소스 항목 | App ID 사용량 | 포함 기능 | 추천 상황 |
|---|---:|---|---|
| **`navivote-ios-unsigned-liveactivity.ipa`**<br>(`NaviVote (Live Activity)`) | **2개** (`com.navivote.app` + `.LiveActivity`) | OS 배터리/발열/저전력 + 백그라운드 GPS/음성 + **잠금화면·다이나믹 아일랜드 Live Activity** | SideStore(1) + NaviVote(2) = **3/3 딱 맞음**, 또는 Sideloadly 사용 시 |
| **`navivote-ios-unsigned-core.ipa`**<br>(`NaviVote Core (1 App ID)`) | **1개** (`com.navivote.app`) | OS 배터리/발열/저전력 + 백그라운드 GPS/음성 + 3D 벡터 지도 (Live Activity 제외) | 무료 Apple ID에 다른 사이드로드 앱이 이미 있어 슬롯이 1개만 남았을 때 |

### 방법 A. SideStore 1탭 설치 & Wi-Fi 7일 자동 갱신 (추천)
1. Windows/Linux PC에서 최초 1회 [SideStore](https://sidestore.io/)를 iPhone에 설치하고 무료 Apple ID로 로그인합니다.
2. iPhone에서 **SideStore → Sources → `+`** 를 눌러 아래 고정 소스 URL을 추가합니다:
   ```text
   https://github.com/seokjeongeum/navivote/releases/download/ios-latest/sidestore-source.json
   ```
3. 소스 목록에서 **NaviVote (Live Activity)** (또는 슬롯 여유가 1개면 **NaviVote Core**)의 **`FREE` / 설치**를 탭합니다.
4. 설치 도중 앱 확장 유지 팝업이 뜨면 반드시 **`Keep App Extensions`** 를 선택해야 잠금화면·다이나믹 아일랜드 Live Activity가 동작합니다.
5. 이후 새 버전이 배포되면 PC 연결 없이 SideStore 앱 안에서 원탭 업데이트 및 7일 자동 갱신이 가능합니다.

### 방법 B. Windows / Linux PC Sideloadly 설치 (USB / Wi-Fi)
1. 최신 `.ipa`를 다운로드합니다:
   - Live Activity 포함(추천): `https://github.com/seokjeongeum/navivote/releases/download/ios-latest/navivote-ios-unsigned-liveactivity.ipa`
   - Core 단독(1 App ID): `https://github.com/seokjeongeum/navivote/releases/download/ios-latest/navivote-ios-unsigned-core.ipa`
2. PC에서 [Sideloadly](https://sideloadly.io/)를 실행하고 iPhone을 연결한 뒤 `.ipa`를 드래그합니다.
3. 본인 무료 Apple ID로 서명·설치합니다(Sideloadly는 스토어 앱을 폰에 깔지 않으므로 2/3 App ID만 사용합니다).

### 최초 실행 체크리스트 (iPhone · iOS 16–26 순서)
1. **프로필 신뢰 (먼저)**: `iPhone 설정 → 일반 → VPN 및 기기 관리 → 개발자 앱 → 본인 Apple ID → 신뢰`
2. **앱 1회 탭 (메뉴 노출 트리거)**: 홈 화면의 **`NaviVote` 아이콘을 1회 탭**해 `"개발자 모드가 필요함"`(또는 신뢰 확인) 팝업을 띄웁니다.
3. **`설정` 앱 강제 종료 후 개발자 모드 ON**: 앱 전환기에서 **`설정` 앱을 위로 밀어 종료한 뒤 다시 실행** → `개인정보 보호 및 보안` **맨 아래(`보안` 섹션)** → **`개발자 모드` 켜기** → **iPhone 재시동** → 재부팅 후 팝업에서 **`켜기`** + 기기 암호 입력
4. **위치 권한**: 앱 실행 후 위치 권한을 **`앱을 사용하는 동안` → `항상`**, **`정확한 위치` ON**으로 설정하면 화면이 꺼져도 백그라운드 GPS·음성·Live Activity가 유지됩니다.
5. **즉시 동작 확인**: 앱 내 `설정 → 실기기 진단 열기 → 8. iPhone 배터리 & 에너지 프로파일러`에서:
   - 상단 배지에 실제 **`배터리: XX% (방전중/충전중)`**, **`저전력: OFF/ON (OS)`**, **`발열: 정상`** 이 표시되는지 확인합니다.
   - **`iOS 잠금화면 Live Activity 테스트 → 시작`** 버튼을 눌러 잠금화면과 다이나믹 아일랜드에 3사 다수결 안내 카드가 뜨는지 바로 테스트합니다.

### 트러블슈팅: `개발자 모드` 메뉴가 맨 아래에도 안 보일 때
1. **홈 화면의 `NaviVote` 아이콘을 1회 탭했는지 확인**: iOS 16 이상에서는 사이드로드 설치 후 앱을 한 번 실행해 `"개발자 모드가 필요함"` 알림을 띄워야 `개발자 모드` 메뉴가 활성화됩니다.
2. **`설정` 앱 강제 종료 → 재실행**: 설정 상단이 아닌 **`개인정보 보호 및 보안` 맨 아래(`보안` 섹션)** 를 확인하거나, `설정` 상단 검색창에 **`개발자`** 를 입력해 보세요.
3. **USB 연결 유지 + iPhone 재시동**: Windows PC와 USB 연결(`이 컴퓨터 신뢰`) 후 잠금을 해제한 상태에서 iPhone을 한 번 재시동하고 다시 확인합니다.
4. **회사/학교 MDM 프로파일 확인**: `설정 → 일반 → VPN 및 기기 관리`에 관리 프로파일(MDM)이 설치되어 있으면 보안 정책으로 `개발자 모드`가 숨겨질 수 있습니다.
5. **설치 완료 상태 점검**: 홈 화면의 아이콘이 회색/대기 중이거나 설치가 미완성이면 Windows Sideloadly에서 `Local Anisette` 상태로 `.ipa`를 다시 설치합니다.

### 트러블슈팅: `GrandSlam Auth error -29004 / -20970` (`iloader v2.4.7` 기준)
Windows에서 `iloader` / `isideload` / SideStore로 최초 로그인할 때 아래 오류가 발생하는 경우, **내 Apple ID나 `.ipa` 파일 문제가 아니라 원격 Anisette 서버 및 Apple 인증 서버(GrandSlam) 헤더 검증 변경**이 원인입니다.

```text
Auth error -29004: This action could not be completed due to possible environment mismatch.
Auth error -20970: Your account information was entered incorrectly.
```

> **⚠️ `-20970` 계정 잠금 주의 (2026년 12월 25일~)**: Apple이 클라이언트 식별 헤더가 누락된 로그인 요청을 **비밀번호 확인 전에** `-20970`으로 거부하고 있습니다. **같은 도구에서 비밀번호를 반복 재시도하거나 변경하지 마세요**(계정 잠금 위험).

아래 우선순위대로 해결하세요:
1. **Windows Sideloadly + Local Anisette 사용 (가장 안전 · 최우선 권장)**
   - 공용 원격 Anisette 서버 장애(`-29004`) 및 `iloader v2.4.7`의 `-20970` 이슈를 우회합니다.
   - Microsoft Store 버전이 아닌 **Apple 공식 설치 파일(non-Store)** 로 [iTunes 64-bit](https://www.apple.com/itunes/download/win64)와 [iCloud for Windows](https://updates.cdn-apple.com/2020/windows/001-39935-20200911-1A70AA56-F448-11EA-8CC0-99D41950005E/iCloudSetup.exe)를 설치합니다(실행·로그인은 불필요).
   - [Sideloadly](https://sideloadly.io/) → **Advanced Options** → Anisette 옵션을 **`Local Anisette`**로 선택하고 `navivote-ios-unsigned-liveactivity.ipa`를 바로 USB/Wi-Fi로 서명·설치합니다.
2. **`iloader v2.4.7` 내 원격 Anisette 서버 교체 (`-29004` 발생 시)**
   - `iloader v2.4.7` 우측 상단에는 `Settings(⚙)` 아이콘이 없으며(`Donate` · `GitHub`만 표시), 메인 화면 **`INSTALLERS` 아래 인라인 `SETTINGS` 패널**을 사용합니다.
   - **`Anisette Server`**가 `Jkcoxson (Mac)`(`mac-ani.jkcoxson.com`)으로 되어 있으면 **`iloader` (`ani.iloader.app`)** 또는 **`SideStore` / `StikStore`** 서버로 변경합니다. *(드롭다운에 없으면 바로 아래 **`Use custom Anisette server`** 클릭 → `https://ani.iloader.app` 입력 — `iloader v2.4.6+` 공식 `-29004` 우회 기본 서버)*
   - 같은 `SETTINGS` 패널의 빨간 **`Reset Anisette State`** 버튼을 클릭한 뒤, 좌측 **`ACCOUNT`** 패널에서 **1회만** 로그인 재시도합니다. *(iPhone·PC 시간 자동 동기화 및 VPN 해제 확인; `Don't use keyring`은 기본 자격 증명 저장소 오류가 날 때만 선택)*
   - 서버 변경 후 **`Auth error -20970`**이 뜨면 **더 이상 재시도하지 말고** 위 1번 **Sideloadly (`Local Anisette`)**로 전환하거나 `iloader v2.4.8+` 패치를 기다리세요. *(참고: iOS 온디바이스 도구 중 `SideInstaller v2.7.1`은 2026-12-26 `-20970` 패치가 반영됨)*
3. **자체 Docker Anisette V3 서버 실행 (장기 안정화 선택 옵션)**
   - PC에 Docker Desktop이 있다면 아래 명령으로 로컬 Anisette 서버를 띄우고 `iloader`의 **`Use custom Anisette server`** 또는 SideStore URL에 `http://<PC-로컬IP>:6969`를 지정할 수 있습니다:
     ```bash
     docker run -d --restart always --name anisette-v3 -p 6969:6969 -v anisette-v3_data:/home/Alcoholic/.config/anisette-v3 dadoum/anisette-v3-server
     ```

---

## 차량 블루투스 자동 실행 (iOS 단축어) & Android Auto 개발자 모드 ($0 무료)

### 1. iPhone — 블루투스 연결 시 자동 실행 (CarPlay 대체, 무료)
Apple CarPlay 내비게이션 권한은 유료 개발자 계정($99/년)과 Apple 별도 승인이 필요하므로, 무료 계정에서는 **iOS 단축어 자동화**를 권장합니다:
1. iPhone **단축어(Shortcuts)** 앱 → 하단 **자동화** → **`+`** → **Bluetooth** 선택
2. 차량 오디오 기기 선택 → **연결됨** · **즉시 실행** 체크
3. 동작 추가 → **URL 열기** → 아래 주소 중 하나 입력 (설정 화면에서 원탭 복사 가능):
   - 귀가 자동 시작: `https://navivote.vercel.app/?auto=home`
   - 출근 자동 시작: `https://navivote.vercel.app/?auto=work`
   - 안전주행 자동 시작: `https://navivote.vercel.app/?auto=safety`

### 2. Android — Android Auto 개발자 모드 테스트 (무료)
1. 최신 `navivote-android-release-apk` 설치 후 휴대폰 **설정 → 연결된 기기 → Android Auto → 버전**을 10회 탭해 개발자 모드 활성화
2. 우측 상단 **⋮ → 개발자 설정 → 알 수 없는 출처(Unknown sources)** 체크
3. 차량 헤드유닛(또는 PC의 Android Auto Desktop Head Unit `DHU`) 연결 시 `NaviVoteCarAppService` (`NavigationTemplate`)가 실행되어 휴대폰의 3사 다수결 회전 안내를 실시간 미러링합니다.
4. 주행 중 Android 15 알림 창에서도 다음 회전 거리·도로명과 **`안내종료`** 버튼이 표시됩니다.

---

## 한국석유공사 오피넷 무료 실시간 유가 · 최저가 주유소 (`OPINET_API_KEY`)

1. [오피넷 오픈 API 안내](https://www.opinet.co.kr/user/custapi/openApiIntro.do)에서 회원가입 후 **인증키 발급** (무료).
2. 발급된 키를 서버 환경 변수 **`OPINET_API_KEY`**(`apps/api/.env` 또는 Vercel Production Environment Variables)에 등록합니다.
3. 등록 즉시 아래 실시간(캐시 없음) 엔드포인트가 활성화됩니다:
   - `GET /api/fuel/prices` — 전국 평균 휘발유(`B027`)·고급휘발유(`B034`)·경유(`D047`)·LPG(`K015`) 실시간 평균가 및 전일 대비 등락
   - `GET /api/fuel/nearby?lat=&lng=&prodcd=B027&radius=3000&sort=1` — 출발지 반경 3km/5km 내 최저가/최단거리 주유소(`PreviewScreen` 경유지 추가 연동)
4. 키가 아직 없을 때는 **`오피넷 미연결 · 수동 단가`** 배지가 표시되며 `설정`의 수동 단가·연비로 계산됩니다(전기차 `원/kWh`는 오피넷 미제공으로 항상 수동 입력).



