import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { isNullOrWhiteSpace } from '@foxycape/core/kernal/common/text'
import { ReaderHub } from '@foxycape/core/ReaderHub'
import type { INotifier } from '@foxycape/core/kernal'
import { OfficialAuthorizeParameters, OauthAuthorizeParameters } from '@/account'
import { getHostContext, hasHostContext } from '@/hostContext'
import { useLocale } from '@/i18n'
import { DomNotifier } from '@/notifier/DomNotifier'
import { LoginErrorCode, SmsType } from './types'
import { bindUserSession, isLoggedIn as checkIsLoggedIn, setCurrentUser } from './userQueries'

export const emailPattern = /^(\w)+(\.\w+)*@(\w)+((\.\w{2,3}){1,3})$/

export const isEmail = (value: string) => emailPattern.test(value)

export type OauthLoginPlatform = 'Google' | 'Apple' | 'Weixin'

type VerifyCodeResult = {
  success?: boolean
  message?: string
  data?: { errorCode?: number }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value)

const asVerifyCodeResult = (value: unknown): VerifyCodeResult => {
  if (!isRecord(value)) {
    return {}
  }
  return value as VerifyCodeResult
}

let fallbackNotifier: DomNotifier | undefined

const getNotifier = (): INotifier => {
  const fromReader =
    ReaderHub.getFocusReader()?.notifier ??
    ReaderHub.getActiveReader()?.notifier ??
    ReaderHub.readers[0]?.notifier
  if (fromReader) {
    return fromReader
  }
  if (!fallbackNotifier) {
    fallbackNotifier = new DomNotifier()
  }
  return fallbackNotifier
}

export const useLogin = () => {
  const { t } = useLocale()
  const email = ref('')
  const verifyCode = ref('')
  const countdown = ref(0)
  const isSendingCode = ref(false)
  const isLoggingIn = ref(false)
  let countdownTimer: ReturnType<typeof setInterval> | undefined
  let sendCodeDebounceTimer: ReturnType<typeof setTimeout> | undefined

  const canSendCode = computed(
    () => countdown.value <= 0 && !isSendingCode.value && !isNullOrWhiteSpace(email.value),
  )
  const canLogin = computed(
    () => !isNullOrWhiteSpace(email.value) && !isNullOrWhiteSpace(verifyCode.value),
  )

  const startCountdown = () => {
    countdown.value = 60
    if (countdownTimer) {
      clearInterval(countdownTimer)
    }
    countdownTimer = setInterval(() => {
      countdown.value -= 1
      if (countdown.value <= 0 && countdownTimer) {
        clearInterval(countdownTimer)
        countdownTimer = undefined
      }
    }, 1000)
  }

  const sendCode = async () => {
    if (countdown.value > 0 || isSendingCode.value) {
      return
    }
    const notifier = getNotifier()
    if (isNullOrWhiteSpace(email.value)) {
      notifier.info(t('reader.pleaseEnterEmail', 'Please enter your email'))
      return
    }
    isSendingCode.value = true
    try {
      const result = asVerifyCodeResult(
        await getHostContext().verifyCode.send(email.value, SmsType.Login),
      )
      if (result.success) {
        notifier.success(t('reader.verifyCodeSent', 'Verification code sent'))
        startCountdown()
        return
      }
      if (result.data?.errorCode === LoginErrorCode.InvalidAccountFormat) {
        notifier.error(
          t('share_login_invalid_account_format', 'Please enter a valid phone number or email'),
        )
        return
      }
      notifier.error(result.message ?? t('reader.verifyCodeSendFailed', 'Failed to send verification code'))
    } finally {
      isSendingCode.value = false
    }
  }

  const sendLoginCode = () => {
    if (sendCodeDebounceTimer) {
      clearTimeout(sendCodeDebounceTimer)
    }
    sendCodeDebounceTimer = setTimeout(() => {
      void sendCode()
    }, 300)
  }

  const loginByEmailCode = async () => {
    if (!canLogin.value) {
      return false
    }
    if (!isEmail(email.value)) {
      getNotifier().info(t('reader.invalidEmail', 'Invalid email format'))
      return false
    }
    isLoggingIn.value = true
    try {
      let ok = false
      await getHostContext().passport.login(
        new OfficialAuthorizeParameters(email.value, 'Email', verifyCode.value, true, 'dynamic'),
        {
          success: async () => {
            ok = true
          },
        },
      )
      return ok
    } finally {
      isLoggingIn.value = false
    }
  }

  const loginWithOauth = async (
    platform: OauthLoginPlatform,
    onSuccess?: () => Promise<void> | void,
  ) => {
    await getHostContext().passport.login(
      new OauthAuthorizeParameters(platform, false),
      {
        success: async () => {
          await onSuccess?.()
        },
      },
    )
  }

  onBeforeUnmount(() => {
    if (countdownTimer) {
      clearInterval(countdownTimer)
    }
    if (sendCodeDebounceTimer) {
      clearTimeout(sendCodeDebounceTimer)
    }
  })

  return {
    email,
    verifyCode,
    countdown,
    isSendingCode,
    isLoggingIn,
    canSendCode,
    canLogin,
    sendLoginCode,
    loginByEmailCode,
    loginWithOauth,
  }
}

export const useLoginSession = () => {
  const isLoggedIn = computed(() => checkIsLoggedIn())

  const refresh = async () => {
    if (!hasHostContext()) {
      setCurrentUser(undefined)
      return
    }
    const { account, events } = getHostContext()
    bindUserSession(events)
    setCurrentUser(await account.getUser())
  }

  onMounted(() => {
    void refresh()
  })

  return { isLoggedIn, refresh }
}
