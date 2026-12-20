<script setup lang="ts">
import { computed } from 'vue'
import { Button } from '@/components/ui/button'
import SettingSwitch from '@/components/reader-chrome/settings/SettingSwitch.vue'
import AppModal from '@/components/ui/overlay/AppModal.vue'
import { canExportMarkdownFile } from '@/export/annotationExport'
import { useLocale } from '@/i18n'
import { useSettingsStore } from '@/stores'
import { getHostContext } from '@/hostContext'

defineProps<{
  busy?: boolean
}>()

const open = defineModel<boolean>('open', { default: false })

const emit = defineEmits<{
  confirm: []
  copy: []
}>()

const { t } = useLocale()
const settings = useSettingsStore()

const includeIcon = computed({
  get: () => settings.reader.exportAnnotationIcon,
  set: (value: boolean) => {
    void settings.patchReader(getHostContext().settings, { exportAnnotationIcon: value })
  },
})

const includeTime = computed({
  get: () => settings.reader.exportAnnotationTime,
  set: (value: boolean) => {
    void settings.patchReader(getHostContext().settings, { exportAnnotationTime: value })
  },
})

const includeLocation = computed({
  get: () => settings.reader.exportAnnotationLocation,
  set: (value: boolean) => {
    void settings.patchReader(getHostContext().settings, { exportAnnotationLocation: value })
  },
})
</script>

<template>
  <AppModal
    :open="open"
    panel-class="w-[min(420px,calc(100%-2rem))]"
    data-reader-overlay
    @close="open = false"
  >
    <div class="flex flex-col gap-1">
      <h2 class="px-3 text-base font-medium">
        {{ t('reader.annotationExportMarkdown', 'Export Markdown') }}
      </h2>
      <SettingSwitch
        v-model="includeIcon"
        :label="t('reader.annotationExportIcon', 'Keep icons')"
        :description="t('reader.annotationExportIconHint', 'Keep the icon only on items that already have one')"
      />
      <SettingSwitch
        v-model="includeTime"
        :label="t('reader.annotationExportTime', 'Include updated time')"
        :description="t('reader.annotationExportTimeHint', 'Show the local date and time')"
      />
      <SettingSwitch
        v-model="includeLocation"
        :label="t('reader.annotationExportLocation', 'Include page or progress')"
        :description="t('reader.annotationExportLocationHint', 'Show the page number or reading progress')"
      />
      <div class="flex justify-end gap-2 px-3 pt-2">
        <Button
          v-if="canExportMarkdownFile({ device: getHostContext().device, appWindow: getHostContext().appWindow })"
          type="button"
          size="sm"
          variant="outline"
          :disabled="busy"
          @click="emit('confirm')"
        >
          {{ t('reader.annotationSaveMarkdown', 'Save Markdown') }}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="default"
          :disabled="busy"
          @click="emit('copy')"
        >
          {{ t('reader.annotationCopyMarkdown', 'Copy Markdown') }}
        </Button>
      </div>
    </div>
  </AppModal>
</template>
