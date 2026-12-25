<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { ArrowLeft, Check, CircleHelp, Copy, Eye, EyeOff, Grid3x3, KeyRound } from '@lucide/vue'
import logoSrc from '@/assets/logo.svg?url'
import { Button } from '@/components/ui/button'
import { AppModal } from '@/components/ui/overlay'
import LockCredentialInput, { type LockSubmitPayload } from '@/components/lock/LockCredentialInput.vue'
import { getHostContext } from '@/hostContext'
import { useLocale } from '@/i18n'
import { MIN_ENCRYPTION_PASSWORD_LENGTH } from '@/lock'
import { useVaultStore } from '@/stores/useVaultStore'
import { generateDataPassword } from '@/vault/generatePassword'

const vault = useVaultStore()
const { t } = useLocale()

const firstRunStep = ref<'intro' | 'pattern' | 'password' | 'confirm'>('intro')
const pendingPattern = ref('')
const unlockMode = ref<'pattern' | 'password'>('pattern')
const password = ref('')
const passwordError = ref('')
const patternError = ref('')
const isPasswordVisible = ref(true)
const isUnlockPasswordVisible = ref(false)
const hasCopiedPassword = ref(false)
const isPasswordHelpOpen = ref(false)
const confirmError = ref('')
let hasStartedCloud = false

const startCloudAfterUnlock = () => {
  if (hasStartedCloud) {
    return
  }
  hasStartedCloud = true
  const initialize = getHostContext().cloudSynchronizer?.initialize
  if (typeof initialize !== 'function') {
    return
  }
  void initialize().catch(() => {
    hasStartedCloud = false
  })
}

watch(
  () => vault.isReady && !vault.isLocked && !vault.needsSetup && !vault.needsPatternSetup,
  (isUnlocked) => {
    if (isUnlocked) {
      startCloudAfterUnlock()
    }
  },
)

const showGate = computed(
  () => !vault.isReady || vault.needsSetup || vault.needsPatternSetup || vault.isLocked,
)

const isIntro = computed(
  () => vault.isReady && vault.needsSetup && firstRunStep.value === 'intro',
)

const isSetupPattern = computed(
  () => vault.isReady && vault.needsSetup && firstRunStep.value === 'pattern',
)

const isSetupPassword = computed(
  () => vault.isReady && vault.needsSetup && firstRunStep.value === 'password',
)

const isSetupConfirm = computed(
  () => vault.isReady && vault.needsSetup && firstRunStep.value === 'confirm',
)

const isRecoverPattern = computed(
  () => vault.isReady && vault.needsPatternSetup && vault.hasMaster,
)

const isPasswordUnlock = computed(
  () => vault.isReady && (unlockMode.value === 'password' || (vault.needsPatternSetup && !vault.hasMaster)),
)

const isPatternUnlock = computed(
  () => vault.isReady && !vault.needsSetup && !isRecoverPattern.value && !isPasswordUnlock.value,
)

const isDailyUnlockGate = computed(() => !vault.needsSetup)

const title = computed(() => {
  if (!vault.isReady) {
    return t('vault.unlockTitle', 'Unlock')
  }
  if (vault.needsSetup && firstRunStep.value === 'intro') {
    return t('vault.introTitle', 'Privacy and security settings')
  }
  if ((vault.needsSetup && firstRunStep.value === 'pattern') || (vault.needsPatternSetup && vault.hasMaster)) {
    return t('vault.patternTitle', 'Set a lock pattern')
  }
  if (vault.needsSetup && firstRunStep.value === 'password') {
    return t('vault.passwordTitle', 'Set a data password')
  }
  if (vault.needsSetup && firstRunStep.value === 'confirm') {
    return t('vault.passwordConfirmTitle', 'Confirm the data password')
  }
  return t('vault.unlockTitle', 'Unlock')
})

const patternHint = computed(() => {
  if (vault.errorMessage === 'Wrong pattern') {
    return t('vault.wrongPattern', 'Incorrect lock pattern')
  }
  return vault.errorMessage
})

