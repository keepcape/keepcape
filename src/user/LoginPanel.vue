<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { ChevronLeft, LoaderCircle, Mail, X } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { getHostContext, hasHostContext } from '@/hostContext'
import { useHistoryLayer } from '@/composables'
import { useLocale } from '@/i18n'
import EmailLoginPanel from './EmailLoginPanel.vue'
import { canRestoreApplePurchases, restoreApplePurchases } from '@/user-center/restorePurchases'
import { useLogin, type OauthLoginPlatform } from './useLogin'

type LoginView = 'oauth' | 'email'

const emit = defineEmits<{
  close: []
}>()

const { t } = useLocale()
const {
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
} = useLogin({
  verifyCode: getHostContext().verifyCode,
  passport: getHostContext().passport,
})
const isWXAppInstalled = ref(false)
const canRestorePurchases = ref(false)
const isRestoringPurchases = ref(false)
const view = ref<LoginView>('oauth')
const titleText = computed(() =>
  view.value === 'email'
    ? t('reader.signInEmail', 'Sign in with Email')
    : t('reader.login', 'Log in'),
)

const openEmailLogin = () => {
  view.value = 'email'
}

const backToOauth = () => {
  view.value = 'oauth'
}

useHistoryLayer(
  () => view.value === 'email',
  backToOauth,
)

const tryDismiss = () => {
  if (view.value === 'email') {
    return
  }
  emit('close')
}

defineExpose({ tryDismiss })

const submitEmailLogin = async () => {
  const ok = await loginByEmailCode()
  if (ok) {
    emit('close')
  }
}

const submitOauth = async (platform: OauthLoginPlatform) => {
  emit('close')
  await loginWithOauth(platform)
}

const onRestorePurchases = async () => {
  if (isRestoringPurchases.value) {
    return
  }
  isRestoringPurchases.value = true
  try {
    await restoreApplePurchases(t)
  } finally {
    isRestoringPurchases.value = false
  }
}

onMounted(async () => {
  if (!hasHostContext()) {
    return
  }
  canRestorePurchases.value = canRestoreApplePurchases()
  isWXAppInstalled.value = await getHostContext().isWXAppInstalled()
})
</script>

