<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import type { ClassValue } from 'clsx'
import { ChevronsUpDown } from '@lucide/vue'
import { popFromTriggerClass, useDismissOnOutside, useHistoryLayer, useReaderOverlayMenu } from '@/composables'
import { cn } from '@/lib/utils'
import { SettingHint, SettingLabel, SettingValue } from '@/components/ui/setting-text'

type SelectOption = {
  value: string
  label: string
}

const props = defineProps<{
  label: string
  description?: string
  options: SelectOption[]
  disabled?: boolean
  highlight?: boolean
  /** Compact row for tight lists: less padding, and the current value is capped so the label is not limited to 40%. */
  dense?: boolean
  class?: ClassValue
}>()

const emit = defineEmits<{
  highlightEnd: []
}>()

const model = defineModel<string>({ required: true })
const isOpen = ref(false)
const triggerEl = ref<HTMLElement | null>(null)
const {
  menuEl,
  menuStyle,
  menuAbove,
  rootEl,
  triggerDir,
  syncMenuPosition,
} = useReaderOverlayMenu(triggerEl)

useHistoryLayer(isOpen, () => {
  isOpen.value = false
})

useDismissOnOutside({
  isOpen,
  getRoots: () => [triggerEl.value, menuEl.value],
  onDismiss: () => {
    isOpen.value = false
  },
})

const selectedLabel = computed(
  () => props.options.find((option) => option.value === model.value)?.label ?? model.value,
)

const menuClass = computed(() =>
  cn(
    'thin-scrollbar flex min-w-32 flex-col gap-1 overflow-y-auto rounded-md border bg-popover p-2 text-foreground shadow-md',
    rootEl.value
      ? popFromTriggerClass(menuAbove.value)
      : 'pop-scale pop-origin-top-end absolute end-0 top-full z-50 mt-1 max-h-60',
  ),
)

const scrollSelectedIntoView = () => {
  const selected = menuEl.value?.querySelector<HTMLElement>('[aria-selected="true"]')
  selected?.scrollIntoView?.({ block: 'nearest' })
}

const toggle = async () => {
  if (props.disabled) {
    return
  }
  isOpen.value = !isOpen.value
  if (!isOpen.value) {
    return
  }
  if (rootEl.value) {
    await syncMenuPosition({ gap: 4, maxHeight: 240, zIndex: '80' })
  } else {
    await nextTick()
  }
  scrollSelectedIntoView()
}

const select = (value: string) => {
  model.value = value
  isOpen.value = false
}

const onHighlightEnd = (event: AnimationEvent) => {
  if (event.target !== event.currentTarget) {
    return
  }
  emit('highlightEnd')
}
</script>

<template>
  <div
    class="relative"
    :class="disabled ? 'pointer-events-none opacity-50' : ''"
  >
    <button
      ref="triggerEl"
      type="button"
      :class="cn(
        'flex w-full flex-col rounded text-start hover:bg-accent',
        dense ? 'gap-2 px-2 py-0.5' : 'gap-0.5 px-3 py-3',
        isOpen ? 'bg-accent' : '',
        props.class,
      )"
      :disabled="disabled"
      :aria-expanded="isOpen"
      @click="toggle"
    >
      <span
        class="flex w-full items-center justify-between"
        :class="dense ? 'gap-2' : 'gap-3'"
      >
        <span
          class="flex min-w-0 items-center gap-3 text-start"
          :class="dense ? 'py-1.5' : 'max-w-[40%]'"
        >
          <slot name="icon" />
          <SettingLabel class="truncate" :title="label">{{ label }}</SettingLabel>
        </span>
        <span
          class="inline-flex min-w-0 items-center gap-1 overflow-hidden"
          :class="[
            dense ? 'max-w-[70%] px-2 py-1.5' : 'flex-1 origin-center justify-end',
            highlight ? 'setting-select-highlight' : 'text-muted-foreground/80',
          ]"
          @animationend="onHighlightEnd"
        >
          <SettingValue class="min-w-0 truncate" :title="selectedLabel">{{ selectedLabel }}</SettingValue>
          <ChevronsUpDown class="size-3.5 shrink-0 opacity-70" />
        </span>
      </span>
      <SettingHint
        v-if="description"
        class="mt-0.5 w-4/5 text-start"
      >{{ description }}</SettingHint>
    </button>
    <Teleport
      :disabled="!rootEl"
      :to="rootEl ?? 'body'"
    >
      <Transition name="pop-scale">
        <div
          v-if="isOpen"
          ref="menuEl"
          :class="menuClass"
          :dir="rootEl ? triggerDir : undefined"
          :style="rootEl ? menuStyle : undefined"
          :data-reader-overlay="rootEl ? '' : undefined"
          @pointerdown.stop
        >
          <button
            v-for="option in options"
            :key="option.value"
            class="flex w-full rounded px-2 py-1.5 text-start text-sm hover:bg-accent"
            :class="model === option.value ? 'bg-accent' : ''"
            :aria-selected="model === option.value"
            type="button"
            :data-id="`app-select-${option.value}`"
            @click="select(option.value)"
          >
            {{ option.label }}
          </button>
        </div>
      </Transition>
    </Teleport>
  </div>
</template>

<style scoped>
.setting-select-highlight {
  color: var(--muted-foreground);
  animation: setting-select-highlight 1.15s ease;
}

.setting-select-highlight :deep(.setting-value) {
  color: inherit;
}

@keyframes setting-select-highlight {
  0%,
  100% {
    color: var(--muted-foreground);
    transform: scale(1);
  }
  16%,
  50% {
    color: var(--primary);
  }
  22% {
    transform: scale(1.08);
  }
  34% {
    transform: scale(1);
  }
  46% {
    transform: scale(1.06);
  }
  58% {
    transform: scale(1);
  }
}
</style>
