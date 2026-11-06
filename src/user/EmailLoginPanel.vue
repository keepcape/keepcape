<script setup lang="ts">
import { nextTick, onMounted, ref } from 'vue'
import { LoaderCircle } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { useLocale } from '@/i18n'

const email = defineModel<string>('email', { required: true })
const verifyCode = defineModel<string>('verifyCode', { required: true })

const props = defineProps<{
  countdown: number
  canSendCode: boolean
  canLogin: boolean
  isLoggingIn: boolean
  isSendingCode: boolean
}>()

const emit = defineEmits<{
  sendCode: []
  submit: []
}>()

const { t } = useLocale()
const emailInputRef = ref<HTMLInputElement>()

const onSubmit = () => {
  if (!props.canLogin || props.isLoggingIn || props.isSendingCode) {
    return
  }
  emit('submit')
}

onMounted(() => {
  void nextTick(() => {
    emailInputRef.value?.focus()
  })
})
</script>

<template>
  <form class="flex flex-col gap-3" @submit.prevent="onSubmit">
    <label class="flex flex-col gap-2 text-sm">
      <span>{{ t('reader.email', 'Email') }}</span>
      <input
        ref="emailInputRef"
        v-model="email"
        type="email"
        maxlength="150"
        class="h-10 rounded-md border border-input bg-background px-3 text-sm"
        :placeholder="t('reader.email', 'Email')"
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
      >
      <Button
        type="button"
        variant="outline"
        class="shrink-0"
        :disabled="!canSendCode"
        @click="emit('sendCode')"
      >
        <LoaderCircle
          v-if="isSendingCode"
          class="size-4 animate-spin"
        />
        {{ countdown > 0 ? `${countdown}s` : t('reader.sendCode', 'Send code') }}
      </Button>
    </div>
    <Button
      type="submit"
      class="w-full"
      :disabled="!canLogin || isLoggingIn || isSendingCode"
    >
      <LoaderCircle
        v-if="isLoggingIn"
        class="size-4 animate-spin"
      />
      {{ t('reader.login', 'Log in') }}
    </Button>
  </form>
</template>
