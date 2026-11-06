<script setup lang="ts">
import { computed } from 'vue'
import { RouterView } from 'vue-router'
import { ConfigProvider } from 'reka-ui'
import { useLocale } from '@/i18n'
import { resolveUiTextDirection } from '@/components/reader-chrome/textDirection'

const { language } = useLocale()
const uiDir = computed(() => {
  void language.value
  return resolveUiTextDirection()
})
</script>

<template>
  <ConfigProvider :dir="uiDir">
    <div class="h-full w-full">
      <RouterView />
    </div>
  </ConfigProvider>
</template>
