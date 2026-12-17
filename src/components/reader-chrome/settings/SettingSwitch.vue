<script setup lang="ts">
import { computed, useAttrs, type Component } from 'vue'
import { cn } from '@/lib/utils'
import type { ClassValue } from 'clsx'
import { SettingHint, SettingLabel } from '@/components/ui/setting-text'

defineOptions({ inheritAttrs: false })

const props = defineProps<{
  label: string
  description?: string
  badge?: string
  disabled?: boolean
  icon?: Component
  iconStrokeWidth?: number
  class?: ClassValue
}>()

const attrs = useAttrs()
const model = defineModel<boolean>({ required: true })

const rootClass = computed(() =>
  cn(
    'flex items-center justify-between gap-3 px-3 py-3',
    props.disabled && 'pointer-events-none opacity-50',
    props.class,
  ),
)

const toggle = () => {
  if (props.disabled) {
    return
  }
  model.value = !model.value
}
</script>

<template>
  <div
    v-bind="attrs"
    :class="rootClass"
  >
    <span class="flex min-w-0 items-center gap-2">
      <component
        v-if="icon"
        :is="icon"
        class="size-4 shrink-0 text-muted-foreground"
        :stroke-width="iconStrokeWidth"
      />
      <span class="min-w-0">
        <SettingLabel class="block">
          {{ label }}
          <sup
            v-if="badge"
            class="ms-0.5 text-[0.65em] font-semibold tracking-wide text-primary"
          >{{ badge }}</sup>
        </SettingLabel>
        <SettingHint
          v-if="description"
          class="mt-0.5 block"
        >{{ description }}</SettingHint>
      </span>
    </span>
    <button
      class="-m-1.5 inline-flex h-8 w-12 shrink-0 items-center justify-center"
      type="button"
      role="switch"
      :aria-checked="model"
      :disabled="disabled"
      @click="toggle"
    >
      <span
        class="pointer-events-none relative h-5 w-9 rounded-full transition-colors"
        :class="model ? 'bg-brand-primary' : 'bg-muted-foreground/35'"
      >
        <span
          class="absolute top-0.5 size-4 rounded-full bg-brand-primary-foreground shadow-sm transition-[inset-inline-start]"
          :class="model ? 'start-[calc(100%-1.125rem)]' : 'start-0.5'"
        />
      </span>
    </button>
  </div>
</template>
