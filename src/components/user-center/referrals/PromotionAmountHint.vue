<script setup lang="ts">
import { CircleHelp } from '@lucide/vue'
import { PopoverContent, PopoverPortal, PopoverRoot, PopoverTrigger } from 'reka-ui'
import { Button } from '@/components/ui/button'
import { useLocale } from '@/i18n'

defineProps<{
  text: string
}>()

const { t } = useLocale()
</script>

<template>
  <PopoverRoot>
    <PopoverTrigger as-child>
      <Button
        type="button"
        size="icon-xs"
        variant="ghost"
        class="-m-1 size-8 shrink-0 text-muted-foreground"
        :aria-label="t('userCenter.promotionAmountHelp', 'About this amount')"
      >
        <CircleHelp class="size-3.5" :stroke-width="1.5" />
      </Button>
    </PopoverTrigger>
    <PopoverPortal>
      <PopoverContent
        side="bottom"
        align="start"
        :side-offset="4"
        class="z-[90] w-64 rounded-md border bg-popover px-3 py-2 text-sm text-popover-foreground shadow-md"
        @pointerdown.stop
      >
        {{ text }}
      </PopoverContent>
    </PopoverPortal>
  </PopoverRoot>
</template>
