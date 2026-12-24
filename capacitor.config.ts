import type { CapacitorConfig } from '@capacitor/cli'

const config: CapacitorConfig = {
  appId: 'com.cashwarden.app',
  appName: 'CashWarden',
  webDir: 'dist',
  backgroundColor: '#14452F',
  android: {
    backgroundColor: '#14452F',
  },
  plugins: {
    LocalNotifications: {
      smallIcon: 'ic_stat_icon_config_sample',
      iconColor: '#C8A24A',
    },
  },
}

export default config
