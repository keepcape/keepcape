<script setup lang="ts">
import { computed } from 'vue'
import {
  Baseline,
  BookA,
  ChevronLeft,
  Highlighter,
  Languages,
  MessageCircleQuestionMark,
  Sparkles,
  SpellCheck2,
  SquarePen,
  Volume2,
} from '@lucide/vue'
import { Button } from '@/components/ui/button'
import SettingGroup from '@/components/reader-settings/SettingGroup.vue'
import SettingSwitch from '@/components/reader-settings/SettingSwitch.vue'
import { useLocale } from '@/i18n'
import { useSettingsStore } from '@/stores'
import { getHostContext } from '@/hostContext'
import type { ReaderChromeField } from '@/settings'
import { THIN_SCROLLBAR_CLASS } from '@/styles/thinScrollbar'
import type { MarkToolbarActionLabels } from './types'

type VisibilityField = Extract<
  ReaderChromeField,
  | 'displayMarkPenInToolbar'
  | 'displayWavyInToolbar'
  | 'displayUnderlineInToolbar'
  | 'displayNoteInToolbar'
  | 'displayTtsInToolbar'
  | 'displayTranslateInToolbar'
  | 'displayExplainPassageInToolbar'
  | 'displayLookupWordInToolbar'
  | 'displayAiInToolbar'
>

const props = defineProps<{
  labels: MarkToolbarActionLabels
}>()

const emit = defineEmits<{
  back: []
}>()

const { t } = useLocale()
const settings = useSettingsStore()
const visibility = computed(() => settings.reader)

const createVisibilityModel = (field: VisibilityField) =>
  computed({
    get: () => visibility.value[field],
    set: (value: boolean) => {
      void settings.patchReader(getHostContext().settings, { [field]: value })
    },
  })

const displayMarkPen = createVisibilityModel('displayMarkPenInToolbar')
const displayWavy = createVisibilityModel('displayWavyInToolbar')
const displayUnderline = createVisibilityModel('displayUnderlineInToolbar')
const displayNote = createVisibilityModel('displayNoteInToolbar')
const displayTts = createVisibilityModel('displayTtsInToolbar')
const displayTranslate = createVisibilityModel('displayTranslateInToolbar')
const displayExplain = createVisibilityModel('displayExplainPassageInToolbar')
const displayLookup = createVisibilityModel('displayLookupWordInToolbar')
const displayAi = createVisibilityModel('displayAiInToolbar')
</script>

<template>
  <div
    class="flex max-h-[min(70vh,480px,var(--mark-panel-max-h,70vh))] w-full max-w-full min-w-0 flex-col overflow-hidden rounded-xl border border-border bg-popover text-popover-foreground shadow-md"
    @pointerdown.stop
  >
    <div class="grid min-h-10 grid-cols-[1fr_auto_1fr] items-center gap-1 px-3 py-1">
      <div class="flex items-center">
        <Button
          type="button"
          size="icon-sm"
          variant="ghost"
          class="size-8"
          :aria-label="t('reader.backToToolbar', 'Back')"
          :title="t('reader.backToToolbar', 'Back')"
          @click.stop="emit('back')"
        >
          <ChevronLeft class="size-4 rtl:-scale-x-100" />
        </Button>
      </div>
      <span class="text-center text-[13px] font-normal leading-[1.4]">
        {{ t('reader.toolbarMenuOptions', 'Menu options') }}
      </span>
      <div class="flex items-center justify-end" />
    </div>

    <p class="px-4 py-2 pb-1 text-xs text-muted-foreground">
      {{ t('reader.toolbarMenuOptionsTip', 'Choose which buttons appear on the toolbar') }}
    </p>

    <div
      class="flex min-h-0 max-h-[min(60vh,400px)] flex-1 flex-col gap-4 overflow-auto px-3 py-3"
      :class="THIN_SCROLLBAR_CLASS"
    >
      <SettingGroup
        divider-class="divide-border/75 shadow-[0_0_2px_rgb(0_0_0_/_0.20)]"
        :title="t('reader.toolbarGroupMarks', 'Highlights & notes')"
      >
        <SettingSwitch
          v-model="displayMarkPen"
          :icon="Highlighter"
          :label="labels.markPen()"
        />
        <SettingSwitch
          v-model="displayWavy"
          :icon="SpellCheck2"
          :label="labels.wavy()"
        />
        <SettingSwitch
          v-model="displayUnderline"
          :icon="Baseline"
          :label="labels.underline()"
        />
        <SettingSwitch
          v-model="displayNote"
          :icon="SquarePen"
          :label="labels.note()"
        />
      </SettingGroup>
      <SettingGroup divider-class="divide-border/75 shadow-[0_0_2px_rgb(0_0_0_/_0.20)]">
        <SettingSwitch
          v-model="displayTts"
          :icon="Volume2"
          :label="t('reader.tts', 'Read aloud')"
        />
      </SettingGroup>
      <SettingGroup
        divider-class="divide-border/75 shadow-[0_0_2px_rgb(0_0_0_/_0.20)]"
        :title="t('reader.toolbarGroupUnderstand', 'Understand')"
      >
        <SettingSwitch
          v-model="displayTranslate"
          :icon="Languages"
          :label="labels.translate()"
        />
        <SettingSwitch
          v-model="displayExplain"
          :icon="MessageCircleQuestionMark"
          :label="labels.explainPassage()"
        />
        <SettingSwitch
          v-model="displayLookup"
          :icon="BookA"
          :label="labels.lookupWord()"
        />
        <SettingSwitch
          v-model="displayAi"
          :icon="Sparkles"
          :icon-stroke-width="1.75"
          :label="labels.askAi()"
        />
      </SettingGroup>
    </div>
  </div>
</template>
