<script setup lang="ts">
import { getHostContext } from '@/hostContext'
import { toBookshelfPorts } from '@/bookshelf/IBookshelfPorts'
import { computed, ref, watch } from 'vue'
import { LoaderCircle, X } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { AppModal } from '@/components/ui/overlay'
import { useLocale } from '@/i18n'
import type { BookshelfItem, RecommendedBook, ResourceDetailEditType } from './types'
import { useBookshelfStore } from './useBookshelfStore'

const props = defineProps<{
  resource: BookshelfItem | null
  editType: ResourceDetailEditType | null
}>()

const emit = defineEmits<{
  close: []
}>()

const { t } = useLocale()
const bookshelf = useBookshelfStore()
const shelfPorts = () => toBookshelfPorts(getHostContext())
const abstractValue = ref('')
const additionalInfoValue = ref('')
const authorInfoValue = ref('')
const backgroundInfoValue = ref('')
const recommendedBooksValue = ref<RecommendedBook[]>([])
const isSaving = ref(false)

const dialogTitle = computed(() => t('bookshelf.editBook', 'Edit'))

const loadFields = async () => {
  const resource = props.resource
  const editType = props.editType
  if (!resource || !editType) {
    return
  }
  const full = await bookshelf.loadFullResource(shelfPorts(), resource)
  const row = full ?? resource
  const ai = full?.aiMetadata
  abstractValue.value = row.abstract?.trim() || ai?.abstract?.trim() || ''
  additionalInfoValue.value = (full?.additionalInfo ?? ai?.additionalInfo)?.trim() || ''
  authorInfoValue.value = (full?.authorInfo ?? ai?.authorInfo)?.trim() || ''
  backgroundInfoValue.value = (full?.backgroundInfo ?? ai?.backgroundInfo)?.trim() || ''
  const raw = full?.recommendedBooks ?? ai?.recommendedBooks
  recommendedBooksValue.value = raw?.length
    ? raw.map((book) => ({
        title: book.title || '',
        author: book.author || '',
        introduction: book.introduction || '',
      }))
    : []
}

watch(
  () => [props.resource?.id, props.resource?.simpleId, props.editType] as const,
  () => {
    if (!props.resource || !props.editType) {
      return
    }
    void loadFields()
  },
  { immediate: true },
)

const close = () => {
  emit('close')
}

const addRecommendedBook = () => {
  recommendedBooksValue.value.push({ title: '', author: '', introduction: '' })
}

const removeRecommendedBook = (index: number) => {
  recommendedBooksValue.value.splice(index, 1)
}

const onConfirm = async () => {
  if (isSaving.value) {
    return
  }
  isSaving.value = true
  try {
    const resource = props.resource
    const editType = props.editType
    if (!resource || !editType) {
      return
    }
    if (editType === 'abstract') {
      await bookshelf.updateResourceDetailFields(shelfPorts(), resource, {
        abstract: abstractValue.value.trim(),
        additionalInfo: additionalInfoValue.value.trim(),
      })
    } else if (editType === 'authorInfo') {
      await bookshelf.updateResourceDetailFields(shelfPorts(), resource, {
        authorInfo: authorInfoValue.value.trim(),
      })
    } else if (editType === 'backgroundInfo') {
      await bookshelf.updateResourceDetailFields(shelfPorts(), resource, {
        backgroundInfo: backgroundInfoValue.value.trim(),
      })
    } else {
      const books = recommendedBooksValue.value.filter(
        (book) => book.title.trim() || book.author.trim() || book.introduction.trim(),
      )
      await bookshelf.updateResourceDetailFields(shelfPorts(), resource, {
        recommendedBooks: books,
      })
    }
    close()
  } finally {
    isSaving.value = false
  }
}

const fieldClass =
  'w-full rounded-md border bg-transparent px-2.5 py-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px]'
</script>

