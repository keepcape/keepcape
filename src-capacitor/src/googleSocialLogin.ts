import { Capacitor } from '@capacitor/core'
import { SocialLogin } from '@capgo/capacitor-social-login'

type GoogleLoginMode = 'online' | 'offline'

export type GoogleSocialLoginSettings = {
  googleWebClientId?: string
  googleIOSClientId?: string
  googleIOSServerClientId?: string
  appleClientId?: string
  appleRedirectUrl?: string
}

let ready = false
let mode: GoogleLoginMode | undefined

/** The native Google plugin keeps one mode for the process. Both consent flows share it. */
export const ensureGoogleSocialLogin = async (settings: GoogleSocialLoginSettings, next: GoogleLoginMode) => {
  if (ready && mode === next) {
    return
  }
  const isIos = Capacitor.getPlatform() === 'ios'
  const webClientId = settings.googleWebClientId ?? ''
  await SocialLogin.initialize({
    apple: {
      clientId: settings.appleClientId ?? '',
      redirectUrl: isIos ? '' : (settings.appleRedirectUrl ?? ''),
    },
    google: {
      webClientId,
      iOSClientId: settings.googleIOSClientId ?? '',
      iOSServerClientId: settings.googleIOSServerClientId?.trim() || webClientId,
      mode: next,
    },
  })
  mode = next
  ready = true
}

export const resetGoogleSocialLogin = () => {
  ready = false
  mode = undefined
}
