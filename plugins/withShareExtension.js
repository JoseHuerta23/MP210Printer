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
        const objects  = project.hash.project.objects;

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
                CODE_SIGN_ENTITLEMENTS: `"${SHARE_EXT_NAME}/${SHARE_EXT_NAME}.entitlements"`,
                IPHONEOS_DEPLOYMENT_TARGET: '"16.4"',
            }
        );

        // ── Build settings del app principal (entitlements) ─────────────────
        const mainConfigListUuid = project.getFirstTarget().firstTarget.buildConfigurationList;
        setTargetBuildSettings(
            project,
            mainConfigListUuid,
            { CODE_SIGN_ENTITLEMENTS: `"${appName}/${appName}.entitlements"` }
        );

        // ── Agregar ShareViewController.swift al Sources del extTarget ───────
        //
        // addTarget() ya crea el PBXSourcesBuildPhase vacío para la extensión.
        // Lo buscamos en buildPhases del target recién creado, que contiene el
        // UUID real de ese phase. Luego inyectamos PBXFileReference + PBXBuildFile.

        const extNativeTarget = extTarget.pbxNativeTarget;

        // Encontrar el UUID del Sources phase de la extensión
        let sourcesBuildPhaseUUID = null;
        for (const phaseRef of (extNativeTarget.buildPhases || [])) {
            const uuid = phaseRef.value;
            if (objects.PBXSourcesBuildPhase && objects.PBXSourcesBuildPhase[uuid]) {
                sourcesBuildPhaseUUID = uuid;
                break;
            }
        }

        if (!sourcesBuildPhaseUUID) {
            console.error('[withShareExtension] ⚠️  No se encontró PBXSourcesBuildPhase para', SHARE_EXT_NAME);
            return cfg;
        }

        // Generar UUIDs para el file reference y el build file
        const fileRefUUID   = project.generateUuid();
        const buildFileUUID = project.generateUuid();

        // PBXFileReference — apunta a ShareViewController.swift (relativo al grupo)
        objects.PBXFileReference = objects.PBXFileReference || {};
        objects.PBXFileReference[fileRefUUID] = {
            isa:               'PBXFileReference',
            lastKnownFileType: 'sourcecode.swift',
            name:              '"ShareViewController.swift"',
            path:              '"ShareViewController.swift"',
            sourceTree:        '"<group>"',
        };
        objects.PBXFileReference[`${fileRefUUID}_comment`] = 'ShareViewController.swift';

        // PBXBuildFile — enlaza el file reference con la fase de compilación
        objects.PBXBuildFile = objects.PBXBuildFile || {};
        objects.PBXBuildFile[buildFileUUID] = {
            isa:              'PBXBuildFile',
            fileRef:          fileRefUUID,
            fileRef_comment:  'ShareViewController.swift',
        };
        objects.PBXBuildFile[`${buildFileUUID}_comment`] = 'ShareViewController.swift in Sources';

        // Añadir el build file al Sources phase de la extensión
        const sourcesPhase = objects.PBXSourcesBuildPhase[sourcesBuildPhaseUUID];
        sourcesPhase.files = sourcesPhase.files || [];
        sourcesPhase.files.push({
            value:   buildFileUUID,
            comment: 'ShareViewController.swift in Sources',
        });

        // Añadir el file reference al PBXGroup del target de la extensión
        // (para que Xcode muestre el archivo en el navigator)
        const extGroupKey = project.findPBXGroupKey({ name: SHARE_EXT_NAME })
            || project.findPBXGroupKey({ path: SHARE_EXT_NAME });

        if (extGroupKey && objects.PBXGroup && objects.PBXGroup[extGroupKey]) {
            const children = objects.PBXGroup[extGroupKey].children || [];
            const alreadyAdded = children.some(c => c.value === fileRefUUID);
            if (!alreadyAdded) {
                children.push({ value: fileRefUUID, comment: 'ShareViewController.swift' });
                objects.PBXGroup[extGroupKey].children = children;
            }
        }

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
    <string>1.0</string>
    <key>CFBundleVersion</key>
    <string>1</string>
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
