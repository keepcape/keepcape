<script setup lang="ts">
import { computed } from 'vue'
import { type CustomAttrs, type PluggableList, VueMarkdown } from '@crazydos/vue-markdown'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import rehypeHighlight from 'rehype-highlight'
import rehypeKatex from 'rehype-katex'
import { parseCiteHref } from '@/ai/chat'
import { prepareMarkdown } from '@/ai/chat/renderMarkdown'

const props = defineProps<{
  content?: string
  isReasoning?: boolean
}>()

const emit = defineEmits<{
  cite: [id: string, anchor: HTMLElement]
}>()

const markdown = computed(() =>
  prepareMarkdown(props.content ?? '', { isReasoning: props.isReasoning }),
)

const remarkPlugins: PluggableList = props.isReasoning ? [] : [remarkMath, remarkGfm]
const rehypePlugins: PluggableList = props.isReasoning
  ? []
  : [
      [rehypeKatex, { displayMode: true }],
      [rehypeHighlight, { detect: true }],
    ]

const customAttrs: CustomAttrs = {
  a: (node) => {
    const href = typeof node.properties.href === 'string' ? node.properties.href : ''
    if (parseCiteHref(href)) {
      return { class: ['internal-text-location'] }
    }
    return { target: '_blank', rel: 'noopener noreferrer' }
  },
}

const onClick = (event: MouseEvent) => {
  const target = event.target
  if (!(target instanceof Element)) {
    return
  }
  const link = target.closest('a')
  if (!link) {
    return
  }
  const id = parseCiteHref(link.getAttribute('href'))
  if (!id) {
    return
  }
  event.preventDefault()
  event.stopPropagation()
  emit('cite', id, link)
}
</script>

<template>
  <div
    class="markdown-body"
    :class="{ 'markdown-body--reasoning': isReasoning }"
    @click.capture="onClick"
  >
    <VueMarkdown
      :markdown="markdown"
      :remark-plugins="remarkPlugins"
      :rehype-plugins="rehypePlugins"
      :sanitize="false"
      :custom-attrs="customAttrs"
    />
  </div>
</template>
