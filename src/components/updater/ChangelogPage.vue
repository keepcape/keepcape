<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { LoaderCircle } from '@lucide/vue'
import { AppConstants } from '@/AppConstants'
import { getHostContext, hasHostContext } from '@/hostContext'
import { toAiTranslatorDeps } from '@/hostPorts'
import { THIN_SCROLLBAR_CLASS } from '@/styles/thinScrollbar'
import { useLocale } from '@/i18n'
import ChangelogList from './ChangelogList.vue'
import ChangelogRequestFeature from './ChangelogRequestFeature.vue'
import { useUpgradeLog } from './useUpgradeLog'

const { t } = useLocale()
const { logs, isLoading, hasError, isEmpty, loadLatest } = useUpgradeLog(
  hasHostContext() ? getHostContext().apiClient : undefined,
  hasHostContext() ? { translator: toAiTranslatorDeps(getHostContext()) } : undefined,
)
const currentVersion = AppConstants.version
const downloadHref = ref('')

onMounted(() => {
  void loadLatest()
  if (!hasHostContext()) {
    return
  }
  void getHostContext().resolveAppPackageHref?.().then((href) => {
    downloadHref.value = href?.trim() ?? ''
  })
})
</script>

<template>
  <div
    class="flex min-h-0 flex-1 flex-col"
    data-id="user-center-changelog"
  >
    <div
      class="min-h-0 flex-1 overflow-y-auto px-4 py-4"
      :class="[
        isEmpty ? 'flex flex-col' : THIN_SCROLLBAR_CLASS,
        !isLoading && !hasError && !isEmpty ? 'pb-20' : '',
      ]"
    >
      <div
        class="mx-auto flex w-full max-w-[45em] flex-col gap-6"
        :class="isEmpty ? 'h-full justify-center' : ''"
      >
        <div
          v-if="isLoading"
          class="flex min-h-24 items-center justify-center text-sm text-muted-foreground"
          data-id="user-center-changelog-loading"
        >
          <LoaderCircle class="size-4 animate-spin" />
          <span class="ms-2">{{ t('userCenter.changelogLoading', 'Loading…') }}</span>
        </div>
        <p
          v-else-if="hasError"
          class="px-1 text-sm text-muted-foreground"
          data-id="user-center-changelog-error"
        >
          {{ t('userCenter.changelogFailed', 'Could not load the changelog.') }}
        </p>
        <div
          v-else-if="isEmpty"
          class="flex flex-col items-center justify-center gap-4 px-1 text-center"
          data-id="user-center-changelog-empty"
        >
          <p
            class="text-sm font-medium"
            data-id="user-center-changelog-empty-version"
          >
            {{ t('userCenter.changelogVersion', 'Version {version}', { version: currentVersion }) }}
          </p>
          <ChangelogRequestFeature centered />
        </div>
        <ChangelogList
          v-else
          :logs="logs"
          :download-href="downloadHref"
        />
      </div>
    </div>
    <div
      v-if="!isLoading && !hasError && !isEmpty"
      class="pointer-events-none absolute inset-x-0 bottom-0 z-10 flex justify-center px-4 pb-[calc(var(--safe-gutter)+var(--safe-b))]"
      data-id="user-center-changelog-request"
    >
      <div class="pointer-events-auto">
        <ChangelogRequestFeature floating />
      </div>
    </div>
  </div>
</template>
