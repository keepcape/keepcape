<script setup lang="ts">
import { computed } from 'vue'
import { ExternalLink } from '@lucide/vue'
import { AppConstants } from '@/AppConstants'
import { getHostContext, hasHostContext } from '@/hostContext'
import { useLocale } from '@/i18n'
import logoSrc from '@/assets/logo.svg?url'
import WebDownloadList from './WebDownloadList.vue'

const OFFICIAL_SITE_URL = 'https://www.keepcape.com/'

const { t } = useLocale()

const showPlatformDownloads = computed(() => {
  if (!hasHostContext()) {
    return false
  }
  const device = getHostContext().device
  if (device.getHostType() === 'web') {
    return true
  }
  if (device.getDeviceType() !== 'desktop') {
    return false
  }
  const os = device.getOS(true)?.toLowerCase() ?? ''
  return os !== 'macos' && os !== 'mac' && os !== 'osx'
})

const onOpenWebsite = () => {
  if (!hasHostContext()) {
    window.open(OFFICIAL_SITE_URL, '_blank', 'noopener,noreferrer')
    return
  }
  void getHostContext().urlOpener.openUrl(OFFICIAL_SITE_URL)
}
</script>

<template>
  <div
    class="flex h-full min-h-0 flex-col items-center justify-center gap-4 overflow-y-auto px-8 py-8 text-center"
    data-id="app-about-panel"
  >
    <div class="flex items-center gap-2.5">
      <img
        :src="logoSrc"
        alt=""
        class="size-10 shrink-0"
        aria-hidden="true"
      >
      <div class="flex flex-col items-start gap-0.5 text-start">
        <span class="min-h-8 leading-8 text-lg font-medium">{{ t('app.title', 'Keepcape') }}</span>
        <p
          class="text-xs text-muted-foreground"
          data-id="app-about-version"
        >
          {{ t('app.version', 'Version {version}', { version: AppConstants.version }) }}
        </p>
      </div>
    </div>
    <p class="max-w-xs text-sm leading-relaxed text-muted-foreground">
      {{ t('app.slogan', 'Make clear what you don\'t understand.') }}
    </p>
    <button
      class="group inline-flex min-h-8 items-center gap-1 text-sm text-muted-foreground"
      type="button"
      data-id="app-about-website"
      @click="onOpenWebsite"
    >
      <span class="min-h-8 leading-8 underline-offset-4 group-hover:underline">
        {{ t('bookshelf.emptyWebsite', 'See the full introduction') }}
      </span>
      <ExternalLink
        class="size-3.5 shrink-0"
        aria-hidden="true"
      />
    </button>
    <WebDownloadList v-if="showPlatformDownloads" />
  </div>
</template>
