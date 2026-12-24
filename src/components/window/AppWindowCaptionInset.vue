<script setup lang="ts">
import { getHostContext, hasHostContext } from '@/hostContext'
import { useAppWindowControls } from '@/composables/useAppWindowControls'
import { MACOS_TRAFFIC_LIGHT_INSET_PX } from '@/window/macosCaption'

const props = withDefaults(
  defineProps<{
    visible?: boolean
  }>(),
  { visible: true },
)

const { needsCaptionInset } = useAppWindowControls(
  hasHostContext()
    ? { appWindow: getHostContext().appWindow, device: getHostContext().device }
    : undefined,
)
</script>

<template>
  <div
    v-if="needsCaptionInset && props.visible"
    class="shrink-0"
    :style="{ width: `${MACOS_TRAFFIC_LIGHT_INSET_PX}px` }"
    data-id="app-window-caption-inset"
    aria-hidden="true"
  />
</template>
