import { getDefaultConfig } from 'expo/metro-config';
import path from 'node:path';

const config = getDefaultConfig(import.meta.dirname);

// The library lies outside this project, so Metro would not see it change.
config.watchFolders.push(path.resolve(import.meta.dirname, '../src'));

export { config as default };
