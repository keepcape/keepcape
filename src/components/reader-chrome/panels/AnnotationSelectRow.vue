<script setup lang="ts">
import { Check } from '@lucide/vue'

const props = defineProps<{
  selecting: boolean
  selected: boolean
}>()

const emit = defineEmits<{
  toggle: []
}>()

const onCapture = (event: MouseEvent) => {
  if (!props.selecting) {
    return
  }
  event.preventDefault()
  event.stopPropagation()
  emit('toggle')
}
</script>

<template>
  <div
    class="flex min-w-0 items-start"
    @click.capture="onCapture"
  >
    <span
      v-if="selecting"
      class="mt-3 ms-2 flex size-5 shrink-0 items-center justify-center"
      aria-hidden="true"
    >
      <span
        class="flex size-4 items-center justify-center rounded-full border"
        :class="selected ? 'border-primary bg-primary text-primary-foreground' : 'border-muted-foreground/50'"
      >
        <Check
          v-if="selected"
          class="size-3"
          :stroke-width="2.75"
        />
      </span>
    </span>
    <div class="min-w-0 flex-1">
      <slot />
    </div>
  </div>
</template>
