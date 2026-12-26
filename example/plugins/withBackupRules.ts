import {
  AndroidConfig,
  withAndroidManifest,
  withDangerousMod,
  type ConfigPlugin,
  type ExportedConfigWithProps,
} from 'expo/config-plugins';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

// Android stops backing up an app that holds more than 25 MB. The teaching photos would get there
// after some fifty products and take the price list and the sales out of the backup with them.
const WITHOUT_TEACHING_PHOTOS: string = '<exclude domain="file" path="teaching-photos/" />';

const RULES: Readonly<Record<string, string>> = {
  // Android 11 and older.
  'backup_rules.xml': `<?xml version="1.0" encoding="utf-8"?>
<full-backup-content>
  ${WITHOUT_TEACHING_PHOTOS}
</full-backup-content>
`,
  'data_extraction_rules.xml': `<?xml version="1.0" encoding="utf-8"?>
<data-extraction-rules>
  <cloud-backup>
    ${WITHOUT_TEACHING_PHOTOS}
  </cloud-backup>
</data-extraction-rules>
`,
};

const withRuleFiles: ConfigPlugin = (config) =>
  withDangerousMod(config, [
    'android',
    async (android): Promise<ExportedConfigWithProps<unknown>> => {
      const folder: string = join(android.modRequest.platformProjectRoot, 'app/src/main/res/xml');
      await mkdir(folder, { recursive: true });
      for (const [name, rules] of Object.entries(RULES)) {
        await writeFile(join(folder, name), rules);
      }
      return android;
    },
  ]);

const withBackupRules: ConfigPlugin = (config) =>
  withRuleFiles(
    withAndroidManifest(config, (android) => {
      const { $: application } = AndroidConfig.Manifest.getMainApplicationOrThrow(
        android.modResults,
      );
      application['android:fullBackupContent'] = '@xml/backup_rules';
      application['android:dataExtractionRules'] = '@xml/data_extraction_rules';
      return android;
    }),
  );

export { withBackupRules as default };
