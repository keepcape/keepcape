<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue'
import { RouterView } from 'vue-router'
import { ConfigProvider } from 'reka-ui'
import VaultGate from '@/components/vault/VaultGate.vue'
import { provideLocale } from '@/i18n'
import { resolveUiLanguage } from '@/i18n/resolveUiLanguage'
import { resolveUiTextDirection } from '@/components/reader-chrome/textDirection'
import { getHostContext, hasHostContext } from '@/hostContext'
import { useSettingsStore } from '@/stores'

if (!hasHostContext()) {
  throw new Error('Locale is not provided')
}
const host = getHostContext()
const localePorts = {
  locale: host.locale,
  device: host.device,
}
provideLocale(localePorts)
const settingsStore = useSettingsStore()
const syncSettings = () => settingsStore.applySnapshot(host.settings, host.device)
syncSettings()
host.settings.subscribe(() => {
  syncSettings()
})

const language = ref(resolveUiLanguage(localePorts))
const stopLanguage = host.locale.onLanguageChange(() => {
  language.value = resolveUiLanguage(localePorts)
})
onBeforeUnmount(stopLanguage)

const uiDir = computed(() => {
  void language.value
  return resolveUiTextDirection()
})
</script>

<template>
  <ConfigProvider :dir="uiDir">
    <div class="h-full w-full">
      <VaultGate>
        <RouterView />
      </VaultGate>
    </div>
  </ConfigProvider>
</template>
