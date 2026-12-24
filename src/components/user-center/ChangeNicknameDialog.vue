<script setup lang="ts">
import { nextTick, ref, watch } from 'vue'
import { LoaderCircle, X } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { AppModal } from '@/components/ui/overlay'
import { getHostContext, hasHostContext } from '@/hostContext'
import { useCurrentUser } from '@/components/user/useCurrentUser'
import { useLocale } from '@/i18n'
import { useNotifier } from '@/notifier/useNotifier'

const props = defineProps<{
  open: boolean
}>()

const emit = defineEmits<{
  close: []
}>()

const { t } = useLocale()
const currentUser = useCurrentUser(() =>
  hasHostContext() ? getHostContext().services.userSession : undefined,
)
const nickName = ref('')
const isSaving = ref(false)
const inputRef = ref<HTMLInputElement>()

const close = () => {
  emit('close')
}

watch(
  () => props.open,
  async (open) => {
    if (!open) {
      return
    }
    nickName.value = currentUser.value?.nickName?.trim() ?? ''
    await nextTick()
    inputRef.value?.focus()
    inputRef.value?.select()
  },
)

const onSave = async () => {
  if (isSaving.value) {
    return
  }
  const value = nickName.value.trim()
  const notifier = useNotifier()
  if (value.length < 2 || value.length > 32) {
    notifier.info(t('userCenter.nicknameInvalid', 'Nickname must be 2–32 characters'))
    return
  }
  if (!hasHostContext()) {
    close()
    return
  }
  isSaving.value = true
  try {
    const result = await getHostContext().account.updateProfile({ nickName: value })
    if (!result.success) {
      notifier.error(result.message ?? t('userCenter.nicknameSaveFailed', 'Could not update nickname'))
      return
    }
    notifier.success(t('userCenter.nicknameSaved', 'Nickname updated'))
    close()
  } finally {
    isSaving.value = false
  }
}
</script>

<template>
  <AppModal
    :open="open"
    overlay-id="change-nickname-dialog"
    @close="emit('close')"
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
          {{ t('userCenter.changeNickname', 'Change nickname') }}
        </h2>
        <label class="flex flex-col gap-2 text-sm">
          <span class="text-muted-foreground">{{ t('userCenter.nickname', 'Nickname') }}</span>
          <input
            ref="inputRef"
            v-model="nickName"
            type="text"
            maxlength="32"
            class="h-10 rounded-md border border-input bg-background px-3 text-sm"
            :placeholder="t('userCenter.nicknamePlaceholder', 'Enter a nickname')"
            data-id="change-nickname-input"
            @keydown.enter.prevent="onSave"
          >
        </label>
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
            data-id="change-nickname-save"
            :disabled="isSaving"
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