<template>
  <AppModal
    :open="resource != null && editType != null"
    overlay-id="edit-resource-detail-dialog"
    panel-class="max-h-full w-[min(440px,100%)]"
    @close="close"
  >
      <Button
        type="button"
        size="icon-sm"
        variant="ghost"
        class="absolute end-2 top-2"
        :title="t('reader.close', 'Close')"
        data-id="edit-resource-detail-close"
        @click="close"
      >
        <X class="size-4" />
      </Button>
      <h2 class="mb-4 pe-8 text-sm font-medium">
        {{ dialogTitle }}
      </h2>

      <template v-if="editType === 'abstract'">
        <label class="mb-3 flex flex-col gap-1.5">
          <span class="text-sm">{{ t('bookshelf.detailAbstract', 'Synopsis') }}</span>
          <textarea
            v-model="abstractValue"
            :class="fieldClass"
            class="min-h-28 resize-y"
            maxlength="1000"
            data-id="edit-resource-detail-abstract"
          />
        </label>
        <label class="mb-4 flex flex-col gap-1.5">
          <span class="text-sm">{{ t('bookshelf.detailAdditionalInfo', 'Additional info') }}</span>
          <textarea
            v-model="additionalInfoValue"
            :class="fieldClass"
            class="min-h-20 resize-y"
            maxlength="500"
            data-id="edit-resource-detail-additional"
          />
        </label>
      </template>

      <template v-else-if="editType === 'authorInfo'">
        <label class="mb-4 flex flex-col gap-1.5">
          <span class="text-sm">{{ t('bookshelf.detailAuthorInfo', 'About the author') }}</span>
          <textarea
            v-model="authorInfoValue"
            :class="fieldClass"
            class="min-h-28 resize-y"
            maxlength="500"
            data-id="edit-resource-detail-author-info"
          />
        </label>
      </template>

      <template v-else-if="editType === 'backgroundInfo'">
        <label class="mb-4 flex flex-col gap-1.5">
          <span class="text-sm">{{ t('bookshelf.detailBackground', 'Historical background') }}</span>
          <textarea
            v-model="backgroundInfoValue"
            :class="fieldClass"
            class="min-h-28 resize-y"
            maxlength="500"
            data-id="edit-resource-detail-background"
          />
        </label>
      </template>

      <template v-else>
        <div class="mb-4 flex flex-col gap-3">
          <div
            v-for="(book, idx) in recommendedBooksValue"
            :key="idx"
            class="flex flex-col gap-2 rounded-lg border p-3"
          >
            <label class="flex flex-col gap-1.5">
              <span class="text-sm">{{ t('bookshelf.bookTitle', 'Title') }}</span>
              <input
                v-model="book.title"
                :class="fieldClass"
                class="h-9"
                type="text"
                maxlength="150"
              >
            </label>
            <label class="flex flex-col gap-1.5">
              <span class="text-sm">{{ t('bookshelf.bookAuthor', 'Author') }}</span>
              <input
                v-model="book.author"
                :class="fieldClass"
                class="h-9"
                type="text"
                maxlength="100"
              >
            </label>
            <label class="flex flex-col gap-1.5">
              <span class="text-sm">{{ t('bookshelf.detailBookIntro', 'Introduction') }}</span>
              <textarea
                v-model="book.introduction"
                :class="fieldClass"
                class="min-h-20 resize-y"
                maxlength="500"
              />
            </label>
            <div class="flex justify-end">
              <Button
                type="button"
                size="xs"
                variant="destructive"
                @click="removeRecommendedBook(idx)"
              >
                {{ t('bookshelf.delete', 'Delete') }}
              </Button>
            </div>
          </div>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            class="self-start"
            data-id="edit-resource-detail-add-book"
            @click="addRecommendedBook"
          >
            {{ t('bookshelf.add', 'Add') }}
          </Button>
        </div>
      </template>

      <div class="flex justify-end gap-2">
        <Button
          type="button"
          size="sm"
          variant="ghost"
          data-id="edit-resource-detail-cancel"
          @click="close"
        >
          {{ t('bookshelf.cancel', 'Cancel') }}
        </Button>
        <Button
          type="button"
          size="sm"
          data-id="edit-resource-detail-confirm"
          :disabled="isSaving"
          @click="onConfirm"
        >
          <LoaderCircle
            v-if="isSaving"
            class="size-4 animate-spin"
          />
          {{ t('bookshelf.confirm', 'OK') }}
        </Button>
      </div>
  </AppModal>
</template>
