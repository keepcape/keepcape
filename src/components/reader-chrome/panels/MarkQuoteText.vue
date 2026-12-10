<script setup lang="ts">
import { computed } from 'vue'
import type { IMarker } from '@/services/mark/IMarker'
import type { Mark } from '@/services/mark/Mark'
import { cn } from '@/lib/utils'
import { getMarkListTextStyle } from '@/services/mark/markStyles'
import ExpandableText from './ExpandableText.vue'

const props = defineProps<{
  mark: Mark
  getMarker: () => IMarker | undefined
  plain?: boolean
  muted?: boolean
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

const showsQuoteStyle = computed(() => !props.plain && props.mark.type === 'drawline')

const textStyle = computed(() =>
  showsQuoteStyle.value
    ? getMarkListTextStyle(props.mark.styleName, markColor.value)
    : {},
)

const isMarkPen = computed(() => {
  if (!showsQuoteStyle.value) {
    return false
  }
  const styleName = props.mark.styleName
  return styleName === 'mark_pen' || styleName.startsWith('mark_pen')
})

const blockStyle = computed(() =>
  isMarkPen.value
    ? { ...textStyle.value, borderRadius: '4px' }
    : undefined,
)

const textBoxClass =
  'm-0 h-auto min-h-0 w-full max-w-full cursor-pointer whitespace-normal break-words  border-0 bg-transparent p-0 text-start shadow-none'
</script>

<template>
  <ExpandableText
    :persist-id="`mark-source:${mark.markId}`"
    :text="displayText"
    :class="cn(
      textBoxClass,
      'text-sm font-normal leading-[1.55]',
      props.muted ? 'text-muted-foreground' : 'text-foreground/80',
    )"
    :style="blockStyle"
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
      :class="isMarkPen
        ? 'break-words [overflow-wrap:anywhere]'
        : 'inline border-0 bg-transparent box-decoration-clone break-words [overflow-wrap:anywhere]'"
      :style="isMarkPen ? undefined : textStyle"
    >{{ displayText }}</span>
  </ExpandableText>
</template>
