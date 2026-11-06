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
    :label="t('reader.lineHeight', 'Line height')"
    :min="1"
    :max="3"
    :step="0.01"
    :default-value="defaultValue"
    :default-label="t('reader.resetToDefault', 'Default')"
  />
</template>
