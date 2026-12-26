import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { patchIosLiveActivityExtension } from './patch-ios-live-activity.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const webRoot = path.resolve(__dirname, '..');

function parseEnsurePlatforms(argv) {
  const flag = argv.find((a) => a.startsWith('--ensure-platforms='));
  if (!flag) return [];
  return flag
    .slice('--ensure-platforms='.length)
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s === 'android' || s === 'ios');
}

function runCap(args) {
  const bin = process.platform === 'win32' ? 'npx.cmd' : 'npx';
  execFileSync(bin, ['cap', ...args], {
    cwd: webRoot,
    stdio: 'inherit',
  });
}

function ensureXmlKeyBlock(content, keyName, valueXml) {
  const keyTag = `<key>${keyName}</key>`;
  if (content.includes(keyTag)) {
    return content;
  }
  const idx = content.lastIndexOf('</dict>');
  if (idx === -1) {
    throw new Error(`Invalid Info.plist: missing </dict> while adding ${keyName}`);
  }
  const insertion = `\t${keyTag}\n\t${valueXml}\n`;
  return content.slice(0, idx) + insertion + content.slice(idx);
}

function patchIosInfoPlist() {
  const plistPath = path.join(webRoot, 'ios', 'App', 'App', 'Info.plist');
  if (!fs.existsSync(plistPath)) {
    return false;
  }

  let plist = fs.readFileSync(plistPath, 'utf8');

  // Ensure display name is NaviVote (not template default "My App")
  plist = plist.replace(
    /(<key>CFBundleDisplayName<\/key>\s*<string>)[^<]*(<\/string>)/,
    '$1NaviVote$2',
  );

  const schemes = ['tmap', 'nmap', 'kakaomap', 'kakaonavi'];
  if (plist.includes('<key>LSApplicationQueriesSchemes</key>')) {
    for (const scheme of schemes) {
      if (!plist.includes(`<string>${scheme}</string>`)) {
        plist = plist.replace(
          /(<key>LSApplicationQueriesSchemes<\/key>\s*<array>)/,
          `$1\n\t\t<string>${scheme}</string>`,
        );
      }
    }
  } else {
    const schemeItems = schemes.map((s) => `\t\t<string>${s}</string>`).join('\n');
    plist = ensureXmlKeyBlock(
      plist,
      'LSApplicationQueriesSchemes',
      `<array>\n${schemeItems}\n\t</array>`,
    );
  }

  plist = ensureXmlKeyBlock(
    plist,
    'CFBundleURLTypes',
    `<array>\n\t\t<dict>\n\t\t\t<key>CFBundleTypeRole</key>\n\t\t\t<string>Editor</string>\n\t\t\t<key>CFBundleURLName</key>\n\t\t\t<string>com.navivote.app</string>\n\t\t\t<key>CFBundleURLSchemes</key>\n\t\t\t<array>\n\t\t\t\t<string>navivote</string>\n\t\t\t</array>\n\t\t</dict>\n\t</array>`,
  );

  plist = ensureXmlKeyBlock(plist, 'NSSupportsLiveActivities', '<true/>');
  plist = ensureXmlKeyBlock(plist, 'NSSupportsLiveActivitiesFrequentUpdates', '<true/>');
  plist = ensureXmlKeyBlock(
    plist,
    'UIBackgroundModes',
    '<array>\n\t\t<string>location</string>\n\t\t<string>audio</string>\n\t</array>',
  );
  plist = ensureXmlKeyBlock(
    plist,
    'NSLocationWhenInUseUsageDescription',
    '<string>실시간 주행 위치 기반 3사 경로 다수결 안내를 위해 위치 권한이 필요합니다.</string>',
  );
  plist = ensureXmlKeyBlock(
    plist,
    'NSLocationAlwaysAndWhenInUseUsageDescription',
    '<string>주행 중 백그라운드 안내 및 라이브 액티비티 갱신을 위해 위치 권한이 필요합니다.</string>',
  );

  fs.writeFileSync(plistPath, plist, 'utf8');
  console.log(
    '[cap-sync-native] Patched iOS Info.plist with nav schemes, Live Activities, background location/audio, and GPS descriptions.',
  );
  return true;
}

