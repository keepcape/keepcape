<script setup lang="ts">
import { MessageSquare } from '@lucide/vue'
import { useAdaptiveChrome } from '@/composables'
import { useLocale } from '@/i18n'
import { useHomeShellStore } from '@/stores'

const props = withDefaults(
  defineProps<{
    centered?: boolean
    floating?: boolean
  }>(),
  { centered: false, floating: false },
)

const { t } = useLocale()
const { isCoarsePointer } = useAdaptiveChrome()
const homeShell = useHomeShellStore()

const onOpen = () => {
  homeShell.openUserSection('feedback')
}
</script>

<template>
  <button
    class="flex items-center gap-2 text-sm"
    :class="[
      isCoarsePointer ? 'min-h-11' : '',
      props.floating
        ? 'rounded-full border border-border bg-popover/95 px-4 py-2.5 font-medium text-foreground shadow-[0_8px_24px_rgba(0,0,0,0.14)] backdrop-blur-sm hover:bg-accent'
        : [
            'rounded-md px-1 py-1.5 text-primary hover:bg-accent',
            props.centered ? 'justify-center' : 'w-full text-start',
          ],
    ]"
    type="button"
    data-id="changelog-request-feature"
    @click="onOpen"
  >
    <MessageSquare class="size-4 shrink-0" />
    <span class="min-w-0 truncate">{{ t('userCenter.requestFeature', 'Request a feature or suggestion') }}</span>
  </button>
</template>
