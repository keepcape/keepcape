import type { CapacitorConfig } from '@capacitor/cli'
import { SystemBarsStyle } from '@capacitor-community/safe-area'

const config: CapacitorConfig = {
  appId: 'com.keepcape.reader',
  appName: 'Keepcape',
  webDir: 'dist',
  plugins: {
    SplashScreen: {
      launchShowDuration: 0,
    },
    SafeArea: {
      statusBarStyle: SystemBarsStyle.Default,
      navigationBarStyle: SystemBarsStyle.Default,
      detectViewportFitCoverChanges: true,
      initialViewportFitCover: true,
    },
    StatusBar: {
      overlaysWebView: true,
    },
    SystemBars: {
      insetsHandling: 'disable',
    },
    SocialLogin: {
      providers: {
        google: true,
        facebook: false,
        apple: true,
        twitter: false,
      },
    },
  },
  android: {},
  server: {
    iosScheme: 'keepcape',
  },
}

export default config
