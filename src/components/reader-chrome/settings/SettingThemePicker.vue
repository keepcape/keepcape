<script setup lang="ts">
import { EventNames, type Reader, type Theme } from '@foxycape/core/kernal'
import { Check } from '@lucide/vue'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { getHostContext, hasHostContext } from '@/hostContext'
import { useLocale } from '@/i18n'
import { useSettingsStore } from '@/stores'
import { DEFAULT_THEME_NAME, listBuiltThemes, resolveHostReaderThemeName } from '@/theme'
import SettingSwitch from './SettingSwitch.vue'

const props = defineProps<{
  reader: Reader | null
}>()

const { t } = useLocale()
const settings = useSettingsStore()
const themes = listBuiltThemes()
const liveThemeName = ref(DEFAULT_THEME_NAME)
let unbind: (() => void) | undefined

const followSystem = computed(() => settings.appearance.followSystemReaderTheme)

const currentThemeName = computed(() => {
  if (props.reader) {
    return liveThemeName.value
  }
  return resolveHostReaderThemeName(
    hasHostContext()
      ? { settings: getHostContext().settings, device: getHostContext().device }
      : undefined,
  )
})

const syncTheme = () => {
  liveThemeName.value = props.reader?.options.themeName || DEFAULT_THEME_NAME
}

const persistAppearance = async (followSystemReaderTheme: boolean, readerThemeName?: string) => {
  if (!hasHostContext()) {
    return false
  }
  await settings.patchAppearance(getHostContext().settings, {
    followSystemReaderTheme,
    ...(readerThemeName ? { readerThemeName } : {}),
  })
  return true
}

const onFollowSystem = async (value: boolean) => {
  await persistAppearance(value)
}

const selectTheme = async (name: string) => {
  if (!followSystem.value && name === currentThemeName.value) {
    return
  }
  if (await persistAppearance(false, name)) {
    return
  }
  if (props.reader && name !== props.reader.options.themeName) {
    await props.reader.changeTheme(name)
  }
}

const bindReader = (reader: Reader | null) => {
  unbind?.()
  unbind = undefined
  syncTheme()
  if (!reader?.events) {
    return
  }
  const onThemeChange = (theme: Theme) => {
    liveThemeName.value = theme?.name || reader.options.themeName || DEFAULT_THEME_NAME
  }
  reader.events.on(EventNames.ThemeChange, onThemeChange)
  unbind = () => {
    reader.events.off(EventNames.ThemeChange, onThemeChange)
  }
}

watch(
  () => props.reader,
  (reader) => {
    bindReader(reader)
  },
  { immediate: true },
)

onBeforeUnmount(() => {
  unbind?.()
})
</script>

<template>
  <SettingSwitch
    :model-value="followSystem"
    :label="t('reader.followSystem', 'Follow app')"
    @update:model-value="onFollowSystem"
  />
  <div class="flex items-center justify-between gap-2 px-3 py-2.5">
    <button
      v-for="theme in themes"
      :key="theme.name"
      class="flex size-8 shrink-0 items-center justify-center"
      type="button"
      :aria-pressed="currentThemeName === theme.name"
      :aria-label="theme.title"
      :title="theme.title"
      @click="selectTheme(theme.name)"
    >
      <span
        class="flex size-7 origin-center items-center justify-center rounded-full transition-transform duration-150 ease-out hover:scale-[calc(8/7)]"
        :style="[{ backgroundColor: theme.themeRepresentativeColor },{ backgroundColor:currentThemeName!='default'&&theme.colorMode=='light' ? '#fff' : theme.themeRepresentativeColor }]"
      >
        <Check
          v-if="currentThemeName === theme.name"
          class="size-3.5"
          :stroke-width="2.75"
          :style="{ color: theme.colorMode === 'dark' ? '#fff' : '#222' }"
        />
      </span>
    </button>
  </div>
</template>
