const { withXcodeProject } = require('@expo/config-plugins');
const fs = require('fs');
const path = require('path');

const SOURCE_FILE = 'PDFRasterizer.m';

/**
 * Config Plugin que añade el módulo nativo PDFRasterizer al proyecto iOS.
 * Se ejecuta durante `npx expo prebuild` y sobrevive a `--clean` porque
 * los fuentes viven en plugins/ios-src/, fuera del directorio ios/ que
 * prebuild borra y regenera.
 */
module.exports = function withPDFRasterizer(config) {
  return withXcodeProject(config, (config) => {
    const project = config.modResults;
    const appName = config.modRequest.projectName;
    const platformRoot = config.modRequest.platformProjectRoot;

    // 1. Copiar el .m al directorio del target de la app
    const src = path.join(__dirname, 'ios-src', SOURCE_FILE);
    const destDir = path.join(platformRoot, appName);
    fs.copyFileSync(src, path.join(destDir, SOURCE_FILE));

    // 2. Encontrar el UUID del grupo del app (e.g. "MP210Printer")
    //    Sin él, addSourceFile llama a addPluginFile → busca grupo "Plugins" → falla
    const groupKey = project.findPBXGroupKey({ name: appName });
    if (!groupKey) {
      throw new Error(`withPDFRasterizer: no se encontró el grupo "${appName}" en el proyecto Xcode`);
    }

    const targetUuid = project.getFirstTarget().uuid;

    // addSourceFile(path, opt, group):
    //   - con group → usa addFile (correcto para .m normales)
    //   - sin group → usa addPluginFile → falla en proyectos Expo
    project.addSourceFile(
      `${appName}/${SOURCE_FILE}`,
      { target: targetUuid },
      groupKey
    );

    return config;
  });
};
