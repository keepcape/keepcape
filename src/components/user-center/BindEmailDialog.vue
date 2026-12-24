<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { isNullOrWhiteSpace } from '@foxycape/core/kernal/common/text'
import { LoaderCircle, X } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { AppModal } from '@/components/ui/overlay'
import { getHostContext, hasHostContext } from '@/hostContext'
import { useCurrentUser } from '@/components/user/useCurrentUser'
import { useLocale } from '@/i18n'
import { SmsType } from '@/account'
import { isEmail, LoginErrorCode } from '@/user'
import { isRecord } from '@/lib/is'
import { useNotifier } from '@/notifier/useNotifier'

const props = defineProps<{
  open: boolean
}>()

const emit = defineEmits<{
  close: []
}>()

type VerifyCodeResult = {
  success?: boolean
  message?: string
  description?: string
  data?: { errorCode?: number }
}

const asVerifyCodeResult = (value: unknown): VerifyCodeResult => {
  if (!isRecord(value)) {
    return {}
  }
  return value as VerifyCodeResult
}

const { t } = useLocale()
const currentUser = useCurrentUser(() =>
  hasHostContext() ? getHostContext().services.userSession : undefined,
)
const email = ref('')
const verifyCode = ref('')
const countdown = ref(0)
const isSendingCode = ref(false)
const isSaving = ref(false)
const emailInputRef = ref<HTMLInputElement>()
let countdownTimer: ReturnType<typeof setInterval> | undefined
let sendCodeDebounceTimer: ReturnType<typeof setTimeout> | undefined

const hasBoundEmail = computed(() => Boolean(currentUser.value?.email?.trim()))
const canSendCode = computed(
  () => countdown.value <= 0 && !isSendingCode.value && !isNullOrWhiteSpace(email.value),
)
const canSave = computed(
  () => !isNullOrWhiteSpace(email.value) && !isNullOrWhiteSpace(verifyCode.value),
)

const close = () => {
  emit('close')
}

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
  const notifier = useNotifier()
  if (isNullOrWhiteSpace(email.value)) {
    notifier.info(t('reader.pleaseEnterEmail', 'Please enter your email'))
    return
  }
  if (!isEmail(email.value.trim())) {
    notifier.info(t('reader.invalidEmail', 'Invalid email format'))
    return
  }
  if (!hasHostContext()) {
    return
  }
  isSendingCode.value = true
  try {
    const result = asVerifyCodeResult(
      await getHostContext().verifyCode.send(email.value.trim(), SmsType.BindEmail),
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
    notifier.error(
      result.description ??
        result.message ??
        t('reader.verifyCodeSendFailed', 'Failed to send verification code'),
    )
  } finally {
    isSendingCode.value = false
  }
}

const sendBindCode = () => {
  if (sendCodeDebounceTimer) {
    clearTimeout(sendCodeDebounceTimer)
  }
  sendCodeDebounceTimer = setTimeout(() => {
    void sendCode()
  }, 300)
}

const onSave = async () => {
  if (isSaving.value || !canSave.value) {
    return
  }
  const notifier = useNotifier()
  const nextEmail = email.value.trim()
  if (!isEmail(nextEmail)) {
    notifier.info(t('reader.invalidEmail', 'Invalid email format'))
    return
  }
  if (!hasHostContext()) {
    close()
    return
  }
  isSaving.value = true
  try {
    const result = await getHostContext().account.bindEmail(nextEmail, verifyCode.value.trim())
    if (!result.success) {
      notifier.error(result.message ?? t('userCenter.emailSaveFailed', 'Could not bind email'))
      return
    }
    notifier.success(t('userCenter.emailSaved', 'Email updated'))
    close()
  } finally {
    isSaving.value = false
  }
}

watch(
  () => props.open,
  async (open) => {
    if (!open) {
      return
    }
    email.value = currentUser.value?.email?.trim() ?? ''
    verifyCode.value = ''
    await nextTick()
    emailInputRef.value?.focus()
  },
)

onBeforeUnmount(() => {
  if (countdownTimer) {
    clearInterval(countdownTimer)
  }
  if (sendCodeDebounceTimer) {
    clearTimeout(sendCodeDebounceTimer)
  }
})
</script>

<template>
  <AppModal
    :open="open"
    overlay-id="bind-email-dialog"
    @close="close"
  >
        <Button
          type="button"
          size="icon-sm"
          variant="ghost"
          class="absolute end-2 top-2"
          :title="t('reader.close', 'Close')"
          @click="close"
        >
          <X class="size-4" />
        </Button>
        <h2 class="mb-4 pe-8 text-sm font-medium">
          {{
            hasBoundEmail
              ? t('userCenter.changeEmail', 'Change email')
              : t('userCenter.bindEmail', 'Bind email')
          }}
        </h2>
        <div class="flex flex-col gap-3">
          <label class="flex flex-col gap-2 text-sm">
            <span class="text-muted-foreground">{{ t('reader.email', 'Email') }}</span>
            <input
              ref="emailInputRef"
              v-model="email"
              type="email"
              maxlength="150"
              class="h-10 rounded-md border border-input bg-background px-3 text-sm"
              :placeholder="t('reader.email', 'Email')"
              data-id="bind-email-input"
            >
          </label>
          <div class="flex items-center gap-2">
            <input
              v-model="verifyCode"
              type="text"
              inputmode="numeric"
              maxlength="6"
              class="h-10 min-w-0 flex-1 rounded-md border border-input bg-background px-3 text-sm"
              :placeholder="t('reader.verifyCode', 'Verify Code')"
              data-id="bind-email-code"
              @keydown.enter.prevent="onSave"
            >
            <Button
              type="button"
              variant="outline"
              class="shrink-0"
              :disabled="!canSendCode"
              data-id="bind-email-send-code"
              @click="sendBindCode"
            >
              <LoaderCircle
                v-if="isSendingCode"
                class="size-4 animate-spin"
              />
              {{ countdown > 0 ? `${countdown}s` : t('reader.sendCode', 'Send code') }}
            </Button>
          </div>
        </div>
        <div class="mt-5 flex justify-end gap-2">
          <Button
            type="button"
            size="sm"
            variant="ghost"
            @click="close"
          >
            {{ t('bookshelf.cancel', 'Cancel') }}
          </Button>
          <Button
            type="button"
            size="sm"
            data-id="bind-email-save"
            :disabled="!canSave || isSaving || isSendingCode"
            @click="onSave"
          >
            <LoaderCircle
              v-if="isSaving"
              class="size-4 animate-spin"
            />
            {{ t('userCenter.save', 'Save') }}
          </Button>
        </div>
  </AppModal>
</template>
