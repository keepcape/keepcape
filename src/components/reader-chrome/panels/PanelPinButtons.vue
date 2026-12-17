<script setup lang="ts">
import { X } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { useLocale } from '@/i18n'
import { cn } from '@/lib/utils'
import type { ClassValue } from 'clsx'

const props = withDefaults(defineProps<{
  fixed?: boolean
  showPin?: boolean
  class?: ClassValue
}>(), {
  fixed: false,
  showPin: true,
})

const emit = defineEmits<{
  close: []
  toggleFixed: []
}>()

const { t } = useLocale()
</script>

<template>
  <div class="flex shrink-0 items-center">
    <Button
      v-if="showPin"
      size="icon-sm"
      variant="ghost"
      type="button"
      :class="cn('size-8 text-muted-foreground', props.class)"
      :title="fixed ? t('reader.unpin', 'Unpin') : t('reader.pin', 'Pin')"
      :aria-label="fixed ? t('reader.unpin', 'Unpin') : t('reader.pin', 'Pin')"
      :aria-pressed="fixed"
      @click="emit('toggleFixed')"
    >
      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 1024 1024"
        fill="currentColor"
        class="size-3.5"
        aria-hidden="true"
      >
        <path
          v-if="fixed"
          d="M378.325333 85.333333a85.333333 85.333333 0 0 0-84.48 73.258667l-21.973333 153.813333a384 384 0 0 1-72.96 176.128l-56.234667 75.008c-18.901333 25.173333-11.306667 65.066667 22.528 77.653334 31.829333 11.861333 121.130667 37.546667 304.128 41.088V938.666667a42.666667 42.666667 0 1 0 85.333334 0v-256.426667c183.04-3.498667 272.298667-29.184 304.128-41.045333 33.834667-12.586667 41.386667-52.48 22.528-77.653334l-56.277334-75.008a384 384 0 0 1-72.96-176.128l-21.930666-153.813333A85.333333 85.333333 0 0 0 645.674667 85.333333z m0 85.333334h267.349334l21.973333 153.813333c11.136 78.08 41.813333 152.106667 89.173333 215.253333l25.856 34.474667C734.250667 584.96 648.704 597.333333 512 597.333333s-222.293333-12.373333-270.677333-23.125333l25.898666-34.474667a469.333333 469.333333 0 0 0 89.173334-215.253333L378.282667 170.666667z"
        />
        <path
          v-else
          d="M714.026667 120.96a85.333333 85.333333 0 0 0-111.573334-7.936l-124.288 93.226667a384 384 0 0 1-176.085333 72.96l-92.885333 13.226666c-31.146667 4.48-53.973333 38.016-38.954667 70.912 14.122667 30.848 59.093333 112.170667 186.026667 244.053334l-178.261334 178.261333a42.666667 42.666667 0 1 0 60.330667 60.330667l178.261333-178.261334c131.882667 126.933333 213.205333 171.904 244.053334 186.026667 32.853333 15.018667 66.432-7.808 70.869333-38.954667l13.269333-92.885333a384 384 0 0 1 72.96-176.085333L910.933333 421.546667a85.333333 85.333333 0 0 0-7.936-111.573334zM653.653333 181.333333l189.013334 189.013334-93.184 124.330666a469.333333 469.333333 0 0 0-89.173334 215.210667l-6.101333 42.709333c-41.813333-26.624-111.061333-78.378667-207.744-175.061333C349.866667 480.853333 298.069333 411.648 271.445333 369.834667l42.666667-6.101334a469.333333 469.333333 0 0 0 215.253333-89.173333z"
        />
      </svg>
    </Button>
    <!-- <Button
      size="icon-sm"
      variant="ghost"
      type="button"
      :class="cn('size-8', props.class)"
      :title="t('reader.close', 'Close')"
      :aria-label="t('reader.close', 'Close')"
      @click="emit('close')"
    >
      <X />
    </Button> -->
  </div>
</template>
