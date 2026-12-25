import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);

function parseArg(argv, name, fallback = '') {
  const prefix = `--${name}=`;
  const found = argv.find((a) => a.startsWith(prefix));
  return found ? found.slice(prefix.length) : fallback;
}

export function buildSideStoreSource({
  repoOwner = 'seokjeongeum',
  repoName = 'navivote',
  releaseTag = 'ios-latest',
  version = '1.0.0',
  buildVersion = '1',
  releaseDate = new Date().toISOString().slice(0, 10),
  liveActivityIpaPath,
  coreIpaPath,
  iconUrl = 'https://navivote.vercel.app/ios-app-icon-1024.png',
  commitSha = '',
}) {
  const liveSize = liveActivityIpaPath && fs.existsSync(liveActivityIpaPath)
    ? fs.statSync(liveActivityIpaPath).size
    : 0;
  const coreSize = coreIpaPath && fs.existsSync(coreIpaPath)
    ? fs.statSync(coreIpaPath).size
    : 0;

  const baseDownload = `https://github.com/${repoOwner}/${repoName}/releases/download/${releaseTag}`;
  const shortSha = commitSha ? commitSha.slice(0, 7) : 'main';
  const versionDesc =
    `NaviVote iOS 네이티브 빌드 (${shortSha} · #${buildVersion})\n` +
    `• 실제 iOS UIDevice 배터리 % · 발열 상태 · 저전력 모드 프로파일링\n` +
    `• 잠금화면 · 다이나믹 아일랜드 3사 다수결 Live Activity (2 App ID 버전)\n` +
    `• MapLibre 3D 벡터 지도 DPR 2x 절전 · 백그라운드 위치/음성 안내 지원`;

  return {
    name: 'NaviVote iOS (Official SideStore / AltStore Source)',
    identifier: 'com.navivote.sidestore.source',
    subtitle: '티맵 · 네이버 · 카카오 3사 다수결 내비게이션 iOS 무서명 빌드',
    description:
      'GitHub Actions macOS 러너에서 자동 빌드된 NaviVote iOS 무서명 .ipa 배포 소스입니다. 무료 개인 Apple ID(SideStore / AltStore / Sideloadly)로 직접 서명해 설치할 수 있습니다.',
    iconURL: iconUrl,
    website: 'https://navivote.vercel.app',
    tintColor: '#2563EB',
    featuredApps: ['com.navivote.app'],
    apps: [
      {
        name: 'NaviVote (Live Activity)',
        bundleIdentifier: 'com.navivote.app',
        developerName: 'NaviVote',
        subtitle: '3사 다수결 내비 + 잠금화면 Live Activity (2 App IDs)',
        localizedDescription:
          '티맵·네이버·카카오 3사 경로를 실시간 다수결로 안내하는 네이티브 iOS 앱입니다.\n\n' +
          '• OS 배터리 잔량·발열·저전력 모드 실측 프로파일러(Section 8)\n' +
          '• 잠금화면 & 다이나믹 아일랜드 3사 다수결 Live Activity (설치 시 Keep App Extensions 선택)\n' +
          '• 무료 개인 Apple ID 기준 2 App ID 사용 (SideStore 포함 총 3/3 App ID)',
        iconURL: iconUrl,
        tintColor: '#2563EB',
        category: 'utilities',
        versions: [
          {
            version,
            buildVersion: String(buildVersion),
            date: releaseDate,
            localizedDescription: versionDesc,
            downloadURL: `${baseDownload}/navivote-ios-unsigned-liveactivity.ipa`,
            size: liveSize,
            minOSVersion: '16.2',
          },
        ],
        appPermissions: {
          entitlements: [],
          privacy: {
            NSLocationWhenInUseUsageDescription:
              '실시간 주행 위치 기반 3사 경로 다수결 안내를 위해 위치 권한이 필요합니다.',
            NSLocationAlwaysAndWhenInUseUsageDescription:
              '주행 중 백그라운드 안내 및 라이브 액티비티 갱신을 위해 위치 권한이 필요합니다.',
          },
        },
      },
      {
        name: 'NaviVote Core (1 App ID)',
        bundleIdentifier: 'com.navivote.app',
        developerName: 'NaviVote',
        subtitle: 'App ID 슬롯 1개만 남았을 때용 경량 빌드 (Live Activity 제외)',
        localizedDescription:
          '무료 Apple ID의 3 App ID 제한 중 1개 슬롯만 남아 있을 때 설치하는 Core 전용 빌드입니다.\n\n' +
          '• 실제 OS 배터리 잔량·발열·저전력 모드 프로파일링, 네이티브 GPS/음성안내, 3D 벡터 지도 모두 포함\n' +
          '• WidgetKit Live Activity 확장(.appex)만 제외하여 1 App ID만 사용',
        iconURL: iconUrl,
        tintColor: '#0EA5E9',
        category: 'utilities',
        versions: [
          {
            version,
            buildVersion: String(buildVersion),
            date: releaseDate,
            localizedDescription: `${versionDesc}\n• Core 1-App-ID 변형 (Live Activity 확장 미포함)`,
            downloadURL: `${baseDownload}/navivote-ios-unsigned-core.ipa`,
            size: coreSize,
            minOSVersion: '16.2',
          },
        ],
        appPermissions: {
          entitlements: [],
          privacy: {
            NSLocationWhenInUseUsageDescription:
              '실시간 주행 위치 기반 3사 경로 다수결 안내를 위해 위치 권한이 필요합니다.',
            NSLocationAlwaysAndWhenInUseUsageDescription:
              '주행 중 백그라운드 안내를 위해 위치 권한이 필요합니다.',
          },
        },
      },
    ],
    news: [],
  };
}

const isEntrypoint =
  typeof process.argv[1] === 'string' &&
  path.resolve(process.argv[1]) === path.resolve(__filename);

if (isEntrypoint) {
  const argv = process.argv.slice(2);
  const outPath = parseArg(argv, 'out', 'sidestore-source.json');
  const buildVersion = parseArg(argv, 'build', process.env.GITHUB_RUN_NUMBER || '1');
  const version = parseArg(argv, 'version', `1.0.${buildVersion}`);
  const liveActivityIpaPath = parseArg(argv, 'live-ipa', '');
  const coreIpaPath = parseArg(argv, 'core-ipa', '');
  const commitSha = parseArg(argv, 'sha', process.env.GITHUB_SHA || '');
  const releaseTag = parseArg(argv, 'tag', 'ios-latest');

  const source = buildSideStoreSource({
    version,
    buildVersion,
    liveActivityIpaPath,
    coreIpaPath,
    commitSha,
    releaseTag,
  });

  fs.mkdirSync(path.dirname(path.resolve(outPath)), { recursive: true });
  fs.writeFileSync(outPath, `${JSON.stringify(source, null, 2)}\n`, 'utf8');
  console.log(
    `[build-sidestore-source] Wrote ${outPath} (v${version} #${buildVersion}, live=${source.apps[0].versions[0].size}B, core=${source.apps[1].versions[0].size}B).`,
  );
}
