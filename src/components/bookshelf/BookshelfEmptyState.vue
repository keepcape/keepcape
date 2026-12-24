<script setup lang="ts">
import { ref } from 'vue'
import { Plus } from '@lucide/vue'
import { getExtension } from '@foxycape/core/kernal/common/path'
import logoSrc from '@/assets/logo.svg?url'
import { useLocale } from '@/i18n'
import { toErrorMessage } from '@/lib/toErrorMessage'
import { loadSampleEpubFile, SAMPLE_EPUB_FILE_NAME } from '@/reader/openSource'
import { openWorkspaceSource } from '@/bookshelf/openBookshelfResource'
import { useBookshelfStore } from '@/stores/useBookshelfStore'
import { useWorkspaceStore } from '@/stores'

const { t } = useLocale()
const bookshelf = useBookshelfStore()
const isOpeningSample = ref(false)

const onOpenSample = async () => {
  if (isOpeningSample.value) {
    return
  }
  isOpeningSample.value = true
  bookshelf.errorMessage = ''
  try {
    const file = await loadSampleEpubFile()
    await openWorkspaceSource(file, useWorkspaceStore(), SAMPLE_EPUB_FILE_NAME, {
      fileName: SAMPLE_EPUB_FILE_NAME,
      extension: getExtension(SAMPLE_EPUB_FILE_NAME, true) || '',
    })
  } catch (error) {
    bookshelf.errorMessage = toErrorMessage(error)
  } finally {
    isOpeningSample.value = false
  }
}
</script>

<template>
  <div
    class="relative flex h-full min-h-48 flex-col items-center justify-center overflow-hidden px-5"
    data-id="bookshelf-empty"
  >
    <div class="relative flex w-full max-w-sm flex-col items-center">
      <div class="mb-8 text-center">
        <p class="flex items-center justify-center gap-2 text-xl font-semibold tracking-tight">
          <img
            class="size-5 shrink-0"
            :src="logoSrc"
            alt=""
            aria-hidden="true"
            data-id="bookshelf-empty-logo"
          />
          {{ t('app.title', 'Keepcape') }}
        </p>
        <p class="mt-1 text-sm text-muted-foreground">
          {{ t('app.slogan', 'Make clear what you don\'t understand.') }}
        </p>
      </div>
      <div class="flex w-full flex-col gap-6">
        <button
          class="flex w-full items-center justify-center gap-2 rounded-full bg-primary px-4 py-4 text-base font-medium text-primary-foreground hover:bg-primary/90 disabled:pointer-events-none disabled:opacity-50"
          type="button"
          data-id="bookshelf-empty-import"
          :disabled="bookshelf.isImporting"
          aria-haspopup="dialog"
          :aria-expanded="bookshelf.isImportPanelOpen"
          @click="bookshelf.openImportPanel()"
        >
          <Plus class="size-5" />
          {{ t('bookshelf.import', 'Import') }}
        </button>
        <div class="flex w-full items-center gap-3" role="separator" data-id="bookshelf-empty-or">
          <span class="h-px flex-1 bg-border/30" />
          <span class="text-xs font-medium tracking-wide text-muted-foreground">OR</span>
          <span class="h-px flex-1 bg-border/30" />
        </div>
        <button
          class="flex w-full items-center justify-center rounded-full border border-dashed px-4 py-3 text-sm font-medium text-muted-foreground hover:bg-accent hover:text-foreground disabled:pointer-events-none disabled:opacity-50"
          type="button"
          data-id="bookshelf-empty-sample"
          :disabled="isOpeningSample"
          @click="onOpenSample"
        >
          {{ t('bookshelf.trySample', 'Try a sample') }}
        </button>
      </div>
    </div>
  </div>
</template>
