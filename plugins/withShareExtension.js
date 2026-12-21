const { withXcodeProject, withEntitlementsPlist } = require('@expo/config-plugins');
const fs   = require('fs');
const path = require('path');

const SHARE_EXT_NAME  = 'MP210PrinterShare';
const SHARE_BUNDLE_ID = 'com.josehuerta.mp210printer.share';
const APP_GROUP_ID    = 'group.com.josehuerta.mp210printer';
const SRC_DIR         = path.join(__dirname, 'ios-src');

// ─── helper: aplica build settings a todas las configs de un target ───────────
function setTargetBuildSettings(project, configListUuid, settings) {
    const lists   = project.pbxXCConfigurationList();
    const configs = project.pbxXCBuildConfigurationSection();
    const list    = lists[configListUuid];
    if (!list) return;
    for (const { value: uuid } of list.buildConfigurations) {
        const cfg = configs[uuid];
        if (cfg) Object.assign(cfg.buildSettings, settings);
    }
}

// ─── 1. Entitlements del app principal ───────────────────────────────────────
function withMainAppGroup(config) {
    return withEntitlementsPlist(config, (cfg) => {
        cfg.modResults['com.apple.security.application-groups'] = [APP_GROUP_ID];
        return cfg;
    });
}

// ─── 2. Target Share Extension + archivos ────────────────────────────────────
function withShareExtensionTarget(config) {
    return withXcodeProject(config, (cfg) => {
        const project  = cfg.modResults;
        const appName  = cfg.modRequest.projectName;
        const iosRoot  = cfg.modRequest.platformProjectRoot;

        const extDir     = path.join(iosRoot, SHARE_EXT_NAME);
        const mainAppDir = path.join(iosRoot, appName);
        fs.mkdirSync(extDir, { recursive: true });

        // ── Copiar fuentes al disco ─────────────────────────────────────────
        fs.copyFileSync(path.join(SRC_DIR, 'AppGroupBridge.m'),        path.join(mainAppDir, 'AppGroupBridge.m'));
        fs.copyFileSync(path.join(SRC_DIR, 'ShareViewController.swift'), path.join(extDir,    'ShareViewController.swift'));
        fs.writeFileSync(path.join(extDir, `${SHARE_EXT_NAME}-Info.plist`),   infoPlistXML(SHARE_EXT_NAME));
        fs.writeFileSync(path.join(extDir, `${SHARE_EXT_NAME}.entitlements`), entitlementsXML(APP_GROUP_ID));

        const mainEntPath = path.join(mainAppDir, `${appName}.entitlements`);
        if (!fs.existsSync(mainEntPath)) {
            fs.writeFileSync(mainEntPath, entitlementsXML(APP_GROUP_ID));
        }

        // ── AppGroupBridge.m → target principal ────────────────────────────
        const mainGroupKey = project.findPBXGroupKey({ name: appName });
        project.addSourceFile(
            `${appName}/AppGroupBridge.m`,
            { target: project.getFirstTarget().uuid },
            mainGroupKey
        );

        // ── Crear target Share Extension ────────────────────────────────────
        const extTarget = project.addTarget(
            SHARE_EXT_NAME,
            'app_extension',
            SHARE_EXT_NAME,
            SHARE_BUNDLE_ID
        );

        // ── Build settings de la extensión ──────────────────────────────────
        setTargetBuildSettings(
            project,
            extTarget.pbxNativeTarget.buildConfigurationList,
            {
                SWIFT_VERSION: '"5.0"',
                CODE_SIGN_STYLE: '"Manual"',
                CODE_SIGN_IDENTITY: '"Apple Distribution"',
                CODE_SIGN_ENTITLEMENTS: `"${SHARE_EXT_NAME}/${SHARE_EXT_NAME}.entitlements"`,
                IPHONEOS_DEPLOYMENT_TARGET: '"16.4"',
                MARKETING_VERSION: `"${cfg.version}"`,
                CURRENT_PROJECT_VERSION: '"1"',
                DEVELOPMENT_TEAM: `"${cfg.ios?.appleTeamId || ''}"`,
            }
        );

        // ── Build settings del app principal (entitlements) ─────────────────
        const mainConfigListUuid = project.getFirstTarget().firstTarget.buildConfigurationList;
        setTargetBuildSettings(
            project,
            mainConfigListUuid,
            { CODE_SIGN_ENTITLEMENTS: `"${appName}/${appName}.entitlements"` }
        );

        // ── Agregar Sources build phase al target de la extensión ──────────
        // addTarget('app_extension') deja buildPhases vacío — hay que añadir
        // el Sources phase explícitamente antes de poder compilar Swift.
        project.addBuildPhase([], 'PBXSourcesBuildPhase', 'Sources', extTarget.uuid);

        // ── Crear grupo PBX para los fuentes de la extensión ───────────────
        const extPbxGroup = project.addPbxGroup([], SHARE_EXT_NAME, SHARE_EXT_NAME);

        // Añadir el grupo al navigator del proyecto
        const rootGroupKey = project.getFirstProject().firstProject.mainGroup;
        if (rootGroupKey) {
            project.addToPbxGroup(
                { fileRef: extPbxGroup.uuid, basename: SHARE_EXT_NAME },
                rootGroupKey
            );
        }

        // ── Agregar ShareViewController.swift al Sources del extTarget ───────
        // El grupo ya tiene path=SHARE_EXT_NAME; aquí solo el nombre del archivo.
        project.addSourceFile(
            'ShareViewController.swift',
            { target: extTarget.uuid },
            extPbxGroup.uuid
        );

        return cfg;
    });
}