const isPasswordLongEnough = computed(
  () => password.value.length >= MIN_ENCRYPTION_PASSWORD_LENGTH,
)

const passwordLeadText = computed(() => {
  if (passwordError.value) {
    return passwordError.value
  }
  if (isPasswordLongEnough.value) {
    return t('vault.passwordLeadReady', 'The password meets the length requirement.')
  }
  return t('vault.passwordLead', 'Set a password of at least 8 characters.')
})

onMounted(() => {
  if (!vault.isBound) {
    vault.bindKv(getHostContext().storage.kv)
  }
  void vault.hydrate()
  document.addEventListener('visibilitychange', onVisibility)
  window.addEventListener('pagehide', onHide)
})

onBeforeUnmount(() => {
  window.clearTimeout(hideLockTimer)
  window.clearTimeout(copiedResetTimer)
  document.removeEventListener('visibilitychange', onVisibility)
  window.removeEventListener('pagehide', onHide)
})

let hideLockTimer = 0
let copiedResetTimer = 0

const clearCopiedResetTimer = () => {
  window.clearTimeout(copiedResetTimer)
  copiedResetTimer = 0
}

const onVisibility = () => {
  window.clearTimeout(hideLockTimer)
  if (document.visibilityState === 'hidden' && !vault.isLocked) {
    hideLockTimer = window.setTimeout(() => {
      if (document.visibilityState === 'hidden' && !vault.isLocked) {
        void vault.lock()
      }
    }, 1200)
  }
}

const onHide = () => {
  window.clearTimeout(hideLockTimer)
  if (!vault.isLocked) {
    void vault.lock()
  }
}

const resetPasswordForm = () => {
  password.value = ''
  passwordError.value = ''
  isPasswordVisible.value = true
  hasCopiedPassword.value = false
  isPasswordHelpOpen.value = false
  confirmError.value = ''
  clearCopiedResetTimer()
}

const onFirstRunPattern = (payload: LockSubmitPayload) => {
  pendingPattern.value = payload.secret
  patternError.value = ''
  firstRunStep.value = 'password'
}

const goBackToIntro = () => {
  pendingPattern.value = ''
  firstRunStep.value = 'intro'
}

const goBackToPattern = () => {
  resetPasswordForm()
  firstRunStep.value = 'pattern'
}

const generatePassword = () => {
  password.value = generateDataPassword()
  isPasswordVisible.value = true
  passwordError.value = ''
}

const copyPassword = async () => {
  if (!password.value) {
    return
  }
  try {
    await navigator.clipboard.writeText(password.value)
    hasCopiedPassword.value = true
    clearCopiedResetTimer()
    copiedResetTimer = window.setTimeout(() => {
      hasCopiedPassword.value = false
      copiedResetTimer = 0
    }, 3000)
  } catch {
    hasCopiedPassword.value = false
    clearCopiedResetTimer()
  }
}

const openPasswordConfirm = () => {
  passwordError.value = ''
  if (password.value.length < MIN_ENCRYPTION_PASSWORD_LENGTH) {
    passwordError.value = t('vault.passwordTooShort', 'Enter at least 8 characters')
    return
  }
  hasCopiedPassword.value = false
  confirmError.value = ''
  firstRunStep.value = 'confirm'
}

const goBackToPassword = () => {
  confirmError.value = ''
  hasCopiedPassword.value = false
  clearCopiedResetTimer()
  firstRunStep.value = 'password'
}

const confirmAndStart = async () => {
  confirmError.value = ''
  try {
    await vault.setupVault(password.value, pendingPattern.value)
    pendingPattern.value = ''
    resetPasswordForm()
    firstRunStep.value = 'intro'
  } catch {
    confirmError.value = t('vault.setupFailed', 'Setup could not be completed. Please try again.')
  }
}

const onUnlockPattern = async (payload: LockSubmitPayload) => {
  try {
    await vault.unlockWithPattern(payload.secret)
  } catch {
    // Error text is stored on the vault.
  }
}

