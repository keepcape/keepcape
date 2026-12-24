<script setup lang="ts">
import { ref } from 'vue'
import { ChevronDown, MessageSquare } from '@lucide/vue'
import { useAdaptiveChrome } from '@/composables'
import { useLocale } from '@/i18n'
import { THIN_SCROLLBAR_CLASS } from '@/styles/thinScrollbar'
import { useHomeShellStore } from '@/stores'
import { HELP_TOPICS, type HelpTopic, type HelpTopicId } from '@/user-center/help/helpTopics'

const { t } = useLocale()
const homeShell = useHomeShellStore()
const { isCoarsePointer } = useAdaptiveChrome()
const expandedId = ref<HelpTopicId | null>(null)

const topicParagraphs = (topic: HelpTopic) => {
  const body = t(topic.bodyKey, topic.bodyFallback)
  return body.split(/\n\n/).filter((paragraph) => paragraph.trim().length > 0)
}

const onToggle = (id: HelpTopicId) => {
  expandedId.value = expandedId.value === id ? null : id
}

const onOpenFeedback = () => {
  homeShell.openUserSection('feedback')
}
</script>

<template>
  <div
    class="min-h-0 flex-1 overflow-y-auto px-4 py-4"
    :class="THIN_SCROLLBAR_CLASS"
    data-id="user-center-help"
  >
    <div class="mx-auto flex w-full max-w-lg flex-col">
      <div class="flex flex-col">
        <article
          v-for="topic in HELP_TOPICS"
          :key="topic.id"
          class="border-b last:border-b-0"
        >
          <button
            class="flex w-full items-center gap-3 px-1 py-3 text-start text-sm hover:bg-accent/60"
            :class="isCoarsePointer ? 'min-h-11' : ''"
            type="button"
            :data-id="`user-center-help-topic-${topic.id}`"
            :aria-expanded="expandedId === topic.id"
            @click="onToggle(topic.id)"
          >
            <span class="min-w-0 flex-1 font-medium">
              {{ t(topic.titleKey, topic.titleFallback) }}
            </span>
            <ChevronDown
              class="size-4 shrink-0 text-muted-foreground transition-transform"
              :class="expandedId === topic.id ? 'rotate-180' : ''"
            />
          </button>
          <div
            v-if="expandedId === topic.id"
            class="flex flex-col gap-2 px-1 pb-3"
            :data-id="`user-center-help-topic-${topic.id}-body`"
          >
            <p
              v-for="(paragraph, index) in topicParagraphs(topic)"
              :key="index"
              class="text-sm leading-relaxed text-muted-foreground"
            >
              {{ paragraph }}
            </p>
          </div>
        </article>
      </div>
      <button
        class="mt-4 flex w-full items-center gap-2 rounded-md px-1 py-1.5 text-start text-sm text-primary hover:bg-accent"
        :class="isCoarsePointer ? 'min-h-11' : ''"
        type="button"
        data-id="user-center-help-feedback"
        @click="onOpenFeedback"
      >
        <MessageSquare class="size-4 shrink-0" />
        <span class="min-w-0 truncate">
          {{ t('userCenter.helpFeedbackLink', 'Still need help? Send feedback') }}
        </span>
      </button>
    </div>
  </div>
</template>
