<script setup lang="ts">
import { computed } from 'vue'
import { formatDisplayDate } from '@/lib/formatDisplayDate'
import { getHostContext, hasHostContext } from '@/hostContext'
import { useLocale } from '@/i18n'
import { linkifyUpgradeLine, splitUpgradeLines, type UpgradeLog } from './upgradeLog'

const props = defineProps<{
  logs: UpgradeLog[]
}>()

const { t, language } = useLocale()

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
      v-for="item in items"
      :key="item.version"
      class="flex flex-col gap-1.5"
      :data-id="`changelog-item-${item.version}`"
    >
      <h3 class="text-sm font-semibold">
        {{ t('userCenter.changelogVersion', 'Version {version}', { version: item.version }) }}
      </h3>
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
