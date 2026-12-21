const { withDangerousMod } = require('@expo/config-plugins');
const fs = require('fs');
const path = require('path');

module.exports = function withResourceBundleSigning(config) {
  return withDangerousMod(config, [
    'ios',
    (config) => {
      const podfilePath = path.join(config.modRequest.platformProjectRoot, 'Podfile');
      let podfile = fs.readFileSync(podfilePath, 'utf8');

      const fix = [
        '  installer.pods_project.targets.each do |target|',
        '    target.build_configurations.each do |config|',
        "      config.build_settings['CODE_SIGNING_ALLOWED'] = 'NO'",
        "      config.build_settings['CODE_SIGNING_REQUIRED'] = 'NO'",
        '    end',
        '  end',
      ].join('\n');

      if (!podfile.includes("CODE_SIGNING_ALLOWED")) {
        podfile = podfile.replace(
          /post_install do \|installer\|/,
          'post_install do |installer|\n' + fix
        );
        fs.writeFileSync(podfilePath, podfile);
      }

      return config;
    },
  ]);
};
