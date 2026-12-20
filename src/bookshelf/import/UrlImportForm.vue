<script setup lang="ts">
import { toBookshelfPorts } from '@/bookshelf/IBookshelfPorts'
import { computed, onBeforeUnmount, ref } from 'vue'
import { ArrowLeft, Plus, X } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { useLocale } from '@/i18n'
import { toErrorMessage } from '@/lib/toErrorMessage'
import { DomNotifier } from '@/notifier/DomNotifier'
import { THIN_SCROLLBAR_CLASS } from '@/styles/thinScrollbar'
import type { FileHandle } from '@/fileVisitor'
import { getHostContext, hasHostContext } from '@/hostContext'
import { formatCatalogExtensions } from '@/mediaTypes/formatCatalog'
import { useBookshelfStore } from '../useBookshelfStore'
import {
  bookFileName,
  discardDownloadedUrlBook,
  downloadUrlBook,
  parseBookUrl,
  supportedUrlExtension,
  urlBookNeedsExtension,
} from './importBookFromUrl'

const urlBookPorts = () => {
  if (!hasHostContext()) {
    return undefined
  }
  const host = getHostContext()
  return {
    device: host.device,
    fileVisitor: host.fileVisitor,
    httpClient: host.httpClient,
    fileImporter: host.fileImporter,
  }
}

type SavedUrlBook = {
  key: string
  handle: FileHandle
  fileName: string
  cachePath: string
  sourceUrl: string
}

type UrlImportRow = {
  id: number
  url: string
  chosenExtension: string
  error: string
  saved?: SavedUrlBook
}

const props = defineProps<{
  folderId?: string
  isCompact: boolean
  destinationLabel?: string
}>()

const emit = defineEmits<{
  back: []
  close: []
}>()

const { t } = useLocale()
const bookshelf = useBookshelfStore()
const shelfPorts = () => toBookshelfPorts(getHostContext())
const notifier = new DomNotifier()
const extensions = computed(() => formatCatalogExtensions())
let nextRowId = 1
const createRow = (): UrlImportRow => ({
  id: nextRowId++,
  url: '',
  chosenExtension: '',
  error: '',
})
const rows = ref<UrlImportRow[]>([createRow()])
const activeRowId = ref(0)
const isBusy = ref(false)
const abortController = new AbortController()
let leftForm = false

const rowExtension = (row: UrlImportRow) =>
  supportedUrlExtension(row.url, extensions.value) || row.chosenExtension

const rowNeedsChoice = (row: UrlImportRow) => urlBookNeedsExtension(row.url, extensions.value)

const filledRows = () => rows.value.filter((row) => row.url.trim() !== '')

const canSubmit = computed(() => {
  if (isBusy.value) {
    return false
  }
  const filled = filledRows()
  if (filled.length === 0) {
    return false
  }
  return filled.every((row) => rowExtension(row) !== '')
})

const savedKey = (row: UrlImportRow) => {
  const url = parseBookUrl(row.url)
  const extension = rowExtension(row)
  return url && extension ? `${url}\n${extension}` : ''
}

const dropStaleDownload = async (row: UrlImportRow) => {
  const saved = row.saved
  if (!saved || saved.key === savedKey(row)) {
    return
  }
  row.saved = undefined
  await discardDownloadedUrlBook(saved.cachePath, urlBookPorts())
}

const discardPending = () => {
  const paths = rows.value.flatMap((row) => (row.saved?.cachePath ? [row.saved.cachePath] : []))
  for (const row of rows.value) {
    row.saved = undefined
  }
  for (const path of paths) {
    void discardDownloadedUrlBook(path, urlBookPorts())
  }
}

onBeforeUnmount(() => {
  leftForm = true
  abortController.abort()
  discardPending()
})

const onUrlInput = (row: UrlImportRow, value: string) => {
  row.url = value
  row.error = ''
  if (supportedUrlExtension(value, extensions.value)) {
    row.chosenExtension = ''
  }
  void dropStaleDownload(row)
}

