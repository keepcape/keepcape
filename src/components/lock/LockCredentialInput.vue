<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { MIN_PATTERN_LENGTH, serializePattern, type LockKind } from '@/lock'
import { useLocale } from '@/i18n'
import PatternLock from './PatternLock.vue'

export type LockSubmitPayload = {
  kind: LockKind
  secret: string
}

const props = defineProps<{
  mode: 'unlock' | 'setup' | 'verify'
  error?: string
  busy?: boolean
  disabled?: boolean
  hideIdleHint?: boolean
  hideVerifyHint?: boolean
  hintsAbove?: boolean
  idleHint?: string
  framed?: boolean
}>()

const emit = defineEmits<{
  submit: [payload: LockSubmitPayload]
}>()

const ERROR_HOLD_MS = 420
const SUCCESS_HOLD_MS = 280

const { t } = useLocale()
const firstPattern = ref<string | null>(null)
const patternError = ref(false)
const localError = ref('')
const dismissedError = ref(false)
const isHolding = ref(false)
const isChecking = ref(false)
const patternLock = ref<{ reset: () => void } | null>(null)
let holdTimer = 0

const visibleError = computed(() => (dismissedError.value ? '' : (props.error ?? '')))
const isLocked = computed(() => Boolean(props.busy || props.disabled || isHolding.value || isChecking.value))

const hint = computed(() => {
  if (localError.value) {
    return localError.value
  }
  if (visibleError.value) {
    return visibleError.value
  }
  if (isChecking.value || props.busy) {
    return ''
  }
  if (props.mode === 'verify') {
    if (props.hideVerifyHint) {
      return ''
    }
    return t('lock.change.verifyHint', 'Draw the current lock pattern')
  }
  if (props.mode === 'setup') {
    if (firstPattern.value) {
      return t('lock.setup.confirmPattern', 'Draw the lock pattern again')
    }
    if (props.idleHint) {
      return props.idleHint
    }
    if (props.hideIdleHint) {
      return ''
    }
    return t('lock.setup.patternHint', 'Connect at least 4 dots.')
  }
  return t('lock.unlock.patternHint', 'Draw the lock pattern')
})

const clearHoldTimer = () => {
  window.clearTimeout(holdTimer)
  holdTimer = 0
}

const resetPattern = () => {
  patternLock.value?.reset()
  patternError.value = false
  isHolding.value = false
  isChecking.value = false
}

const holdThenReset = (delay: number) => {
  isHolding.value = true
  clearHoldTimer()
  holdTimer = window.setTimeout(() => {
    resetPattern()
  }, delay)
}

const onPattern = (dots: number[]) => {
  if (isLocked.value) {
    return
  }
  localError.value = ''
  dismissedError.value = true
  if (dots.length === 0) {
    resetPattern()
    return
  }
  if (dots.length < MIN_PATTERN_LENGTH) {
    patternError.value = true
    localError.value = t('lock.patternTooShort', 'Connect at least 4 dots')
    holdThenReset(ERROR_HOLD_MS)
    return
  }
  const secret = serializePattern(dots)
  if (props.mode === 'unlock' || props.mode === 'verify') {
    isChecking.value = true
    emit('submit', { kind: 'pattern', secret })
    return
  }
  if (!firstPattern.value) {
    firstPattern.value = secret
    holdThenReset(SUCCESS_HOLD_MS)
    return
  }
  if (firstPattern.value !== secret) {
    patternError.value = true
    localError.value = t('lock.setup.patternMismatch', 'The lock patterns do not match')
    firstPattern.value = null
    holdThenReset(ERROR_HOLD_MS)
    return
  }
  firstPattern.value = null
  isChecking.value = true
  emit('submit', { kind: 'pattern', secret })
}

const showSubmitError = () => {
  dismissedError.value = false
  patternError.value = true
  firstPattern.value = null
  isChecking.value = false
  holdThenReset(ERROR_HOLD_MS)
}

watch(
  () => props.error,
  (value) => {
    dismissedError.value = false
    if (value) {
      showSubmitError()
    }
  },
)

watch(
  () => props.busy,
  (busy, wasBusy) => {
    if (wasBusy && !busy) {
      if (props.error) {
        showSubmitError()
        return
      }
      isChecking.value = false
    }
  },
)

onBeforeUnmount(() => {
  clearHoldTimer()
})
</script>

<template>
  <div :class="hintsAbove ? undefined : 'space-y-4'">
    <p
      v-if="hintsAbove"
      class="mb-4 min-h-5 text-center text-sm leading-relaxed"
      :class="localError || visibleError
        ? 'text-destructive'
        : framed
          ? 'text-[#6f6f6f] dark:text-[#a3a3a3]'
          : 'text-muted-foreground'"
    >
      {{ hint }}
    </p>
    <div
      :class="framed
        ? 'rounded-[20px] bg-[#f6f7f6] px-3 py-4 dark:bg-[#141618]'
        : undefined"
    >
      <PatternLock
        ref="patternLock"
        :error="patternError"
        :disabled="isLocked"
        @complete="onPattern"
      />
    </div>
    <p
      v-if="!hintsAbove && (hint || mode === 'unlock' || hideIdleHint)"
      class="min-h-5 text-center text-sm"
      :class="localError || visibleError ? 'text-destructive' : 'text-muted-foreground'"
    >
      {{ hint }}
    </p>
  </div>
</template>
