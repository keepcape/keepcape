<script setup lang="ts">
import { computed } from 'vue'
import { AppConstants } from '@/AppConstants'
import { Button } from '@/components/ui/button'
import { useAdaptiveChrome } from '@/composables'
import { formatDisplayDate } from '@/lib/formatDisplayDate'
import { getHostContext, hasHostContext } from '@/hostContext'
import { useLocale } from '@/i18n'
import {
  linkifyUpgradeLine,
  newestUpgradeVersion,
  splitUpgradeLines,
  toVersionNumber,
  type UpgradeLog,
} from '@/updater/upgradeLog'

const props = withDefaults(
  defineProps<{
    logs: UpgradeLog[]
    downloadHref?: string
  }>(),
  { downloadHref: '' },
)

const { t, language } = useLocale()
const { isCoarsePointer } = useAdaptiveChrome()

const downloadIndex = computed(() => {
  const href = props.downloadHref.trim()
  if (!href) {
    return -1
  }
  const newest = newestUpgradeVersion(props.logs)
  if (toVersionNumber(AppConstants.version) >= toVersionNumber(newest)) {
    return -1
  }
  return props.logs.findIndex((log) => log.version === newest)
})

const onOpenLink = (href: string) => {
  if (!hasHostContext()) {
    window.open(href, '_blank', 'noopener,noreferrer')
    return
  }
  void getHostContext().urlOpener.openUrl(href)
}

const items = computed(() =>
  props.logs.map((log) => {
    const date = log.createTime
      ? formatDisplayDate(log.createTime, {
          locale: language.value,
          todayLabel: t('reader.dateToday', 'Today'),
          yesterdayLabel: t('reader.dateYesterday', 'Yesterday'),
        })
      : undefined
    return {
      version: log.version,
      date,
      lines: splitUpgradeLines(log.contents).map((line) => linkifyUpgradeLine(line)),
    }
  }),
)
</script>

<template>
  <div
    class="flex flex-col gap-6"
    data-id="changelog-list"
  >
    <article
      v-for="(item, index) in items"
      :key="item.version"
      class="flex flex-col gap-1.5"
      :data-id="`changelog-item-${item.version}`"
    >
      <h3 class="text-sm font-semibold">
        {{ t('userCenter.changelogVersion', 'Version {version}', { version: item.version }) }}
      </h3>
      <Button
        v-if="index === downloadIndex"
        type="button"
        variant="outline"
        class="relative z-20 w-fit"
        :class="isCoarsePointer ? 'min-h-11' : ''"
        data-id="changelog-item-download"
        @click="onOpenLink(props.downloadHref)"
      >
        {{ t('userCenter.changelogDownload', 'Download the latest version') }}
      </Button>
      <p
        v-if="item.date?.label"
        class="text-xs text-muted-foreground"
        :title="item.date.title"
        data-id="changelog-item-date"
      >
        {{ item.date.label }}
      </p>
      <p
        v-for="(parts, lineIndex) in item.lines"
        :key="`${item.version}-${lineIndex}`"
        class="text-sm leading-6"
      >
        <template
          v-for="(part, partIndex) in parts"
          :key="`${item.version}-${lineIndex}-${partIndex}`"
        >
          <a
            v-if="part.type === 'link'"
            class="break-all text-primary underline-offset-2 hover:underline"
            :href="part.href"
            target="_blank"
            rel="noopener noreferrer"
            @click.prevent="onOpenLink(part.href)"
          >{{ part.text }}</a>
          <span v-else>{{ part.text }}</span>
        </template>
      </p>
    </article>
  </div>
</template>
