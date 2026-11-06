<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { BookOpen } from '@lucide/vue'
import { useLocale } from '@/i18n'

const props = defineProps<{
  title: string
  cover?: string | ArrayBuffer
}>()

const { t } = useLocale()
const objectUrl = ref('')

const coverSrc = computed(() => {
  if (!props.cover) {
    return ''
  }
  if (typeof props.cover === 'string') {
    return props.cover
  }
  return objectUrl.value
})

watch(
  () => props.cover,
  (cover) => {
    if (objectUrl.value) {
      URL.revokeObjectURL(objectUrl.value)
      objectUrl.value = ''
    }
    if (cover && typeof cover !== 'string') {
      objectUrl.value = URL.createObjectURL(new Blob([cover], { type: 'image/jpeg' }))
    }
  },
  { immediate: true },
)

onBeforeUnmount(() => {
  if (objectUrl.value) {
    URL.revokeObjectURL(objectUrl.value)
  }
})
</script>

<template>
  <div class="flex flex-col items-center px-6 text-center">
    <img
      v-if="coverSrc"
      :src="coverSrc"
      alt=""
      class="h-40 w-30 rounded-md object-cover"
    />
    <div
      v-else
      class="flex h-20 w-16 items-center justify-center rounded-md bg-muted text-muted-foreground"
    >
      <BookOpen class="size-7" :stroke-width="1.5" />
    </div>
    <p v-if="title" class="mt-3 w-full line-clamp-5 text-sm font-medium">{{ title }}</p>
    <p class="mt-1.5 max-w-56 text-xs leading-relaxed text-muted-foreground">
      {{ t('reader.aiEmptyHint', 'Answers from the book — accurate, no hallucinations') }}
    </p>
  </div>
</template>