const onUnlockPassword = async () => {
  passwordError.value = ''
  try {
    await vault.unlockWithPassword(password.value)
    password.value = ''
    unlockMode.value = 'pattern'
  } catch {
    passwordError.value = t('vault.wrongPassword', 'Incorrect data password')
  }
}

const onSaveRecoveredPattern = async (payload: LockSubmitPayload) => {
  try {
    await vault.saveDailyPattern(payload.secret)
    patternError.value = ''
  } catch {
    patternError.value = t('vault.setupFailed', 'Setup could not be completed. Please try again.')
  }
}

// const showPasswordUnlock = () => {
//   unlockMode.value = 'password'
//   passwordError.value = ''
//   isUnlockPasswordVisible.value = false
//   vault.errorMessage = ''
// }

const showPatternUnlock = () => {
  unlockMode.value = 'pattern'
  password.value = ''
  passwordError.value = ''
  isUnlockPasswordVisible.value = false
}

watch(password, () => {
  passwordError.value = ''
})
</script>

<template>
  <div
    v-if="showGate"
    class="flex h-full w-full bg-[#f3f4f3] dark:bg-[#0f1112]"
    :class="isDailyUnlockGate
      ? 'flex-col items-center px-6 pt-10 pb-[max(2.75rem,env(safe-area-inset-bottom))] md:justify-center md:overflow-y-auto md:py-8'
      : 'items-center justify-center overflow-y-auto px-6 py-8'"
    data-id="vault-gate"
  >
    <div
      class="flex w-full max-w-sm flex-col items-center"
      :class="isDailyUnlockGate ? 'h-full md:h-auto' : undefined"
    >
      <div
        class="text-center"
        :class="isDailyUnlockGate ? 'shrink-0 md:mb-6' : 'mb-6'"
        data-id="vault-intro-brand"
      >
        <p class="flex items-center justify-center gap-2 text-xl font-semibold tracking-tight text-[#1a1a1a] dark:text-[#f4f4f4]">
          <img
            class="size-5 shrink-0"
            :src="logoSrc"
            alt=""
            aria-hidden="true"
            data-id="vault-intro-logo"
          >
          {{ t('app.title', 'Keepcape') }}
        </p>
      </div>

      <div
        class="w-full"
        :class="isDailyUnlockGate
          ? 'mt-auto md:mt-0'
          : 'rounded-[18px] border border-black/8 bg-white px-6 py-7 dark:border-white/12 dark:bg-[#1a1c1e]'"
        :data-id="isDailyUnlockGate ? 'vault-unlock-panel' : 'vault-setup-panel'"
      >
      <div
        v-if="!vault.isReady"
        data-id="vault-loading"
      >
        <h1 class="text-center text-[18px] font-semibold tracking-tight text-[#1a1a1a] dark:text-[#f4f4f4]">
          {{ title }}
        </h1>
      </div>

      <div
        v-else-if="isIntro"
        data-id="vault-intro"
      >
        <h1 class="text-base font-semibold tracking-tight text-[#1a1a1a] dark:text-[#f4f4f4]">
          {{ title }}
        </h1>
        <p class="mt-1.5 text-sm leading-relaxed text-[#6f6f6f] dark:text-[#a3a3a3]">
          {{ t('vault.introLead', 'First use: please set a lock pattern and a data password first.') }}
        </p>
        <div class="mt-6 space-y-[18px]">
          <section class="flex items-start gap-3">
            <Grid3x3
              class="mt-0.5 size-[18px] shrink-0 text-[#9a9a9a] dark:text-[#8f8f8f]"
              aria-hidden="true"
              data-id="vault-intro-pattern-icon"
            />
            <div class="min-w-0">
              <h2 class="text-lg font-semibold text-[#2a2a2a] dark:text-[#ececec]">
                {{ t('vault.introPatternTitle', 'Lock pattern') }}
              </h2>
              <p class="mt-1 text-sm leading-[1.6] text-[#8a8a8a] dark:text-[#9a9a9a]">
                {{ t('vault.introPatternBody', 'Used for daily unlock, to prevent others from viewing the app directly.') }}
              </p>
            </div>
          </section>
          <section class="flex items-start gap-3">
            <KeyRound
              class="mt-0.5 size-[18px] shrink-0 text-[#9a9a9a] dark:text-[#8f8f8f]"
              aria-hidden="true"
              data-id="vault-intro-password-icon"
            />
            <div class="min-w-0">
              <h2 class="text-lg font-semibold text-[#2a2a2a] dark:text-[#ececec]">
                {{ t('vault.introPasswordTitle', 'Data password') }}
              </h2>
              <p class="mt-1 text-sm leading-[1.6] text-[#8a8a8a] dark:text-[#9a9a9a]">
                {{ t('vault.introPasswordBody', 'Used to encrypt all data in the app. Set it once and store it securely.') }}
              </p>
            </div>
          </section>
        </div>
        <Button
          type="button"
          class="mt-6 h-12 w-full rounded-xl bg-brand-primary text-lg font-medium text-brand-primary-foreground hover:bg-brand-primary/90"
          data-id="vault-intro-start"
          @click="firstRunStep = 'pattern'"
        >
          {{ t('vault.introStart', 'Start setup') }}
        </Button>
      </div>

      <div
        v-else-if="isSetupPattern"
        data-id="vault-setup-pattern"
      >
        <header class="mb-5 grid grid-cols-[36px_1fr_36px] items-center">
          <button
            type="button"
            class="inline-flex size-9 items-center justify-center rounded-[10px] text-[#1a1a1a] hover:bg-[#f3f4f3] dark:text-[#f4f4f4] dark:hover:bg-[#25282b]"
            data-id="vault-setup-pattern-back"
            :aria-label="t('vault.back', 'Back')"
            @click="goBackToIntro"
          >
            <ArrowLeft class="size-5 rtl:-scale-x-100" />
          </button>
          <h1 class="text-center text-[18px] font-semibold tracking-tight text-[#1a1a1a] dark:text-[#f4f4f4]">
            {{ title }}
          </h1>
          <span class="size-9" aria-hidden="true" />
        </header>
        <LockCredentialInput
          mode="setup"
          hints-above
          framed
          :idle-hint="t('vault.patternLead', 'Connect at least 4 dots.')"
          :busy="vault.isBusy"
          :error="patternError"
          @submit="onFirstRunPattern"
        />
      </div>

      <form
        v-else-if="isSetupPassword"
        data-id="vault-setup-password"
        @submit.prevent="openPasswordConfirm"
      >
        <header class="mb-5 grid grid-cols-[36px_1fr_36px] items-center">
          <button
            type="button"
            class="inline-flex size-9 items-center justify-center rounded-[10px] text-[#1a1a1a] hover:bg-[#f3f4f3] dark:text-[#f4f4f4] dark:hover:bg-[#25282b]"
            data-id="vault-setup-password-back"
            :aria-label="t('vault.back', 'Back')"
            @click="goBackToPattern"
          >
            <ArrowLeft class="size-5 rtl:-scale-x-100" />
          </button>
          <h1 class="text-center text-[18px] font-semibold tracking-tight text-[#1a1a1a] dark:text-[#f4f4f4]">
            {{ title }}
          </h1>
          <span class="size-9" aria-hidden="true" />
        </header>
        <p
          class="min-h-5 text-center text-sm leading-relaxed"
          :class="passwordError ? 'text-destructive' : 'text-[#6f6f6f] dark:text-[#a3a3a3]'"
          :data-id="passwordError ? 'vault-setup-password-error' : 'vault-setup-password-lead'"
        >
          {{ passwordLeadText }}
        </p>
        <div class="mt-5">
          <div class="flex items-center gap-1">
            <label
              class="text-sm text-[#6f6f6f] dark:text-[#a3a3a3]"
              for="vault-setup-password-input"
            >
              {{ t('vault.passwordPlaceholder', 'Data password') }}
            </label>
            <button
              type="button"
              class="inline-flex min-h-8 min-w-8 shrink-0 items-center justify-center rounded-md text-[#9a9a9a] hover:bg-[#f3f4f3] dark:text-[#8f8f8f] dark:hover:bg-[#25282b]"
              data-id="vault-password-help"
              :aria-label="t('vault.passwordHelp', 'About the data password')"
              @click="isPasswordHelpOpen = true"
            >
              <CircleHelp class="size-3.5" />
            </button>
          </div>
          <span class="relative mt-1.5 block">
            <input
              id="vault-setup-password-input"
              v-model="password"
              :type="isPasswordVisible ? 'text' : 'password'"
              class="h-11 w-full rounded-xl border border-black/10 px-3 pr-11 text-[15px] text-[#1a1a1a] outline-none focus:border-brand-primary dark:border-white/14 dark:text-[#f4f4f4]"
              :class="passwordError
                ? 'bg-destructive/5 dark:bg-destructive/10'
                : 'bg-white dark:bg-[#1a1c1e]'"
              name="data-password"
              data-id="vault-setup-password-input"
              autocomplete="new-password"
              :aria-invalid="passwordError ? 'true' : 'false'"
            >
            <button
              type="button"
              class="absolute top-1/2 right-1.5 inline-flex size-8 -translate-y-1/2 items-center justify-center text-[#6f6f6f] dark:text-[#a3a3a3]"
              data-id="vault-setup-password-toggle"
              :aria-label="isPasswordVisible ? t('vault.hidePassword', 'Hide password') : t('vault.showPassword', 'Show password')"
              @click="isPasswordVisible = !isPasswordVisible"
            >
              <EyeOff v-if="isPasswordVisible" class="size-4" />
              <Eye v-else class="size-4" />
            </button>
          </span>
          <div class="mt-2 flex justify-end">
            <button
              type="button"
              class="inline-flex min-h-8 items-center text-xs leading-5 text-[#6f6f6f] underline-offset-2 hover:underline dark:text-[#a3a3a3]"
              data-id="vault-generate-password"
              @click="generatePassword"
            >
              {{ t('vault.generatePassword', 'Generate a random password') }}
            </button>
          </div>
        </div>
        <Button
          type="submit"
          class="mt-4 h-12 w-full rounded-xl bg-brand-primary text-lg font-medium text-brand-primary-foreground hover:bg-brand-primary/90"
          data-id="vault-setup-password-finish"
          :disabled="vault.isBusy"
        >
          {{ t('vault.finishSetup', 'Confirm') }}
        </Button>
      </form>

      <div
        v-else-if="isSetupConfirm"
        data-id="vault-password-confirm"
      >
        <header class="mb-5 grid grid-cols-[36px_1fr_36px] items-center">
          <button
            type="button"
            class="inline-flex size-9 items-center justify-center rounded-[10px] text-[#1a1a1a] hover:bg-[#f3f4f3] dark:text-[#f4f4f4] dark:hover:bg-[#25282b]"
            data-id="vault-password-confirm-back"
            :aria-label="t('vault.back', 'Back')"
            @click="goBackToPassword"
          >
            <ArrowLeft class="size-5 rtl:-scale-x-100" />
          </button>
          <h1 class="text-center text-[18px] font-semibold tracking-tight text-[#1a1a1a] dark:text-[#f4f4f4]">
            {{ title }}
          </h1>
          <span class="size-9" aria-hidden="true" />
        </header>
        <div class="flex items-center gap-2 rounded-[12px] bg-[#f6f7f6] px-3 py-3 dark:bg-[#141618]">
          <p
            class="min-w-0 flex-1 break-all font-mono text-[15px] tracking-wide text-[#1a1a1a] dark:text-[#f4f4f4]"
            data-id="vault-password-confirm-value"
          >
            {{ password }}
          </p>
          <button
            type="button"
            class="inline-flex size-9 shrink-0 items-center justify-center rounded-[10px] hover:bg-[#eceeed] dark:hover:bg-[#25282b]"
            :class="hasCopiedPassword
              ? 'text-brand-primary'
              : 'text-[#1a1a1a] dark:text-[#f4f4f4]'"
            data-id="vault-copy-password"
            :aria-label="hasCopiedPassword ? t('vault.copiedPassword', 'Copied') : t('vault.copyPassword', 'Copy password')"
            @click="copyPassword"
          >
            <Check
              v-if="hasCopiedPassword"
              class="size-4"
              data-id="vault-copy-password-copied"
            />
            <Copy
              v-else
              class="size-4"
              data-id="vault-copy-password-icon"
            />
          </button>
        </div>
        <p
          class="mt-4 text-sm leading-relaxed text-[#6f6f6f] dark:text-[#a3a3a3]"
          data-id="vault-password-confirm-warning"
        >
          {{ t('vault.passwordConfirmWarning', 'Store this password securely. If it is lost, nobody can recover the data.') }}
        </p>
        <p
          v-if="confirmError"
          class="mt-3 text-sm text-destructive"
          data-id="vault-password-confirm-error"
        >
          {{ confirmError }}
        </p>
        <Button
          type="button"
          class="mt-5 h-12 w-full rounded-xl bg-brand-primary text-[15px] font-medium text-brand-primary-foreground hover:bg-brand-primary/90"
          data-id="vault-password-confirm-start"
          :disabled="vault.isBusy"
          @click="confirmAndStart"
        >
          {{ t('vault.passwordConfirmStart', 'I have saved it, start reading') }}
        </Button>
      </div>

      <div
        v-else-if="isRecoverPattern"
        data-id="vault-recover-pattern"
      >
        <h1 class="mb-5 text-center text-[18px] font-semibold tracking-tight text-[#1a1a1a] dark:text-[#f4f4f4]">
          {{ title }}
        </h1>
        <LockCredentialInput
          mode="setup"
          hints-above
          framed
          :idle-hint="t('vault.patternLead', 'Connect at least 4 dots.')"
          :busy="vault.isBusy"
          :error="patternError"
          @submit="onSaveRecoveredPattern"
        />
      </div>

      <form
        v-else-if="isPasswordUnlock"
        data-id="vault-password-unlock"
        @submit.prevent="onUnlockPassword"
      >
        <h1 class="mb-5 text-center text-[18px] font-semibold tracking-tight text-[#1a1a1a] dark:text-[#f4f4f4]">
          {{ title }}
        </h1>
        <label class="block text-[13px] text-[#6f6f6f] dark:text-[#a3a3a3]">
          <span>{{ t('vault.passwordPlaceholder', 'Data password') }}</span>
          <span class="relative mt-1.5 block">
            <input
              id="vault-unlock-password-input"
              v-model="password"
              :type="isUnlockPasswordVisible ? 'text' : 'password'"
              class="h-11 w-full rounded-xl border border-black/10 bg-white px-3 pr-11 text-[15px] text-[#1a1a1a] outline-none focus:border-brand-primary dark:border-white/14 dark:bg-[#1a1c1e] dark:text-[#f4f4f4]"
              name="unlock-data-password"
              data-id="vault-unlock-password-input"
              autocomplete="current-password"
            >
            <button
              type="button"
              class="absolute top-1/2 right-1.5 inline-flex size-8 -translate-y-1/2 items-center justify-center text-[#6f6f6f] dark:text-[#a3a3a3]"
              data-id="vault-unlock-password-toggle"
              :aria-label="isUnlockPasswordVisible ? t('vault.hidePassword', 'Hide password') : t('vault.showPassword', 'Show password')"
              @click="isUnlockPasswordVisible = !isUnlockPasswordVisible"
            >
              <EyeOff v-if="isUnlockPasswordVisible" class="size-4" />
              <Eye v-else class="size-4" />
            </button>
          </span>
        </label>
        <p
          v-if="passwordError"
          class="mt-3 text-sm text-destructive"
        >
          {{ passwordError }}
        </p>
        <Button
          type="submit"
          class="mt-4 h-12 w-full rounded-xl bg-brand-primary text-[15px] font-semibold text-brand-primary-foreground hover:bg-brand-primary/90"
          data-id="vault-unlock-password-submit"
          :disabled="vault.isBusy"
        >
          {{ t('vault.unlock', 'Unlock') }}
        </Button>
        <Button
          v-if="!vault.needsPatternSetup"
          type="button"
          class="mt-3 h-12 w-full rounded-xl bg-[#f3f4f3] text-[15px] font-medium text-[#1a1a1a] hover:bg-[#e9eaea] dark:bg-[#25282b] dark:text-[#f4f4f4] dark:hover:bg-[#2d3135]"
          data-id="vault-use-pattern"
          @click="showPatternUnlock"
        >
          {{ t('vault.usePattern', 'Unlock with lock pattern') }}
        </Button>
      </form>

      <div
        v-else-if="isPatternUnlock"
        data-id="vault-unlock"
      >
        <h1 class="mb-5 text-center text-[18px] font-semibold tracking-tight text-[#1a1a1a] dark:text-[#f4f4f4]">
          {{ title }}
        </h1>
        <LockCredentialInput
          mode="unlock"
          hints-above
          :busy="vault.isBusy"
          :error="patternHint"
          @submit="onUnlockPattern"
        />
        <!--
        <Button
          type="button"
          class="mt-4 h-12 w-full rounded-xl bg-[#f3f4f3] text-[15px] font-medium text-[#1a1a1a] hover:bg-[#e9eaea] dark:bg-[#25282b] dark:text-[#f4f4f4] dark:hover:bg-[#2d3135]"
          data-id="vault-use-password"
          @click="showPasswordUnlock"
        >
          {{ t('vault.usePassword', 'Unlock with data password') }}
        </Button>
        -->
      </div>
      </div>
    </div>
    <AppModal
      :open="isPasswordHelpOpen"
      overlay-id="vault-password-help-overlay"
      panel-id="vault-password-help-dialog"
      panel-class="w-[min(360px,100%)]"
      @close="isPasswordHelpOpen = false"
    >
      <h2 class="text-base font-semibold text-[#1a1a1a] dark:text-[#f4f4f4]">
        {{ t('vault.passwordHelpTitle', 'Data password') }}
      </h2>
      <div
        class="mt-3 space-y-3 text-sm leading-relaxed text-[#6f6f6f] dark:text-[#a3a3a3]"
        data-id="vault-password-help-body"
      >
        <p>{{ t('vault.passwordHelpEncrypt', 'The data password encrypts data in the app, such as the bookshelf, titles, book content, annotations, and reading records.') }}</p>
        <p>{{ t('vault.passwordHelpCipher', 'After encryption, this data is stored as ciphertext. If someone obtains the device but does not unlock it, they cannot directly see what you are reading; other third-party apps cannot directly read this data; and system backups or cloud storage that include this data can only access the ciphertext, not the plaintext.') }}</p>
        <p>{{ t('vault.passwordHelpSave', 'On the same device, set it once. This app does not store the plaintext data password and cannot recover it for you; store it securely.') }}</p>
        <p
          class="font-semibold text-[#1a1a1a] dark:text-[#f4f4f4]"
          data-id="vault-password-help-warning"
        >
          {{ t('vault.passwordHelpLost', 'Note: If the data password is lost, the data cannot be decrypted or recovered.') }}
        </p>
        <p>{{ t('vault.passwordHelpUnlock', 'Use the lock pattern for daily unlock.') }}</p>
      </div>
      <Button
        type="button"
        class="mt-5 h-10 w-full rounded-xl bg-brand-primary text-[15px] font-medium text-brand-primary-foreground hover:bg-brand-primary/90"
        data-id="vault-password-help-close"
        @click="isPasswordHelpOpen = false"
      >
        {{ t('vault.passwordHelpClose', 'Got it') }}
      </Button>
    </AppModal>
  </div>
  <slot v-else />
</template>
