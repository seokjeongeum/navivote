import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const defaultWebRoot = path.resolve(__dirname, '..');
const defaultRepoRoot = path.resolve(defaultWebRoot, '../..');

const EXT_NAME = 'NaviVoteLiveActivityExtension';
const IDS = {
  appexFileRef: 'AA1500000000000000000001',
  bundleSwiftRef: 'AA1500000000000000000002',
  widgetSwiftRef: 'AA1500000000000000000003',
  infoPlistRef: 'AA1500000000000000000004',
  extGroup: 'AA1500000000000000000005',
  bundleSwiftBuild: 'AA1500000000000000000006',
  widgetSwiftBuild: 'AA1500000000000000000007',
  widgetDepsProd: 'AA1500000000000000000008',
  widgetDepsBuild: 'AA1500000000000000000009',
  embedAppexBuild: 'AA1500000000000000000010',
  extSourcesPhase: 'AA1500000000000000000011',
  extFrameworksPhase: 'AA1500000000000000000012',
  extResourcesPhase: 'AA1500000000000000000013',
  embedPhase: 'AA1500000000000000000014',
  extTarget: 'AA1500000000000000000015',
  extDebugConfig: 'AA1500000000000000000016',
  extReleaseConfig: 'AA1500000000000000000017',
  extConfigList: 'AA1500000000000000000018',
  containerProxy: 'AA1500000000000000000019',
  targetDependency: 'AA1500000000000000000020',
};

function insertBeforeEndMarker(content, sectionName, snippet) {
  const marker = `/* End ${sectionName} section */`;
  const idx = content.indexOf(marker);
  if (idx === -1) {
    throw new Error(`Missing pbxproj marker: ${marker}`);
  }
  return content.slice(0, idx) + snippet + content.slice(idx);
}

function ensureSection(content, sectionName, afterSectionName, body) {
  const endMarker = `/* End ${sectionName} section */`;
  if (content.includes(endMarker)) {
    return insertBeforeEndMarker(content, sectionName, body);
  }
  const anchor = `/* End ${afterSectionName} section */`;
  const idx = content.indexOf(anchor);
  if (idx === -1) {
    throw new Error(`Missing anchor section: ${anchor}`);
  }
  const insertAt = idx + anchor.length;
  const block = `\n\n/* Begin ${sectionName} section */\n${body}/* End ${sectionName} section */`;
  return content.slice(0, insertAt) + block + content.slice(insertAt);
}

function patchCapAppSpmPackageSwift(iosAppDir) {
  const spmDir = path.join(iosAppDir, 'CapApp-SPM');
  const pkgPath = path.join(spmDir, 'Package.swift');
  if (!fs.existsSync(pkgPath)) {
    throw new Error(`CapApp-SPM/Package.swift not found at ${pkgPath}`);
  }

  // Create thin Swift re-export source so NaviVoteWidgetDeps links ONLY NaviVoteActivityShared (no Capacitor/UIKit)
  const depSourceDir = path.join(spmDir, 'Sources', 'NaviVoteWidgetDeps');
  fs.mkdirSync(depSourceDir, { recursive: true });
  fs.writeFileSync(
    path.join(depSourceDir, 'Exports.swift'),
    `@_exported import NaviVoteActivityShared\n`,
    'utf8',
  );

  let pkg = fs.readFileSync(pkgPath, 'utf8');
  if (pkg.includes('name: "NaviVoteWidgetDeps"')) {
    return false;
  }

  // Discover exact package identity Capacitor wrote for @navivote/native-bridge
  const bridgePkgMatch = pkg.match(
    /\.product\(\s*name:\s*"NavivoteNativeBridge"\s*,\s*package:\s*"([^"]+)"/,
  );
  const bridgePkgName = bridgePkgMatch ? bridgePkgMatch[1] : 'NavivoteNativeBridge';

  // Ensure platforms minimum is .v16 (already .v16 in Capacitor 9)
  // Add NaviVoteWidgetDeps library product right after CapApp-SPM library product
  const productRe = /(\.library\(\s*name:\s*"CapApp-SPM",\s*targets:\s*\["CapApp-SPM"\]\s*\))/;
  if (!productRe.test(pkg)) {
    throw new Error('Could not locate CapApp-SPM .library product in CapApp-SPM/Package.swift');
  }
  pkg = pkg.replace(
    productRe,
    `$1,\n        .library(\n            name: "NaviVoteWidgetDeps",\n            targets: ["NaviVoteWidgetDeps"])`,
  );

  // Add NaviVoteWidgetDeps target right before the final closing of targets: [ ... ]
  const targetsEndRe = /(\n\s*\)\s*\n\s*\]\s*\n\))/;
  if (!targetsEndRe.test(pkg)) {
    throw new Error('Could not locate targets array closing in CapApp-SPM/Package.swift');
  }
  pkg = pkg.replace(
    targetsEndRe,
    `,\n        .target(\n            name: "NaviVoteWidgetDeps",\n            dependencies: [\n                .product(name: "NaviVoteActivityShared", package: "${bridgePkgName}")\n            ]\n        )\n    ]\n)`,
  );

  fs.writeFileSync(pkgPath, pkg, 'utf8');
  return true;
}

