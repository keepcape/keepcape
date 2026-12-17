<script setup lang="ts">
import type { FontSource } from '@foxycape/core/kernal'
import { ChevronRight } from '@lucide/vue'
import { computed } from 'vue'
import { useLocale } from '@/i18n'
import { SettingLabel, SettingValue } from '@/components/ui/setting-text'

const props = defineProps<{
  fontFamilyTitle: string
  fontFamilySource: FontSource
  highlight?: boolean
}>()

const emit = defineEmits<{
  click: []
  animationend: []
}>()

const { t } = useLocale()

const fontSourceLabel = computed(() => {
  if (props.fontFamilySource === 'system') {
    return t('reader.loadLocalFonts', 'Local fonts')
  }
  if (props.fontFamilySource === 'google') {
    return t('reader.googleFonts', 'Google fonts')
  }
  if (props.fontFamilySource === 'imported') {
    return t('reader.importedFonts', 'Imported fonts')
  }
  return t('reader.resetToDefault', 'Default')
})
</script>

<template>
  <button
    class="flex w-full items-center justify-between gap-3 px-3 py-2.5 text-start text-sm hover:bg-accent"
    type="button"
    @click="emit('click')"
  >
    <SettingLabel
      class="min-w-0 max-w-[40%] truncate"
      :title="t('reader.fontFamily', 'Font family')"
    >{{ t('reader.fontFamily', 'Font family') }}</SettingLabel>
    <span
      class="inline-flex min-w-0 flex-1 origin-center items-center justify-end gap-1 overflow-hidden"
      :class="highlight ? 'setting-select-highlight' : 'text-muted-foreground'"
      @animationend="emit('animationend')"
    >
      <SettingValue
        v-if="fontFamilySource !== 'default' && fontFamilyTitle"
        class="min-w-0 truncate"
        :title="fontFamilyTitle"
      >{{ fontFamilyTitle }}</SettingValue>
      <SettingValue class="shrink-0">{{ fontSourceLabel }}</SettingValue>
      <ChevronRight class="size-3.5 shrink-0 opacity-70 rtl:-scale-x-100" />
    </span>
  </button>
</template>

<style scoped>
.setting-select-highlight {
  color: var(--muted-foreground);
  animation: setting-select-highlight 1.15s ease;
}

.setting-select-highlight :deep(.setting-value) {
  color: inherit;
}

@keyframes setting-select-highlight {
  0%,
  100% {
    color: var(--muted-foreground);
    transform: scale(1);
  }
  16%,
  50% {
    color: var(--primary);
  }
  22% {
    transform: scale(1.08);
  }
  34% {
    transform: scale(1);
  }
  46% {
    transform: scale(1.06);
  }
  58% {
    transform: scale(1);
  }
}
</style>