const onChooseExtension = (row: UrlImportRow, extension: string) => {
  row.chosenExtension = extension
  row.error = ''
  void dropStaleDownload(row)
}

const addRow = () => {
  if (isBusy.value) {
    return
  }
  rows.value = [...rows.value, createRow()]
}

const removeRow = (row: UrlImportRow) => {
  if (isBusy.value || rows.value.length <= 1) {
    return
  }
  if (row.saved?.cachePath) {
    void discardDownloadedUrlBook(row.saved.cachePath, urlBookPorts())
  }
  rows.value = rows.value.filter((item) => item.id !== row.id)
}

const failRow = (row: UrlImportRow, message: string) => {
  row.error = message
  notifier.error(message)
}

const onSubmit = async () => {
  if (!canSubmit.value || leftForm) {
    return
  }
  isBusy.value = true
  const ready: SavedUrlBook[] = []
  let failed = false
  try {
    for (const row of filledRows()) {
      if (leftForm || abortController.signal.aborted) {
        return
      }
      row.error = ''
      const extension = rowExtension(row)
      const url = parseBookUrl(row.url)
      if (!url || !extension) {
        failed = true
        failRow(row, t('bookshelf.importUrlInvalid', 'Enter an http or https link'))
        continue
      }
      const key = `${url}\n${extension}`
      if (row.saved?.key === key) {
        ready.push(row.saved)
        continue
      }
      await dropStaleDownload(row)
      activeRowId.value = row.id
      const downloaded = await downloadUrlBook(url, extension, abortController, urlBookPorts())
      activeRowId.value = 0
      if (leftForm) {
        return
      }
      if (downloaded.ok === false) {
        if (downloaded.reason === 'aborted') {
          return
        }
        failed = true
        failRow(
          row,
          downloaded.reason === 'invalid'
            ? t('bookshelf.importUrlInvalid', 'Enter an http or https link')
            : t('bookshelf.importUrlFailed', 'Could not download this link'),
        )
        continue
      }
      const saved = {
        key,
        handle: downloaded.handle,
        fileName: downloaded.fileName || bookFileName(url, extension),
        cachePath: downloaded.cachePath,
        sourceUrl: url,
      }
      row.saved = saved
      ready.push(saved)
    }
  } catch (error) {
    if (!leftForm && !abortController.signal.aborted) {
      notifier.error(toErrorMessage(error))
    }
    failed = true
  } finally {
    activeRowId.value = 0
    isBusy.value = false
  }
  if (failed || leftForm || ready.length === 0) {
    return
  }
  const handles = ready.map((item) => item.handle)
  const names = ready.map((item) => ({
    fileName: item.fileName,
    sourceUrl: item.sourceUrl,
    ...(item.cachePath ? { opfs: true } : {}),
  }))
  for (const row of rows.value) {
    row.saved = undefined
  }
  await bookshelf.importHandles(shelfPorts(), handles, props.folderId, names)
}
</script>

