<script setup lang="ts">
import { ref, watch } from 'vue'
import { Button } from '@/components/ui/button'
import { BottomSheet } from '@/components/ui/bottom-sheet'
import AppModal from '@/components/ui/overlay/AppModal.vue'
import { useAdaptiveChrome } from '@/composables'
import { useLocale } from '@/i18n'
import type { ResumeHookText } from '@/bookshelf/resumeHook/types'

const props = defineProps<{
  hook: ResumeHookText | null
}>()

const emit = defineEmits<{
  close: []
  continue: []
}>()

const { t } = useLocale()
const { isCoarsePointer } = useAdaptiveChrome()
const shown = ref<ResumeHookText | null>(null)

watch(
  () => props.hook,
  (hook) => {
    if (hook) {
      shown.value = hook
    }
  },
  { immediate: true },
)

const recap = () => shown.value?.recap?.trim() ?? ''
const next = () => shown.value?.hook?.trim() ?? ''
</script>

<template>
  <BottomSheet
    v-if="isCoarsePointer && hook"
    max-height="50%"
    overlay-id="bookshelf-resume-hook-sheet"
    backdrop-id="bookshelf-resume-hook-backdrop"
    panel-id="bookshelf-resume-hook-panel"
    :backdrop-aria-label="t('bookshelf.resumeHookNext', 'Up next')"
    @close="emit('close')"
  >
    <div class="px-4 pb-4 pt-1 text-sm">
      <p
        v-if="recap()"
        data-id="bookshelf-resume-hook-recap"
      >
        <span class="text-muted-foreground">{{ t('bookshelf.resumeHookRecap', 'Last time') }} · </span>
        {{ recap() }}
      </p>
      <p
        v-if="next()"
        class="mt-2"
        data-id="bookshelf-resume-hook-next"
      >
        <span class="text-muted-foreground">{{ t('bookshelf.resumeHookNext', 'Up next') }} · </span>
        {{ next() }}
      </p>
      <Button
        class="mt-4 w-full"
        type="button"
        data-id="bookshelf-resume-hook-continue"
        @click="emit('continue')"
      >
        {{ t('bookshelf.continueReading', 'Continue reading') }}
      </Button>
    </div>
  </BottomSheet>
  <AppModal
    v-else
    :open="hook != null"
    overlay-id="bookshelf-resume-hook-dialog"
    panel-id="bookshelf-resume-hook-panel"
    @close="emit('close')"
  >
    <p
      v-if="recap()"
      class="text-sm"
      data-id="bookshelf-resume-hook-recap"
    >
      <span class="text-muted-foreground">{{ t('bookshelf.resumeHookRecap', 'Last time') }} · </span>
      {{ recap() }}
    </p>
    <p
      v-if="next()"
      class="mt-2 text-sm"
      data-id="bookshelf-resume-hook-next"
    >
      <span class="text-muted-foreground">{{ t('bookshelf.resumeHookNext', 'Up next') }} · </span>
      {{ next() }}
    </p>
    <div class="mt-4 flex justify-end gap-2">
      <Button
        type="button"
        variant="ghost"
        data-id="bookshelf-resume-hook-close"
        @click="emit('close')"
      >
        {{ t('bookshelf.resumeHookClose', 'Close') }}
      </Button>
      <Button
        type="button"
        data-id="bookshelf-resume-hook-continue"
        @click="emit('continue')"
      >
        {{ t('bookshelf.continueReading', 'Continue reading') }}
      </Button>
    </div>
  </AppModal>
</template>
