<script setup lang="ts">
import { useLocale } from '@/i18n'
import SettingSwitch from './SettingSwitch.vue'

const model = defineModel<boolean>({ required: true })

const { t } = useLocale()
</script>

<template>
  <SettingSwitch
    v-model="model"
    :label="t('reader.textIndent', 'First-line indent')"
  />
</template>
