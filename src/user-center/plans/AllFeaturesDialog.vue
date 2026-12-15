<script setup lang="ts">
import { X } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { AppModal } from '@/components/ui/overlay'
import { useLocale } from '@/i18n'
import { SMALL_SCROLLBAR_CLASS } from '@/styles/thinScrollbar'

defineProps<{
  open: boolean
}>()

const emit = defineEmits<{
  close: []
}>()

const { t } = useLocale()
</script>

<template>
  <AppModal
    :open="open"
    overlay-id="user-center-plans-all-features-detail"
    panel-class="flex max-h-full w-[min(440px,100%)] flex-col"
    @close="emit('close')"
  >
    <Button
      type="button"
      size="icon-sm"
      variant="ghost"
      class="absolute end-2 top-2"
      data-id="user-center-plans-all-features-detail-close"
      @click="emit('close')"
    >
      <X class="size-4" />
    </Button>
    <h3 class="mb-2 shrink-0 pe-8 text-sm font-medium">
      {{ t('userCenter.plansBenefitAllFeatures', 'Unlock all features') }}
    </h3>
    <div
      class="min-h-0 flex-1 overflow-y-auto text-xs leading-5 text-muted-foreground"
      :class="SMALL_SCROLLBAR_CLASS"
    >
      <p data-id="user-center-plans-all-features-detail-lead">
        {{
          t(
            'userCenter.plansBenefitAllFeaturesHint',
            'Includes read-aloud, translation, word lookup, AI, cloud sync, and more.',
          )
        }}
      </p>
    </div>
  </AppModal>
</template>
