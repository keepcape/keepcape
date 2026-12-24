<script setup lang="ts">
import { computed } from 'vue'
import { Button } from '@/components/ui/button'
import { AppModal } from '@/components/ui/overlay'
import { useLocale } from '@/i18n'
import {
  confirmDownloadedUpdate,
  dismissDownloadedUpdate,
} from '@/app-shell/appUpdatePrompt'
import { useAppUpdatePrompt } from './useAppUpdatePrompt'

const { t } = useLocale()
const { isUpdateReady, downloadedUpdateVersion } = useAppUpdatePrompt()
const isOpen = computed(() => isUpdateReady.value)
const message = computed(() => {
  const version = downloadedUpdateVersion.value
  if (!version) {
    return t('app.updateReadyNoVersion', 'A new version has been downloaded. Install it now?')
  }
  return t('app.updateReady', 'Version {version} has been downloaded. Install it now?', {
    version,
  })
})

const onInstall = () => {
  void confirmDownloadedUpdate()
}
</script>

<template>
  <AppModal
    :open="isOpen"
    overlay-id="app-update-ready-dialog"
    panel-class="w-[min(400px,100%)]"
    @close="dismissDownloadedUpdate"
  >
    <h2 class="mb-2 text-sm font-medium">
      {{ t('app.updateReadyTitle', 'Update ready') }}
    </h2>
    <p class="text-sm text-muted-foreground">
      {{ message }}
    </p>
    <div class="mt-4 flex justify-end gap-2">
      <Button
        type="button"
        size="sm"
        variant="ghost"
        data-id="app-update-ready-later"
        @click="dismissDownloadedUpdate"
      >
        {{ t('app.updateLater', 'Later') }}
      </Button>
      <Button
        type="button"
        size="sm"
        data-id="app-update-ready-install"
        @click="onInstall"
      >
        {{ t('app.updateInstall', 'Install now') }}
      </Button>
    </div>
  </AppModal>
</template>
