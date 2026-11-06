<script setup lang="ts">
import { computed } from 'vue'
import type { IMarker } from '@/mark/IMarker'
import type { Mark } from '@/mark/Mark'
import { cn } from '@/lib/utils'
import { getMarkListTextStyle } from '@/mark/markStyles'
import ExpandableText from './ExpandableText.vue'

const props = defineProps<{
  mark: Mark
  getMarker: () => IMarker | undefined
}>()

const emit = defineEmits<{
  click: []
  resized: []
}>()

const displayText = computed(() => props.mark.text || '')
const previewUrl = computed(() => props.mark.thumbnail || '')

const markColor = computed(() => {
  const styleName = props.mark.styleName
  return (
    props.mark.customColor ||
    props.getMarker()?.getDefaultColor(props.mark.type, styleName) ||
    '#ffff00'
  )
})

const textStyle = computed(() =>
  getMarkListTextStyle(props.mark.styleName, markColor.value),
)

const textBoxClass =
  'm-0 h-auto min-h-0 w-full max-w-full cursor-pointer whitespace-normal break-words  border-0 bg-transparent p-0 text-start shadow-none'
</script>

<template>
  <ExpandableText
    :persist-id="`mark-source:${mark.markId}`"
    :text="displayText"
    :class="cn(textBoxClass, 'text-sm font-normal leading-[1.55] text-foreground')"
    @click="emit('click')"
    @expanded-change="emit('resized')"
  >
    <img
      v-if="previewUrl"
      class="float-start mb-1 me-2 block max-h-[72px] max-w-[72px] rounded object-contain"
      :src="previewUrl"
      alt=""
    >
    <span
      v-if="displayText"
      class="inline border-0 bg-transparent box-decoration-clone break-words [overflow-wrap:anywhere]"
      :style="textStyle"
    >{{ displayText }}</span>
  </ExpandableText>
</template>
