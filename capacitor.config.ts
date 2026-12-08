import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.dekubi.offlinereviewer',
  appName: 'Offline Reviewer',
  webDir: 'dist',
  android: {
    allowMixedContent: true,
  },
};

export default config;
