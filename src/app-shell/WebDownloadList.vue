<script setup lang="ts">
import { ref } from 'vue'
import { getHostContext, hasHostContext } from '@/hostContext'
import { useLocale } from '@/i18n'
import linuxIcon from '@/assets/linux.svg?url'

const DOWNLOAD_URL = 'https://www.keepcape.com/download'

const platforms = ['windows', 'macos', 'linux', 'android', 'ios' /* , 'chrome' */] as const

type DownloadPlatform = (typeof platforms)[number]

const platformFallback: Record<DownloadPlatform, string> = {
  windows: 'Windows',
  macos: 'macOS',
  linux: 'Linux',
  android: 'Android',
  ios: 'iOS',
  // chrome: 'Browser extension',
}

const { t } = useLocale()
const activePlatform = ref<DownloadPlatform | null>(null)

const platformLabel = (platform: DownloadPlatform) =>
  t(`app.download.platform.${platform}`, platformFallback[platform])

const openDownload = () => {
  if (!hasHostContext()) {
    return
  }
  void getHostContext().urlOpener.openUrl(DOWNLOAD_URL)
}

const showPlatform = (platform: DownloadPlatform) => {
  activePlatform.value = platform
}

const hidePlatform = () => {
  activePlatform.value = null
}
</script>

<template>
  <div
    class="flex w-full flex-col items-center gap-2"
    data-id="web-download-list"
  >
    <p
      class="text-sm text-muted-foreground"
      data-id="web-download-lead"
    >
      {{ t('app.downloadLead', 'Download the app for a better experience.') }}
    </p>
    <div class="flex flex-wrap items-center justify-center gap-1">
      <a
        v-for="platform in platforms"
        :key="platform"
        :href="DOWNLOAD_URL"
        target="_blank"
        rel="noopener noreferrer"
        class="inline-flex size-9 items-center justify-center rounded-md text-foreground/80 transition-colors hover:bg-accent hover:text-foreground"
        :data-id="`web-download-${platform}`"
        :aria-label="platformLabel(platform)"
        @mouseenter="showPlatform(platform)"
        @mouseleave="hidePlatform"
        @focus="showPlatform(platform)"
        @blur="hidePlatform"
        @click.prevent="openDownload"
      >
        <svg
          v-if="platform === 'windows'"
          viewBox="0 0 1024 1024"
          class="size-5"
          aria-hidden="true"
        >
          <path
            fill="#00adef"
            d="M456 484V160.1l-335.9 72V484H456zM512 484h391.8V64.2l-391.8 84V484zM456 540H120.2v251.9l335.9 72V540zM512 540v335.9l391.8 84V540H512z"
          />
        </svg>
        <svg
          v-else-if="platform === 'macos' || platform === 'ios'"
          viewBox="0 0 24 24"
          class="size-5"
          aria-hidden="true"
        >
          <path
            fill="currentColor"
            d="M12.152 6.896c-.948 0-2.415-1.078-3.96-1.04-2.04.027-3.91 1.183-4.961 3.014-2.117 3.675-.546 9.103 1.519 12.09 1.013 1.454 2.208 3.09 3.792 3.039 1.52-.065 2.09-.987 3.935-.987 1.831 0 2.35.987 3.96.948 1.637-.026 2.676-1.48 3.676-2.948 1.156-1.688 1.636-3.325 1.662-3.415-.039-.013-3.182-1.221-3.22-4.857-.026-3.04 2.48-4.494 2.597-4.559-1.429-2.09-3.623-2.324-4.39-2.376-2-.156-3.675 1.09-4.61 1.09zM15.53 3.83c.843-1.012 1.4-2.427 1.245-3.83-1.207.052-2.662.805-3.532 1.818-.78.896-1.454 2.338-1.273 3.714 1.338.104 2.715-.688 3.559-1.701"
          />
        </svg>
        <img
          v-else-if="platform === 'linux'"
          :src="linuxIcon"
          alt=""
          class="size-5 dark:rounded-full dark:bg-white dark:p-px"
        >
        <svg
          v-else-if="platform === 'android'"
          viewBox="0 0 24 24"
          class="size-5"
          aria-hidden="true"
        >
          <path
            fill="#3DDC84"
            d="M17.6 9.48l1.84-3.18c.16-.31.04-.69-.26-.85-.29-.15-.65-.06-.83.22l-1.88 3.24c-2.86-1.21-6.08-1.21-8.94 0L5.65 5.67c-.19-.29-.58-.38-.87-.2-.28.18-.37.54-.22.83L6.4 9.48C3.3 11.25 1.28 14.44 1 18h22c-.28-3.56-2.3-6.75-5.4-8.52z"
          />
          <circle
            cx="7"
            cy="14"
            r="1.25"
            fill="#fff"
          />
          <circle
            cx="17"
            cy="14"
            r="1.25"
            fill="#fff"
          />
        </svg>
        <!--
        <svg
          v-else
          viewBox="0 0 24 24"
          class="size-5"
          aria-hidden="true"
        >
          <path
            fill="#EA4335"
            d="M12 12 3.34 7A10 10 0 0 1 20.66 7Z"
          />
          <path
            fill="#34A853"
            d="M12 12 20.66 7A10 10 0 0 1 12 22Z"
          />
          <path
            fill="#FBBC05"
            d="M12 12 12 22A10 10 0 0 1 3.34 7Z"
          />
          <circle
            cx="12"
            cy="12"
            r="5.6"
            fill="#fff"
          />
          <circle
            cx="12"
            cy="12"
            r="4"
            fill="#4285F4"
          />
        </svg>
        -->
      </a>
    </div>
    <p
      class="h-4 text-xs text-muted-foreground"
      data-id="web-download-platform-name"
    >
      {{ activePlatform ? platformLabel(activePlatform) : '' }}
    </p>
  </div>
</template>