function patchIosAppIcon() {
  const iconSrc = path.join(webRoot, 'public', 'ios-app-icon-1024.png');
  const iconDst = path.join(
    webRoot,
    'ios',
    'App',
    'App',
    'Assets.xcassets',
    'AppIcon.appiconset',
    'AppIcon-512@2x.png',
  );
  if (!fs.existsSync(iconSrc) || !fs.existsSync(path.dirname(iconDst))) {
    return false;
  }
  fs.copyFileSync(iconSrc, iconDst);
  console.log('[cap-sync-native] Injected custom 1024x1024 opaque NaviVote iOS AppIcon.');
  return true;
}

function patchAndroidManifest() {
  const manifestPath = path.join(webRoot, 'android', 'app', 'src', 'main', 'AndroidManifest.xml');
  if (!fs.existsSync(manifestPath)) {
    return false;
  }

  let manifest = fs.readFileSync(manifestPath, 'utf8');
  const requiredPermissions = [
    'android.permission.ACCESS_COARSE_LOCATION',
    'android.permission.ACCESS_FINE_LOCATION',
  ];

  for (const perm of requiredPermissions) {
    if (!manifest.includes(perm)) {
      manifest = manifest.replace(
        '</manifest>',
        `    <uses-permission android:name="${perm}" />\n</manifest>`,
      );
    }
  }

  fs.writeFileSync(manifestPath, manifest, 'utf8');
  console.log('[cap-sync-native] Verified AndroidManifest.xml location permissions.');
  return true;
}

function patchAndroidBuildGradle() {
  const gradlePath = path.join(webRoot, 'android', 'app', 'build.gradle');
  if (!fs.existsSync(gradlePath)) {
    return false;
  }

  let gradle = fs.readFileSync(gradlePath, 'utf8');

  // 1. Pin targetSdk = 35 (Android 15 GA) for broad Galaxy One UI compatibility while keeping compileSdk = 37
  if (!gradle.includes('targetSdk 35') && !gradle.includes('targetSdkVersion 35')) {
    gradle = gradle.replace(
      /(minSdkVersion\s+[^\n]+\n)/,
      '$1        targetSdk 35\n',
    );
  }

  // 2. Dynamic versionCode from ANDROID_VERSION_CODE (CI github.run_number) so updates never downgrade
  gradle = gradle.replace(
    /versionCode\s+1\b/,
    'versionCode (System.getenv("ANDROID_VERSION_CODE") ? Integer.parseInt(System.getenv("ANDROID_VERSION_CODE")) : 1)',
  );

  // 3. Inject v1+v2+v3 signingConfigs (debug + env-driven release) and disable R8 minify so Capacitor plugins stay intact
  if (!gradle.includes('// NAVIVOTE_SIGNING_CONFIG')) {
    const signingAndBuildTypes = `    // NAVIVOTE_SIGNING_CONFIG
    signingConfigs {
        debug {
            enableV1Signing true
            enableV2Signing true
            enableV3Signing true
        }
        release {
            if (System.getenv("ANDROID_KEYSTORE_PATH")) {
                storeFile file(System.getenv("ANDROID_KEYSTORE_PATH"))
                storePassword System.getenv("ANDROID_KEYSTORE_PASSWORD")
                keyAlias System.getenv("ANDROID_KEY_ALIAS")
                keyPassword System.getenv("ANDROID_KEY_PASSWORD")
            }
            enableV1Signing true
            enableV2Signing true
            enableV3Signing true
        }
    }
    buildTypes {
        debug {
            signingConfig signingConfigs.debug
        }
        release {
            minifyEnabled false
            proguardFiles getDefaultProguardFile('proguard-android-optimize.txt'), 'proguard-rules.pro'
            if (System.getenv("ANDROID_KEYSTORE_PATH")) {
                signingConfig signingConfigs.release
            }
        }
    }`;

    const buildTypesRe = /\s*buildTypes\s*\{[\s\S]*?\n\s{4}\}/;
    if (!buildTypesRe.test(gradle)) {
      throw new Error('Could not locate buildTypes block in android/app/build.gradle');
    }
    gradle = gradle.replace(buildTypesRe, `\n${signingAndBuildTypes}`);
  }

  fs.writeFileSync(gradlePath, gradle, 'utf8');
  console.log('[cap-sync-native] Patched android/app/build.gradle (targetSdk 35, dynamic versionCode, v1+v2+v3 signing, release minifyEnabled=false).');
  return true;
}

