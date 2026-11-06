<script setup lang="ts">
import { PanelResizer } from '@/components/ui/panel-resizer'

const emit = defineEmits<{
  pointerdown: [event: PointerEvent]
}>()
</script>

<template>
  <PanelResizer @pointerdown="emit('pointerdown', $event)" />
</template>
