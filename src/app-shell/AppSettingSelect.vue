<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import { ChevronsUpDown } from '@lucide/vue'
import { useAdaptiveChrome, useDismissOnOutside, useHistoryLayer } from '@/composables'
import { cn } from '@/lib/utils'
import { THIN_SCROLLBAR_CLASS } from '@/styles/thinScrollbar'

type SelectOption = {
  value: string
  label: string
}

const props = withDefaults(
  defineProps<{
    label: string
    options: SelectOption[]
    class?: string
    variant?: 'inline' | 'row'
  }>(),
  { variant: 'inline' },
)

const model = defineModel<string>({ required: true })
const isOpen = ref(false)
const triggerEl = ref<HTMLElement | null>(null)
const menuEl = ref<HTMLElement | null>(null)
const menuStyle = ref<Record<string, string>>({})
const { isCoarsePointer } = useAdaptiveChrome()
const isRow = computed(() => props.variant === 'row')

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

const placeMenu = () => {
  const trigger = triggerEl.value
  if (!trigger) {
    return
  }
  const rect = trigger.getBoundingClientRect()
  const isRtl = getComputedStyle(trigger).direction === 'rtl'
  menuStyle.value = {
    position: 'fixed',
    top: `${rect.bottom + 4}px`,
    zIndex: '80',
    minWidth: '8rem',
    ...(isRtl
      ? { left: `${rect.left}px` }
      : { right: `${Math.max(0, window.innerWidth - rect.right)}px` }),
  }
}

const toggle = async () => {
  isOpen.value = !isOpen.value
  if (!isOpen.value || !isRow.value) {
    return
  }
  await nextTick()
  placeMenu()
}

const select = (value: string) => {
  model.value = value
  isOpen.value = false
}
</script>

<template>
  <div
    ref="triggerEl"
    :class="
      cn(
        isRow
          ? 'flex gap-2 w-full items-stretch px-3 py-1.5 text-start text-sm hover:bg-foreground/5'
          : 'relative flex items-center justify-between gap-2 px-2 py-0.5',
        isRow && isOpen ? 'bg-foreground/5' : '',
        isRow && isCoarsePointer ? 'min-h-11' : '',
        props.class,
      )
    "
    @click="isRow ? toggle() : undefined"
  >
    <button
      v-if="isRow"
      type="button"
      class="flex min-h-8 min-w-0 items-center gap-3 text-start"
      :aria-expanded="isOpen"
      @click.stop="toggle"
    >
      <span class="flex min-h-8 shrink-0 items-center">
        <slot name="icon" />
      </span>
      <span class="min-h-8 min-w-0 leading-8 truncate">{{ label }}</span>
    </button>
    <span
      v-else
      class="flex min-w-0 items-center gap-3 py-1.5 text-start text-sm"
    >
      <slot name="icon" />
      <span class="truncate">{{ label }}</span>
    </span>
    <button
      class="inline-flex min-w-0 items-center gap-1 text-sm text-muted-foreground"
      :class="
        isRow
          ? 'min-h-8 flex-1 justify-end'
          : ['max-w-[70%] rounded px-2 py-1.5 hover:bg-accent', isOpen ? 'bg-accent' : '']
      "
      type="button"
      :aria-expanded="isRow ? undefined : isOpen"
      @click.stop="toggle"
    >
      <span
        class="truncate"
        :class="isRow ? 'min-h-8 min-w-0 leading-8' : ''"
      >{{ selectedLabel }}</span>
      <ChevronsUpDown class="size-3.5 shrink-0 opacity-70" />
    </button>
    <Teleport
      to="body"
      :disabled="!isRow"
    >
      <Transition name="pop-scale">
        <div
          v-if="isOpen"
          ref="menuEl"
          :class="[
            THIN_SCROLLBAR_CLASS,
            'pop-scale pop-origin-top-end z-50 mt-1 flex max-h-60 min-w-32 flex-col gap-1 overflow-y-auto rounded-md border bg-popover p-2 text-foreground shadow-md',
            isRow ? 'fixed' : 'absolute end-0 top-full',
          ]"
          :style="isRow ? menuStyle : undefined"
          @pointerdown.stop
        >
          <button
            v-for="option in options"
            :key="option.value"
            class="flex min-h-8 w-full items-center rounded px-2 py-1.5 text-start text-sm hover:bg-accent"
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