function patchAndroidLauncherIcons() {
  const resDir = path.join(webRoot, 'android', 'app', 'src', 'main', 'res');
  if (!fs.existsSync(resDir)) {
    return false;
  }

  const drawableDir = path.join(resDir, 'drawable');
  const anydpiDir = path.join(resDir, 'mipmap-anydpi-v26');
  const valuesDir = path.join(resDir, 'values');
  fs.mkdirSync(drawableDir, { recursive: true });
  fs.mkdirSync(anydpiDir, { recursive: true });
  fs.mkdirSync(valuesDir, { recursive: true });

  // Remove higher-specificity template foreground so our drawable/ic_launcher_foreground.xml always wins on API 24+
  const legacyV24Foreground = path.join(resDir, 'drawable-v24', 'ic_launcher_foreground.xml');
  if (fs.existsSync(legacyV24Foreground)) {
    fs.unlinkSync(legacyV24Foreground);
  }

  const bgColorXml = `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <color name="ic_launcher_background">#0B1222</color>
</resources>
`;
  fs.writeFileSync(path.join(valuesDir, 'ic_launcher_background.xml'), bgColorXml, 'utf8');

  const bgDrawableXml = `<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="108dp"
    android:height="108dp"
    android:viewportWidth="108"
    android:viewportHeight="108">
    <path
        android:fillColor="#0B1222"
        android:pathData="M0,0h108v108h-108z" />
    <path
        android:fillColor="#132240"
        android:pathData="M54,10a44,44 0 1,0 0,88a44,44 0 1,0 0,-88z" />
</vector>
`;
  fs.writeFileSync(path.join(drawableDir, 'ic_launcher_background.xml'), bgDrawableXml, 'utf8');

  // Navigation arrow + 3-provider consensus dots (TMAP blue, Naver green, Kakao amber) inside 66x66 safe zone
  const fgDrawableXml = `<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="108dp"
    android:height="108dp"
    android:viewportWidth="108"
    android:viewportHeight="108">
    <path
        android:fillColor="#38BDF8"
        android:pathData="M54,24 L74,69 L54,59 L34,69 Z" />
    <path
        android:fillColor="#FFFFFF"
        android:pathData="M54,28 L54,56 L38,64 Z" />
    <path
        android:fillColor="#3B82F6"
        android:pathData="M41,76m-4,0a4,4 0 1,1 8,0a4,4 0 1,1 -8,0" />
    <path
        android:fillColor="#22C55E"
        android:pathData="M54,76m-4,0a4,4 0 1,1 8,0a4,4 0 1,1 -8,0" />
    <path
        android:fillColor="#F59E0B"
        android:pathData="M67,76m-4,0a4,4 0 1,1 8,0a4,4 0 1,1 -8,0" />
</vector>
`;
  fs.writeFileSync(path.join(drawableDir, 'ic_launcher_foreground.xml'), fgDrawableXml, 'utf8');

  const adaptiveXml = `<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@drawable/ic_launcher_background" />
    <foreground android:drawable="@drawable/ic_launcher_foreground" />
</adaptive-icon>
`;
  fs.writeFileSync(path.join(anydpiDir, 'ic_launcher.xml'), adaptiveXml, 'utf8');
  fs.writeFileSync(path.join(anydpiDir, 'ic_launcher_round.xml'), adaptiveXml, 'utf8');

  console.log('[cap-sync-native] Injected custom NaviVote Android Adaptive Launcher Icon.');
  return true;
}

function main() {
  const argv = process.argv.slice(2);
  const ensurePlatforms = parseEnsurePlatforms(argv);
  const skipIosExtensions = argv.includes('--skip-ios-extensions');
  for (const platform of ensurePlatforms) {
    const dir = path.join(webRoot, platform);
    if (!fs.existsSync(dir)) {
      console.log(`[cap-sync-native] Adding Capacitor platform: ${platform}`);
      runCap(['add', platform]);
    } else {
      console.log(`[cap-sync-native] Syncing existing Capacitor platform: ${platform}`);
      runCap(['sync', platform]);
    }
  }

  const iosPatched = patchIosInfoPlist();
  const iosIconPatched = patchIosAppIcon();
  const iosExtPatched = skipIosExtensions
    ? false
    : patchIosLiveActivityExtension().patched;
  const androidManifestPatched = patchAndroidManifest();
  const androidGradlePatched = patchAndroidBuildGradle();
  const androidIconsPatched = patchAndroidLauncherIcons();

  if (
    !iosPatched &&
    !iosIconPatched &&
    !iosExtPatched &&
    !androidManifestPatched &&
    !androidGradlePatched &&
    !androidIconsPatched
  ) {
    console.log('[cap-sync-native] No ios/ or android/ project directory found yet; skipped native patching.');
  }
}

main();
