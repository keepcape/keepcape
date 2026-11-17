<script setup lang="ts">
import { cn } from '@/lib/utils'
import ExpandableText from './ExpandableText.vue'

const props = withDefaults(
  defineProps<{
    persistId: string
    text: string
    size?: 'sm' | 'lg'
    plain?: boolean
  }>(),
  {
    size: 'sm',
    plain: false,
  },
)

const emit = defineEmits<{
  click: [event: MouseEvent]
  resized: []
}>()
</script>

<template>
  <ExpandableText
    :persist-id="props.persistId"
    :text="props.text"
    :class="cn(
      'm-0 w-full max-w-full text-start font-normal leading-normal text-foreground/80',
      props.plain ? '' : 'rounded-sm bg-muted px-3 py-2',
      props.size === 'lg' ? 'text-base leading-6' : 'text-sm leading-5',
    )"
    @click="emit('click', $event)"
    @expanded-change="emit('resized')"
  />
</template>