<template>
  <div
    class="relative flex w-[min(360px,94vw)] flex-col overflow-hidden rounded-xl border border-border bg-popover text-popover-foreground shadow-lg pb-2.5"
    data-id="login-panel"
    @pointerdown.stop
  >
    <header class="flex h-11 shrink-0 items-center gap-1 border-b px-3">
      <Button
        v-if="view === 'email'"
        type="button"
        size="icon-sm"
        variant="ghost"
        :title="t('reader.back', 'Back')"
        @click="backToOauth"
      >
        <ChevronLeft class="size-4 rtl:-scale-x-100" />
      </Button>
      <div class="min-w-0 flex-1 truncate px-2 text-sm font-medium">
        {{ titleText }}
      </div>
      <Button type="button" size="icon-sm" variant="ghost" @click="emit('close')">
        <X class="size-4" />
      </Button>
    </header>
    <div class="flex flex-col gap-3 px-5 py-4">
      <EmailLoginPanel
        v-if="view === 'email'"
        v-model:email="email"
        v-model:verify-code="verifyCode"
        :countdown="countdown"
        :can-send-code="canSendCode"
        :can-login="canLogin"
        :is-logging-in="isLoggingIn"
        :is-sending-code="isSendingCode"
        @send-code="sendLoginCode"
        @submit="submitEmailLogin"
      />
      <template v-else>
        <div class="flex flex-col gap-2">
          <Button
            type="button"
            variant="outline"
            class="h-11 w-full justify-start gap-3 px-4"
            @click="submitOauth('Google')"
          >
            <span class="inline-flex size-4 shrink-0 items-center justify-center">
              <svg class="size-4" viewBox="0 0 48 48" aria-hidden="true">
                <path
                  fill="#EA4335"
                  d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                />
                <path
                  fill="#4285F4"
                  d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                />
                <path
                  fill="#FBBC05"
                  d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                />
                <path
                  fill="#34A853"
                  d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                />
              </svg>
            </span>
            <span>{{ t('reader.signInGoogle', 'Sign in with Google') }}</span>
          </Button>
          <Button
            type="button"
            variant="outline"
            class="h-11 w-full justify-start gap-3 px-4"
            @click="submitOauth('Apple')"
          >
            <span class="inline-flex size-4 shrink-0 items-center justify-center">
              <svg  viewBox="0 0 24 24" aria-hidden="true" fill="currentColor">
                <path
                  d="M16.365 1.43c0 1.14-.42 2.2-1.18 3.02-.79.86-2.1 1.52-3.2 1.43-.13-1.1.4-2.27 1.16-3.08.8-.87 2.2-1.5 3.22-1.37zM20.76 17.4c-.58 1.34-.85 1.93-1.6 3.11-1.04 1.64-2.5 3.68-4.31 3.7-1.61.02-2.03-1.05-4.23-1.04-2.2.01-2.66 1.06-4.27 1.04-1.81-.02-3.2-1.86-4.24-3.5-2.9-4.57-3.2-9.93-1.41-12.77 1.27-2.02 3.28-3.2 5.17-3.2 1.92 0 3.13 1.05 4.72 1.05 1.55 0 2.5-1.06 4.73-1.06 1.69 0 3.47.92 4.73 2.51-4.16 2.28-3.48 8.23.71 9.16z"
                />
              </svg>
            </span>
            <span>{{ t('reader.signInApple', 'Sign in with Apple') }}</span>
          </Button>
          <Button
            v-if="isWXAppInstalled"
            type="button"
            variant="outline"
            class="h-11 w-full justify-start gap-3 px-4"
            @click="submitOauth('Weixin')"
          >
            <span class="inline-flex size-4 shrink-0 items-center justify-center">
              <svg class="size-5" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="#22AC38"
                  d="M9.5 4C5.36 4 2 6.8 2 10.24c0 1.92 1.04 3.64 2.66 4.8l-.66 2.32 2.54-1.36c.9.26 1.86.4 2.86.4.3 0 .6-.02.9-.06A4.9 4.9 0 0 1 10 15.2c0-3.2 3.02-5.8 6.74-5.8.14 0 .28 0 .42.02C16.5 6.36 13.3 4 9.5 4m-2.1 3.1c.5 0 .9.4.9.9s-.4.9-.9.9-.9-.4-.9-.9.4-.9.9-.9m4.2 0c.5 0 .9.4.9.9s-.4.9-.9.9-.9-.4-.9-.9.4-.9.9-.9M16.74 10.6c-3.2 0-5.8 2.2-5.8 4.92 0 2.72 2.6 4.92 5.8 4.92.76 0 1.48-.12 2.16-.34l1.94 1.04-.5-1.78c1.24-.9 2.04-2.26 2.04-3.84 0-2.72-2.6-4.92-5.64-4.92m-2.04 2.4c.38 0 .7.32.7.7s-.32.7-.7.7-.7-.32-.7-.7.32-.7.7-.7m4.08 0c.38 0 .7.32.7.7s-.32.7-.7.7-.7-.32-.7-.7.32-.7.7-.7"
                />
              </svg>
            </span>
            <span>{{ t('reader.signInWeixin', 'Sign in with WeChat') }}</span>
          </Button>
        </div>
        <div class="flex items-center gap-3 py-1 text-xs text-muted-foreground">
          <span class="h-px flex-1 bg-border" />
          {{ t('reader.or', 'Or') }}
          <span class="h-px flex-1 bg-border" />
        </div>
        <Button
          type="button"
          variant="outline"
          class="h-11 w-full justify-start gap-3 px-4"
          @click="openEmailLogin"
        >
          <span class="inline-flex size-4 shrink-0 items-center justify-center">
            <Mail class="size-4" />
          </span>
          <span>{{ t('reader.signInEmail', 'Sign in with Email') }}</span>
        </Button>
        <Button
          v-if="canRestorePurchases"
          type="button"
          variant="ghost"
          class="h-11 w-full text-muted-foreground"
          :disabled="isRestoringPurchases"
          data-id="login-restore-purchase"
          @click="onRestorePurchases"
        >
          <LoaderCircle
            v-if="isRestoringPurchases"
            class="size-4 animate-spin"
          />
          {{ t('share_restore_purchases', 'Restore purchases') }}
        </Button>
      </template>
    </div>
  </div>
</template>