<template>
  <div
    class="flex min-h-0 flex-1 flex-col"
    data-id="bookshelf-import-url-form"
  >
    <header class="flex shrink-0 items-start gap-2 border-b px-2 py-2">
      <Button
        type="button"
        size="icon-sm"
        variant="ghost"
        data-id="bookshelf-import-url-back"
        :title="t('bookshelf.importBack', 'Back')"
        :disabled="isBusy"
        @click="emit('back')"
      >
        <ArrowLeft class="size-4 rtl:-scale-x-100" />
      </Button>
      <div class="min-w-0 flex-1 pt-0.5">
        <h2
          class="truncate px-1 text-base font-medium"
          data-id="bookshelf-import-url-title"
        >
          {{ t('bookshelf.importFromUrl', 'Import from a link') }}
        </h2>
        <p
          v-if="destinationLabel"
          class="truncate px-1 text-xs text-muted-foreground"
          data-id="bookshelf-import-url-destination"
        >
          {{ destinationLabel }}
        </p>
      </div>
      <Button
        v-if="!isCompact"
        type="button"
        size="icon-sm"
        variant="ghost"
        class="text-muted-foreground hover:bg-accent hover:text-foreground"
        data-id="bookshelf-import-url-close"
        :title="t('bookshelf.importClose', 'Close')"
        :disabled="isBusy"
        @click="emit('close')"
      >
        <X class="size-4" />
      </Button>
    </header>
    <div
      class="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 py-3"
      :class="THIN_SCROLLBAR_CLASS"
    >
      <div class="flex flex-col gap-3">
        <div
          v-for="(row, index) in rows"
          :key="row.id"
          class="flex flex-col gap-1"
          :data-id="`bookshelf-import-url-row-${index}`"
        >
          <div class="flex items-center gap-2">
            <input
              class="h-8 min-w-0 flex-1 appearance-none rounded-md bg-muted/50 px-2 text-sm outline-none disabled:cursor-not-allowed disabled:opacity-60"
              type="url"
              inputmode="url"
              autocomplete="off"
              spellcheck="false"
              :data-id="`bookshelf-import-url-input-${index}`"
              :value="row.url"
              :placeholder="t('bookshelf.importUrlPlaceholder', 'https://')"
              :aria-label="t('bookshelf.importFromUrl', 'Import from a link')"
              :disabled="isBusy"
              @input="onUrlInput(row, ($event.target as HTMLInputElement).value)"
            >
            <Button
              v-if="rows.length > 1"
              type="button"
              size="icon-sm"
              variant="ghost"
              class="shrink-0 text-muted-foreground"
              :data-id="`bookshelf-import-url-remove-${index}`"
              :title="t('bookshelf.importUrlRemove', 'Remove link')"
              :aria-label="t('bookshelf.importUrlRemove', 'Remove link')"
              :disabled="isBusy"
              @click="removeRow(row)"
            >
              <X class="size-4" />
            </Button>
          </div>
          <p
            v-if="activeRowId === row.id"
            class="text-xs text-muted-foreground"
            :data-id="`bookshelf-import-url-downloading-${index}`"
          >
            {{ t('bookshelf.importUrlDownloading', 'Downloading') }}
          </p>
          <p
            v-if="row.error"
            class="text-xs text-destructive"
            :data-id="`bookshelf-import-url-error-${index}`"
          >
            {{ row.error }}
          </p>
          <select
            v-if="rowNeedsChoice(row)"
            class="h-8 w-fit max-w-full self-start appearance-none rounded-md bg-muted/50 px-2 text-sm outline-none disabled:cursor-not-allowed disabled:opacity-60"
            :data-id="`bookshelf-import-url-extension-${index}`"
            :value="row.chosenExtension"
            :disabled="isBusy"
            :aria-label="t('bookshelf.importUrlExtension', 'Choose a file extension')"
            @change="onChooseExtension(row, ($event.target as HTMLSelectElement).value)"
          >
            <option value="">
              {{ t('bookshelf.importUrlExtension', 'Choose a file extension') }}
            </option>
            <option
              v-for="extension in extensions"
              :key="extension"
              :value="extension"
            >
              {{ extension }}
            </option>
          </select>
        </div>
      </div>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        class="mt-3 text-muted-foreground"
        data-id="bookshelf-import-url-add"
        :disabled="isBusy"
        @click="addRow"
      >
        <Plus class="size-4" />
        {{ t('bookshelf.importUrlAdd', 'Add a link') }}
      </Button>
    </div>
    <div class="shrink-0 border-t px-3 py-3">
      <Button
        type="button"
        class="w-full"
        data-id="bookshelf-import-url-submit"
        :disabled="!canSubmit"
        @click="onSubmit"
      >
        {{ t('bookshelf.importUrlSubmit', 'Import') }}
      </Button>
    </div>
  </div>
</template>