// ─── Info.plist de la extensión ───────────────────────────────────────────────
function infoPlistXML(extName) {
    return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>CFBundleDevelopmentRegion</key>
    <string>$(DEVELOPMENT_LANGUAGE)</string>
    <key>CFBundleDisplayName</key>
    <string>MP210Printer</string>
    <key>CFBundleExecutable</key>
    <string>$(EXECUTABLE_NAME)</string>
    <key>CFBundleIdentifier</key>
    <string>$(PRODUCT_BUNDLE_IDENTIFIER)</string>
    <key>CFBundleInfoDictionaryVersion</key>
    <string>6.0</string>
    <key>CFBundleName</key>
    <string>$(PRODUCT_NAME)</string>
    <key>CFBundlePackageType</key>
    <string>XPC!</string>
    <key>CFBundleShortVersionString</key>
    <string>$(MARKETING_VERSION)</string>
    <key>CFBundleVersion</key>
    <string>$(CURRENT_PROJECT_VERSION)</string>
    <key>NSExtension</key>
    <dict>
        <key>NSExtensionAttributes</key>
        <dict>
            <key>NSExtensionActivationRule</key>
            <string>SUBQUERY(extensionItems, $extensionItem, SUBQUERY($extensionItem.attachments, $attachment, ANY $attachment.registeredTypeIdentifiers UTI-CONFORMS-TO "com.adobe.pdf").@count == 1).@count == 1</string>
        </dict>
        <key>NSExtensionPointIdentifier</key>
        <string>com.apple.share-services</string>
        <key>NSExtensionPrincipalClass</key>
        <string>$(PRODUCT_MODULE_NAME).ShareViewController</string>
    </dict>
</dict>
</plist>`;
}

// ─── Entitlements (app principal y extensión) ─────────────────────────────────
function entitlementsXML(groupID) {
    return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>com.apple.security.application-groups</key>
    <array>
        <string>${groupID}</string>
    </array>
</dict>
</plist>`;
}

// ─── Export ───────────────────────────────────────────────────────────────────
module.exports = function withShareExtension(config) {
    config = withMainAppGroup(config);
    config = withShareExtensionTarget(config);
    return config;
};
