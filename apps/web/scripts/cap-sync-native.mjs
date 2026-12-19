import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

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

  plist = ensureXmlKeyBlock(plist, 'NSSupportsLiveActivities', '<true/>');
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
  console.log('[cap-sync-native] Patched iOS Info.plist with nav schemes, Live Activities, and GPS descriptions.');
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

function main() {
  const ensurePlatforms = parseEnsurePlatforms(process.argv.slice(2));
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
  const androidPatched = patchAndroidManifest();

  if (!iosPatched && !androidPatched) {
    console.log('[cap-sync-native] No ios/ or android/ project directory found yet; skipped native patching.');
  }
}

main();