function patchPbxproj(iosAppDir, buildNumber) {
  const pbxPath = path.join(iosAppDir, 'App.xcodeproj', 'project.pbxproj');
  if (!fs.existsSync(pbxPath)) {
    throw new Error(`project.pbxproj not found at ${pbxPath}`);
  }

  let pbx = fs.readFileSync(pbxPath, 'utf8');

  // Always bump IPHONEOS_DEPLOYMENT_TARGET to 16.2 (matches ActivityKit Widget Extension) and build number
  pbx = pbx.replace(/IPHONEOS_DEPLOYMENT_TARGET = 16\.0;/g, 'IPHONEOS_DEPLOYMENT_TARGET = 16.2;');
  if (buildNumber) {
    pbx = pbx.replace(/CURRENT_PROJECT_VERSION = [^;]+;/g, `CURRENT_PROJECT_VERSION = ${buildNumber};`);
  }

  if (pbx.includes(IDS.extTarget)) {
    fs.writeFileSync(pbxPath, pbx, 'utf8');
    return false;
  }

  // Extract dynamic UUIDs from generated Capacitor 9 project.pbxproj
  const projectUuid =
    pbx.match(/rootObject = ([A-F0-9]{24}) \/\* Project object \*\//)?.[1] ??
    '504EC2FC1FED79650016851F';
  const appTargetUuid =
    pbx.match(/([A-F0-9]{24}) \/\* App \*\/ = \{\s*isa = PBXNativeTarget;/)?.[1] ??
    '504EC3031FED79650016851F';
  const mainGroupUuid =
    pbx.match(/mainGroup = ([A-F0-9]{24});/)?.[1] ?? '504EC2FB1FED79650016851F';
  const productsGroupUuid =
    pbx.match(/productRefGroup = ([A-F0-9]{24}) \/\* Products \*\//)?.[1] ??
    '504EC3051FED79650016851F';
  const capSpmRefUuid =
    pbx.match(/([A-F0-9]{24}) \/\* XCLocalSwiftPackageReference "CapApp-SPM" \*\//)?.[1] ??
    'D4C12C0A2AAA248700AAC8A2';
  const appBundleId =
    pbx.match(/PRODUCT_BUNDLE_IDENTIFIER = ([^;]+);/)?.[1]?.trim() ?? 'com.navivote.app';
  const extBundleId = `${appBundleId.replace(/^"|"$/g, '')}.LiveActivity`;
  const effectiveBuild = buildNumber || '1';

  // 1. PBXBuildFile entries
  pbx = insertBeforeEndMarker(
    pbx,
    'PBXBuildFile',
    `\t\t${IDS.bundleSwiftBuild} /* NaviVoteLiveActivityBundle.swift in Sources */ = {isa = PBXBuildFile; fileRef = ${IDS.bundleSwiftRef} /* NaviVoteLiveActivityBundle.swift */; };\n` +
      `\t\t${IDS.widgetSwiftBuild} /* NaviVoteLiveActivityWidget.swift in Sources */ = {isa = PBXBuildFile; fileRef = ${IDS.widgetSwiftRef} /* NaviVoteLiveActivityWidget.swift */; };\n` +
      `\t\t${IDS.widgetDepsBuild} /* NaviVoteWidgetDeps in Frameworks */ = {isa = PBXBuildFile; productRef = ${IDS.widgetDepsProd} /* NaviVoteWidgetDeps */; };\n` +
      `\t\t${IDS.embedAppexBuild} /* ${EXT_NAME}.appex in Embed Foundation Extensions */ = {isa = PBXBuildFile; fileRef = ${IDS.appexFileRef} /* ${EXT_NAME}.appex */; settings = {ATTRIBUTES = (RemoveHeadersOnCopy, ); }; };\n`,
  );

  // 2. PBXContainerItemProxy & PBXCopyFilesBuildPhase sections
  pbx = ensureSection(
    pbx,
    'PBXContainerItemProxy',
    'PBXBuildFile',
    `\t\t${IDS.containerProxy} /* PBXContainerItemProxy */ = {\n` +
      `\t\t\tisa = PBXContainerItemProxy;\n` +
      `\t\t\tcontainerPortal = ${projectUuid} /* Project object */;\n` +
      `\t\t\tproxyType = 1;\n` +
      `\t\t\tremoteGlobalIDString = ${IDS.extTarget};\n` +
      `\t\t\tremoteInfo = ${EXT_NAME};\n` +
      `\t\t};\n`,
  );
  pbx = ensureSection(
    pbx,
    'PBXCopyFilesBuildPhase',
    'PBXContainerItemProxy',
    `\t\t${IDS.embedPhase} /* Embed Foundation Extensions */ = {\n` +
      `\t\t\tisa = PBXCopyFilesBuildPhase;\n` +
      `\t\t\tbuildActionMask = 2147483647;\n` +
      `\t\t\tdstPath = "";\n` +
      `\t\t\tdstSubfolderSpec = 13;\n` +
      `\t\t\tfiles = (\n` +
      `\t\t\t\t${IDS.embedAppexBuild} /* ${EXT_NAME}.appex in Embed Foundation Extensions */,\n` +
      `\t\t\t);\n` +
      `\t\t\tname = "Embed Foundation Extensions";\n` +
      `\t\t\trunOnlyForDeploymentPostprocessing = 0;\n` +
      `\t\t};\n`,
  );

  // 3. PBXFileReference entries
  pbx = insertBeforeEndMarker(
    pbx,
    'PBXFileReference',
    `\t\t${IDS.appexFileRef} /* ${EXT_NAME}.appex */ = {isa = PBXFileReference; explicitFileType = "wrapper.app-extension"; includeInIndex = 0; path = ${EXT_NAME}.appex; sourceTree = BUILT_PRODUCTS_DIR; };\n` +
      `\t\t${IDS.bundleSwiftRef} /* NaviVoteLiveActivityBundle.swift */ = {isa = PBXFileReference; lastKnownFileType = sourcecode.swift; path = NaviVoteLiveActivityBundle.swift; sourceTree = "<group>"; };\n` +
      `\t\t${IDS.widgetSwiftRef} /* NaviVoteLiveActivityWidget.swift */ = {isa = PBXFileReference; lastKnownFileType = sourcecode.swift; path = NaviVoteLiveActivityWidget.swift; sourceTree = "<group>"; };\n` +
      `\t\t${IDS.infoPlistRef} /* Info.plist */ = {isa = PBXFileReference; lastKnownFileType = text.plist.xml; path = Info.plist; sourceTree = "<group>"; };\n`,
  );

  // 4. PBXFrameworksBuildPhase for extension
  pbx = insertBeforeEndMarker(
    pbx,
    'PBXFrameworksBuildPhase',
    `\t\t${IDS.extFrameworksPhase} /* Frameworks */ = {\n` +
      `\t\t\tisa = PBXFrameworksBuildPhase;\n` +
      `\t\t\tbuildActionMask = 2147483647;\n` +
      `\t\t\tfiles = (\n` +
      `\t\t\t\t${IDS.widgetDepsBuild} /* NaviVoteWidgetDeps in Frameworks */,\n` +
      `\t\t\t);\n` +
      `\t\t\trunOnlyForDeploymentPostprocessing = 0;\n` +
      `\t\t};\n`,
  );

  // 5. PBXGroup updates (mainGroup, Products group, and new extension group)
  const mainGroupRe = new RegExp(`(${mainGroupUuid} = \\{[\\s\\S]*?children = \\()`);
  if (!mainGroupRe.test(pbx)) {
    throw new Error(`Could not locate mainGroup ${mainGroupUuid}`);
  }
  pbx = pbx.replace(mainGroupRe, `$1\n\t\t\t\t${IDS.extGroup} /* ${EXT_NAME} */,`);

  const productsGroupRe = new RegExp(
    `(${productsGroupUuid} /\\* Products \\*/ = \\{[\\s\\S]*?children = \\()`,
  );
  if (!productsGroupRe.test(pbx)) {
    throw new Error(`Could not locate Products group ${productsGroupUuid}`);
  }
  pbx = pbx.replace(
    productsGroupRe,
    `$1\n\t\t\t\t${IDS.appexFileRef} /* ${EXT_NAME}.appex */,`,
  );

  pbx = insertBeforeEndMarker(
    pbx,
    'PBXGroup',
    `\t\t${IDS.extGroup} /* ${EXT_NAME} */ = {\n` +
      `\t\t\tisa = PBXGroup;\n` +
      `\t\t\tchildren = (\n` +
      `\t\t\t\t${IDS.bundleSwiftRef} /* NaviVoteLiveActivityBundle.swift */,\n` +
      `\t\t\t\t${IDS.widgetSwiftRef} /* NaviVoteLiveActivityWidget.swift */,\n` +
      `\t\t\t\t${IDS.infoPlistRef} /* Info.plist */,\n` +
      `\t\t\t);\n` +
      `\t\t\tpath = ${EXT_NAME};\n` +
      `\t\t\tsourceTree = "<group>";\n` +
      `\t\t};\n`,
  );

  // 6. PBXNativeTarget: hook Embed phase + dependency onto App target, and add extension target
  const appTargetRe = new RegExp(
    `(${appTargetUuid} /\\* App \\*/ = \\{[\\s\\S]*?buildPhases = \\([\\s\\S]*?)(\\n\\t\\t\\t\\);[\\s\\S]*?dependencies = \\()([\\s\\S]*?\\n\\t\\t\\t\\);)`,
  );
  if (!appTargetRe.test(pbx)) {
    throw new Error(`Could not patch buildPhases/dependencies on App target ${appTargetUuid}`);
  }
  pbx = pbx.replace(
    appTargetRe,
    `$1\n\t\t\t\t${IDS.embedPhase} /* Embed Foundation Extensions */,$2\n\t\t\t\t${IDS.targetDependency} /* PBXTargetDependency */,$3`,
  );

  pbx = insertBeforeEndMarker(
    pbx,
    'PBXNativeTarget',
    `\t\t${IDS.extTarget} /* ${EXT_NAME} */ = {\n` +
      `\t\t\tisa = PBXNativeTarget;\n` +
      `\t\t\tbuildConfigurationList = ${IDS.extConfigList} /* Build configuration list for PBXNativeTarget "${EXT_NAME}" */;\n` +
      `\t\t\tbuildPhases = (\n` +
      `\t\t\t\t${IDS.extSourcesPhase} /* Sources */,\n` +
      `\t\t\t\t${IDS.extFrameworksPhase} /* Frameworks */,\n` +
      `\t\t\t\t${IDS.extResourcesPhase} /* Resources */,\n` +
      `\t\t\t);\n` +
      `\t\t\tbuildRules = (\n` +
      `\t\t\t);\n` +
      `\t\t\tdependencies = (\n` +
      `\t\t\t);\n` +
      `\t\t\tname = ${EXT_NAME};\n` +
      `\t\t\tpackageProductDependencies = (\n` +
      `\t\t\t\t${IDS.widgetDepsProd} /* NaviVoteWidgetDeps */,\n` +
      `\t\t\t);\n` +
      `\t\t\tproductName = ${EXT_NAME};\n` +
      `\t\t\tproductReference = ${IDS.appexFileRef} /* ${EXT_NAME}.appex */;\n` +
      `\t\t\tproductType = "com.apple.product-type.app-extension";\n` +
      `\t\t};\n`,
  );

  // 7. PBXProject: add extension TargetAttributes and targets entry
  const targetAttrsRe = /(TargetAttributes = \{)/;
  if (!targetAttrsRe.test(pbx)) {
    throw new Error('Could not locate TargetAttributes in PBXProject');
  }
  pbx = pbx.replace(
    targetAttrsRe,
    `$1\n\t\t\t\t\t${IDS.extTarget} = {\n\t\t\t\t\t\tCreatedOnToolsVersion = 16.0;\n\t\t\t\t\t\tProvisioningStyle = Automatic;\n\t\t\t\t\t};`,
  );

  const projectTargetsRe = new RegExp(`(targets = \\(\\s*${appTargetUuid} /\\* App \\*/,)`);
  if (!projectTargetsRe.test(pbx)) {
    throw new Error('Could not locate targets list in PBXProject');
  }
  pbx = pbx.replace(projectTargetsRe, `$1\n\t\t\t\t${IDS.extTarget} /* ${EXT_NAME} */,`);

  // 8. PBXResourcesBuildPhase & PBXSourcesBuildPhase for extension
  pbx = insertBeforeEndMarker(
    pbx,
    'PBXResourcesBuildPhase',
    `\t\t${IDS.extResourcesPhase} /* Resources */ = {\n` +
      `\t\t\tisa = PBXResourcesBuildPhase;\n` +
      `\t\t\tbuildActionMask = 2147483647;\n` +
      `\t\t\tfiles = (\n` +
      `\t\t\t);\n` +
      `\t\t\trunOnlyForDeploymentPostprocessing = 0;\n` +
      `\t\t};\n`,
  );

  pbx = insertBeforeEndMarker(
    pbx,
    'PBXSourcesBuildPhase',
    `\t\t${IDS.extSourcesPhase} /* Sources */ = {\n` +
      `\t\t\tisa = PBXSourcesBuildPhase;\n` +
      `\t\t\tbuildActionMask = 2147483647;\n` +
      `\t\t\tfiles = (\n` +
      `\t\t\t\t${IDS.bundleSwiftBuild} /* NaviVoteLiveActivityBundle.swift in Sources */,\n` +
      `\t\t\t\t${IDS.widgetSwiftBuild} /* NaviVoteLiveActivityWidget.swift in Sources */,\n` +
      `\t\t\t);\n` +
      `\t\t\trunOnlyForDeploymentPostprocessing = 0;\n` +
      `\t\t};\n`,
  );

  // 9. PBXTargetDependency section
  pbx = ensureSection(
    pbx,
    'PBXTargetDependency',
    'PBXSourcesBuildPhase',
    `\t\t${IDS.targetDependency} /* PBXTargetDependency */ = {\n` +
      `\t\t\tisa = PBXTargetDependency;\n` +
      `\t\t\ttarget = ${IDS.extTarget} /* ${EXT_NAME} */;\n` +
      `\t\t\ttargetProxy = ${IDS.containerProxy} /* PBXContainerItemProxy */;\n` +
      `\t\t};\n`,
  );

  // 10. XCBuildConfiguration for extension (Debug & Release, zero Push/AppGroup entitlements for free Apple ID compatibility)
  const sharedExtBuildSettings = (isDebug) =>
    `\t\t\t\tAPPLICATION_EXTENSION_API_ONLY = YES;\n` +
    `\t\t\t\tCLANG_ENABLE_MODULES = YES;\n` +
    `\t\t\t\tCODE_SIGN_STYLE = Automatic;\n` +
    `\t\t\t\tCURRENT_PROJECT_VERSION = ${effectiveBuild};\n` +
    `\t\t\t\tGENERATE_INFOPLIST_FILE = NO;\n` +
    `\t\t\t\tINFOPLIST_FILE = ${EXT_NAME}/Info.plist;\n` +
    `\t\t\t\tIPHONEOS_DEPLOYMENT_TARGET = 16.2;\n` +
    `\t\t\t\tLD_RUNPATH_SEARCH_PATHS = (\n` +
    `\t\t\t\t\t"$(inherited)",\n` +
    `\t\t\t\t\t"@executable_path/Frameworks",\n` +
    `\t\t\t\t\t"@executable_path/../../Frameworks",\n` +
    `\t\t\t\t);\n` +
    `\t\t\t\tMARKETING_VERSION = 1.0;\n` +
    `\t\t\t\tPRODUCT_BUNDLE_IDENTIFIER = ${extBundleId};\n` +
    `\t\t\t\tPRODUCT_NAME = "$(TARGET_NAME)";\n` +
    `\t\t\t\tSKIP_INSTALL = YES;\n` +
    (isDebug ? `\t\t\t\tSWIFT_ACTIVE_COMPILATION_CONDITIONS = DEBUG;\n` : '') +
    `\t\t\t\tSWIFT_EMIT_LOC_STRINGS = YES;\n` +
    `\t\t\t\tSWIFT_VERSION = 5.0;\n` +
    `\t\t\t\tTARGETED_DEVICE_FAMILY = "1,2";\n`;

  pbx = insertBeforeEndMarker(
    pbx,
    'XCBuildConfiguration',
    `\t\t${IDS.extDebugConfig} /* Debug */ = {\n` +
      `\t\t\tisa = XCBuildConfiguration;\n` +
      `\t\t\tbuildSettings = {\n` +
      sharedExtBuildSettings(true) +
      `\t\t\t};\n` +
      `\t\t\tname = Debug;\n` +
      `\t\t};\n` +
      `\t\t${IDS.extReleaseConfig} /* Release */ = {\n` +
      `\t\t\tisa = XCBuildConfiguration;\n` +
      `\t\t\tbuildSettings = {\n` +
      sharedExtBuildSettings(false) +
      `\t\t\t};\n` +
      `\t\t\tname = Release;\n` +
      `\t\t};\n`,
  );

  // 11. XCConfigurationList for extension
  pbx = insertBeforeEndMarker(
    pbx,
    'XCConfigurationList',
    `\t\t${IDS.extConfigList} /* Build configuration list for PBXNativeTarget "${EXT_NAME}" */ = {\n` +
      `\t\t\tisa = XCConfigurationList;\n` +
      `\t\t\tbuildConfigurations = (\n` +
      `\t\t\t\t${IDS.extDebugConfig} /* Debug */,\n` +
      `\t\t\t\t${IDS.extReleaseConfig} /* Release */,\n` +
      `\t\t\t);\n` +
      `\t\t\tdefaultConfigurationIsVisible = 0;\n` +
      `\t\t\tdefaultConfigurationName = Release;\n` +
      `\t\t};\n`,
  );

  // 12. XCSwiftPackageProductDependency for NaviVoteWidgetDeps on existing CapApp-SPM reference
  pbx = insertBeforeEndMarker(
    pbx,
    'XCSwiftPackageProductDependency',
    `\t\t${IDS.widgetDepsProd} /* NaviVoteWidgetDeps */ = {\n` +
      `\t\t\tisa = XCSwiftPackageProductDependency;\n` +
      `\t\t\tpackage = ${capSpmRefUuid} /* XCLocalSwiftPackageReference "CapApp-SPM" */;\n` +
      `\t\t\tproductName = "NaviVoteWidgetDeps";\n` +
      `\t\t};\n`,
  );

  fs.writeFileSync(pbxPath, pbx, 'utf8');
  return true;
}

export function patchIosLiveActivityExtension({
  iosAppDir = path.join(defaultWebRoot, 'ios', 'App'),
  repoRoot = defaultRepoRoot,
  buildNumber = process.env.IOS_BUILD_NUMBER || '',
} = {}) {
  if (!fs.existsSync(path.join(iosAppDir, 'App.xcodeproj', 'project.pbxproj'))) {
    return { patched: false, reason: 'no_ios_project' };
  }

  const extSrcDir = path.join(repoRoot, 'packages', 'native-bridge', 'ios', 'Extensions');
  const extDstDir = path.join(iosAppDir, EXT_NAME);
  fs.mkdirSync(extDstDir, { recursive: true });

  for (const filename of [
    'NaviVoteLiveActivityBundle.swift',
    'NaviVoteLiveActivityWidget.swift',
    'Info.plist',
  ]) {
    const src = path.join(extSrcDir, filename);
    if (!fs.existsSync(src)) {
      throw new Error(`Missing iOS extension source file: ${src}`);
    }
    fs.copyFileSync(src, path.join(extDstDir, filename));
  }

  const spmChanged = patchCapAppSpmPackageSwift(iosAppDir);
  const pbxChanged = patchPbxproj(iosAppDir, buildNumber);

  console.log(
    `[patch-ios-live-activity] Synced ${EXT_NAME} (spmChanged=${spmChanged}, pbxChanged=${pbxChanged}).`,
  );
  return { patched: true, spmChanged, pbxChanged };
}

const isEntrypoint =
  typeof process.argv[1] === 'string' &&
  path.resolve(process.argv[1]) === path.resolve(__filename);

if (isEntrypoint) {
  const customDirArg = process.argv.find((a) => a.startsWith('--ios-app-dir='));
  const iosAppDir = customDirArg
    ? path.resolve(customDirArg.slice('--ios-app-dir='.length))
    : undefined;
  patchIosLiveActivityExtension({ iosAppDir });
}
