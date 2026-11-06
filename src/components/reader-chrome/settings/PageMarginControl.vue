<script setup lang="ts">
import { useLocale } from '@/i18n'
import SettingSlider from './SettingSlider.vue'

defineProps<{
  defaultValue: number
}>()

const model = defineModel<number>({ required: true })

const { t } = useLocale()
</script>

<template>
  <SettingSlider
    v-model="model"
    :label="t('reader.pageMargin', 'Page margin')"
    :min="0"
    :max="100"
    :step="1"
    :default-value="defaultValue"
    :default-label="t('reader.resetToDefault', 'Default')"
  />
</template>
