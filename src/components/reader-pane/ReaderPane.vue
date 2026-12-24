<script setup lang="ts">
import { shelfPorts } from '@/components/bookshelf/shelfPorts'
import { useLocale } from '@/i18n'
import { getHostContext, hasHostContext } from '@/hostContext'
import { toChatServiceDeps, toCreateReaderPorts, toOpenReaderPorts, toReadingBackgroundHost } from '@/hostPorts'
import { useMobileHistoryStack } from '@/composables/useMobileHistoryStack'
import {
  createOpenOptions,
  hasRemoteOpenIdentity,
  openFileMetaFrom,
  openMetadataFrom,
  loadSampleEpubFile,
  resolveOpenedTabTitle,
  SAMPLE_EPUB_FILE_NAME,
} from '@/reader/openSource'
import { bindTabReader, takeTabReader } from '@/reader/tabReader'
import { createReaderInstance } from '@/reader/createReader'
import { useSettingsStore, useWorkspaceStore } from '@/stores'
import { openReader } from '@/reader/openReader'
import { registerReaderInteractionUi } from '@/components/reader-chrome/registerReaderInteractionUi'
import { createReaderOpenSession, type ReaderOpenSession } from '@/reader/readerOpenSession'
import { applyStoredReaderTheme, isReaderThemeDark, resolveHostReaderThemeName } from '@/theme'
import { EventNames, type OpenOptions, type Reader, type Theme } from '@foxycape/core/kernal'
import { isFileSystemFileHandle, isLocalFilePath } from '@/fileVisitor'
import { persistOpenedResourceCover } from '@/bookshelf/cover/extractResourceCover'
import { tabBookIds } from '@/ai/bookIdentity'
import { keepCoverCache } from '@/bookshelf/cover/coverOnlyCache'
import { useBookshelfStore } from '@/stores/useBookshelfStore'
import { isProvisionalSimpleId } from '@/resource'
import { ensureReadingBackground } from '@/fulltext-translate/readingBackground/ensureReadingBackground'
import { ReaderHub } from '@foxycape/core/ReaderHub'
import { toErrorMessage } from '@/lib/toErrorMessage'
import { readTabCover, type TabContent, type TabCover } from '@/tabs'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { X } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import ReaderChrome from '@/components/reader-chrome/ReaderChrome.vue'
import ReaderViewport from '@/components/reader-viewport/ReaderViewport.vue'

const workspace = useWorkspaceStore()
const settings = useSettingsStore()

const createPaneReader = () =>
  createReaderInstance(
    undefined,
    hasHostContext() ? toCreateReaderPorts(getHostContext()) : undefined,
  )

const disposePaneReader = async (owned: Reader) => {
  if (ReaderHub.getReader(owned.id)) {
    await ReaderHub.disposeReader(owned)
    return
  }
  await owned.dispose()
}

const findOpenTabSource = (simpleId: string) => {
  for (const tab of Object.values(workspace.tabs)) {
    if (tab?.url == null) {
      continue
    }
    if (tabBookIds(tab).includes(simpleId)) {
      return { url: tab.url, payload: tab.payload }
    }
  }
  return undefined
}

const isEnrichingBook = (simpleId: string) => {
  const job = useBookshelfStore().aiMetadataJob
  if (!job || job.key !== simpleId) {
    return false
  }
  return job.phase === 'reading' || job.phase === 'enriching' || job.phase === 'saving'
}

const chatServiceDeps = () => toChatServiceDeps(getHostContext(), { findOpenTabSource })
const readingBackgroundHost = () =>
  toReadingBackgroundHost(getHostContext(), { findOpenTabSource, isEnrichingBook })

const props = withDefaults(
  defineProps<{
    autoCreate?: boolean
    autoOpenSample?: boolean
    source?: unknown
    openOptions?: OpenOptions
    tab?: TabContent
    columnId?: string
    getTranslationHint?: () => string | undefined | Promise<string | undefined>
  }>(),
  {
    autoCreate: true,
    autoOpenSample: false,
    source: undefined,
    openOptions: undefined,
    tab: undefined,
    columnId: undefined,
  },
)

const emit = defineEmits<{
  ready: [reader: Reader]
  disposed: []
  activate: []
  opened: [payload: { source: unknown; title: string; cover?: TabCover }]
}>()

const { t } = useLocale()
const paneEl = ref<HTMLElement | null>(null)
const viewport = ref<{ hostEl: HTMLElement | null } | null>(null)
const reader = shallowRef<Reader | null>(null)
const openSession = shallowRef<ReaderOpenSession | null>(null)
const readerThemePorts = () =>
  hasHostContext()
    ? { settings: getHostContext().settings, device: getHostContext().device }
    : undefined
const hostReaderThemeName = () => resolveHostReaderThemeName(readerThemePorts())
const readerThemeName = ref(hostReaderThemeName())
const isOpening = ref(false)
const errorMessage = ref('')
const openedLabel = ref('')
let openedSource: unknown = undefined
let openGeneration = 0
const canOpenRemote = computed(() => hasRemoteOpenIdentity(props.tab?.payload))
const isEmpty = computed(
  () =>
    props.source == null &&
    !canOpenRemote.value &&
    !isOpening.value &&
    !openedLabel.value &&
    !errorMessage.value,
)
const isReaderReady = computed(
  () => !isOpening.value && !!openedLabel.value,
)
const showOpenEscape = computed(() => isOpening.value || !!errorMessage.value)
const isReaderDark = computed(() => isReaderThemeDark(readerThemeName.value))

const getHost = () => viewport.value?.hostEl ?? null
const getRoot = () => paneEl.value

let unbindTheme: (() => void) | undefined
let unbindActivate: (() => void) | undefined

const bindReaderTheme = (current: Reader | null) => {
  unbindTheme?.()
  unbindTheme = undefined
  if (!current) {
    readerThemeName.value = hostReaderThemeName()
    return
  }
  readerThemeName.value = current.options?.themeName || hostReaderThemeName()
  const onThemeChange = (theme: Theme) => {
    readerThemeName.value = theme?.name || current.options?.themeName || hostReaderThemeName()
  }
  current.events.on(EventNames.ThemeChange, onThemeChange)
  unbindTheme = () => current.events.off(EventNames.ThemeChange, onThemeChange)
}

const bindReaderActivate = (current: Reader | null) => {
  unbindActivate?.()
  unbindActivate = undefined
  if (!current) {
    return
  }
  const onActivate = () => {
    emit('activate')
  }
  current.events.on(EventNames.DocumentFocus, onActivate)
  current.events.on(EventNames.DocumentClick, onActivate)
  unbindActivate = () => {
    current.events.off(EventNames.DocumentFocus, onActivate)
    current.events.off(EventNames.DocumentClick, onActivate)
  }
}

watch(reader, (current, previous) => {
  const tabId = props.tab?.id
  if (tabId && previous && previous !== current) {
    const replaced = takeTabReader(tabId, previous)
    if (replaced && !replaced.disposed && ReaderHub.getReader(replaced.id)) {
      void disposePaneReader(replaced)
    }
  }
  if (tabId && current) {
    bindTabReader(tabId, current)
  }
  bindReaderTheme(current)
  bindReaderActivate(current)
}, { immediate: true })

watch(
  () => [
    settings.appearance.followSystemReaderTheme,
    settings.appearance.readerThemeName,
    settings.appearance.colorScheme,
    settings.isDarkTheme,
  ] as const,
  () => {
    if (!reader.value) {
      readerThemeName.value = hostReaderThemeName()
    }
  },
)

const extraOpenOptions = (): Partial<OpenOptions> => ({
  ...(props.tab?.payload?.simpleId ? { id: props.tab.payload.simpleId } : {}),
  ...openMetadataFrom(props.tab?.payload),
  ...openFileMetaFrom(props.tab?.payload),
  ...props.openOptions,
})

const payloadRemoteId = () => props.tab?.payload?.remoteResourceId?.trim() || ''

const resolveOpenKey = (source: unknown, extra?: Partial<OpenOptions>) => {
  const remoteId = payloadRemoteId()
  if (source != null) {
    if (typeof source === 'string') {
      return `url:${source}`
    }
    return `id:${extra?.id || remoteId || 'object'}`
  }
  return `remote:${remoteId || extra?.id || ''}`
}

let openedKey = ''

const shouldOpenRemoteAfterLocalFailure = (source: unknown) => {
  if (source == null || !hasRemoteOpenIdentity(props.tab?.payload)) {
    return false
  }
  if (isFileSystemFileHandle(source)) {
    return true
  }
  return typeof source === 'string' && !isLocalFilePath(source)
}

const openSource = async (source: unknown, extra?: Partial<OpenOptions>) => {
  const host = getHost()
  const root = getRoot()
  if (!host || !root) {
    throw new Error('Reader viewport is not ready')
  }
  const key = resolveOpenKey(source, extra)
  if (isOpening.value || openedKey === key) {
    return
  }
  const openOptions = createOpenOptions(source, extra)
  const generation = ++openGeneration
  openedSource = source
  openedKey = key
  isOpening.value = true
  errorMessage.value = ''
  await nextTick()
  let openRemoteNext = false
  try {
    if (!openSession.value) {
      openSession.value = createReaderOpenSession()
    }
    if (!reader.value) {
      reader.value = await createPaneReader()
      emit('ready', reader.value)
      await nextTick()
    } else {
      await nextTick()
    }
    if (hasHostContext()) {
      const session = openSession.value
      registerReaderInteractionUi()
      await openReader(
        reader.value,
        source,
        host,
        root,
        openOptions,
        {
          ...toOpenReaderPorts(getHostContext(), { history: useMobileHistoryStack() }),
          prepare: session ? (opened) => session.runPrepare(opened) : undefined,
        },
      )
    } else {
      await reader.value.open(source, host, root, openOptions)
    }
    if (generation !== openGeneration) {
      return
    }
    keepCoverCache(openOptions.id)
    if (generation !== openGeneration) {
      return
    }
    const openedReader = reader.value
    const tabId = props.tab?.id
    if (openedReader && isProvisionalSimpleId(openedReader.context?.id)) {
      void useBookshelfStore().settleOpenedProvisional(shelfPorts(), openedReader, tabId).then(() => {
        if (generation !== openGeneration) {
          return
        }
        const settled = openedReader.context?.id?.trim() ?? ''
        if (!settled || isProvisionalSimpleId(settled)) {
          return
        }
        void ensureReadingBackground(settled, readingBackgroundHost())
      })
    } else {
      const openedId = openedReader?.context?.id?.trim() ?? ''
      if (openedId) {
        void ensureReadingBackground(openedId, readingBackgroundHost())
      }
    }
    readerThemeName.value = reader.value?.options.themeName || hostReaderThemeName()
    openedLabel.value = resolveOpenedTabTitle({
      metadataTitle: reader.value?.context?.metadata?.title,
      tabTitle: props.tab?.title,
      fileName: openOptions.fileName || SAMPLE_EPUB_FILE_NAME,
    })
    const cover = await readTabCover(reader.value)
    if (generation !== openGeneration) {
      return
    }
    emit('opened', { source, title: openedLabel.value, cover })
    void persistOpenedResourceCover(
      reader.value,
      chatServiceDeps(),
      (result) => useBookshelfStore().applyCoverExtractResult(result),
    )
  } catch (error) {
    if (generation !== openGeneration) {
      return
    }
    openedSource = undefined
    openedKey = ''
    if (shouldOpenRemoteAfterLocalFailure(source)) {
      openRemoteNext = true
    } else {
      errorMessage.value = toErrorMessage(error)
      throw error
    }
  } finally {
    if (generation === openGeneration) {
      isOpening.value = false
    }
  }
  if (openRemoteNext && generation === openGeneration) {
    await openSource(undefined, extra)
  }
}

const openSample = async () => {
  await openSource(await loadSampleEpubFile())
}

const openFile = async (file: File) => {
  try {
    await openSource(file)
  } catch (error) {
    console.error(error)
  }
}

const ensureReader = async () => {
  await nextTick()
  try {
    if (props.source != null || canOpenRemote.value) {
      await openSource(props.source, extraOpenOptions())
      return
    }
    if (typeof props.tab?.payload?.bookshelfId === 'number') {
      errorMessage.value = t('reader.noFileToOpen', 'This book has no file to open.')
      return
    }
    if (props.autoOpenSample) {
      await openSample()
      return
    }
    if (props.autoCreate) {
      const created = await createPaneReader()
      if (hasHostContext()) {
        const context = getHostContext()
        await applyStoredReaderTheme(created, '', context.storage.kv, {
          settings: context.settings,
          device: context.device,
        })
      }
      openSession.value = createReaderOpenSession()
      reader.value = created
      emit('ready', created)
    }
  } catch (error) {
    console.error(error)
    if (!errorMessage.value) {
      errorMessage.value = toErrorMessage(error)
    }
  }
}

const closeReader = () => {
  if (props.columnId && props.tab) {
    workspace.closeTab(props.columnId, props.tab.id)
  }
}

const cancelOpen = () => {
  openGeneration += 1
  openedSource = undefined
  openedKey = ''
  isOpening.value = false
  errorMessage.value = ''
  closeReader()
}

onMounted(() => {
  void ensureReader()
})

watch(
  () =>
    [props.source, props.tab?.payload?.remoteResourceId, props.tab?.payload?.bookshelfId] as const,
  async ([source, remoteId, bookshelfId], previous) => {
    const [previousSource, previousRemoteId, previousBookshelfId] = previous ?? []
    if (
      Object.is(source, previousSource) &&
      remoteId === previousRemoteId &&
      bookshelfId === previousBookshelfId
    ) {
      return
    }
    if (source == null && !hasRemoteOpenIdentity(props.tab?.payload)) {
      if (typeof bookshelfId === 'number') {
        errorMessage.value = t('reader.noFileToOpen', 'This book has no file to open.')
      }
      return
    }
    try {
      await openSource(source, extraOpenOptions())
    } catch (error) {
      console.error(error)
    }
  },
  { flush: 'post' },
)

onBeforeUnmount(() => {
  openGeneration += 1
  unbindTheme?.()
  unbindTheme = undefined
  unbindActivate?.()
  unbindActivate = undefined
  const current = reader.value
  reader.value = null
  openSession.value = null
  const owned = props.tab && current ? takeTabReader(props.tab.id, current) : undefined
  if (!owned || owned.disposed || !ReaderHub.getReader(owned.id)) {
    return
  }
  void disposePaneReader(owned).then(() => {
    emit('disposed')
  })
})
</script>

<template>
  <article
    ref="paneEl"
    class="relative h-full w-full overflow-hidden bg-background text-foreground"
    :class="{ dark: isReaderDark }"
    :data-reader-theme="readerThemeName"
    style="background-color: var(--content-background)"
    @click="$emit('activate')"
  >
    <div
      v-if="errorMessage"
      class="pointer-events-none absolute inset-0 z-40 flex items-center justify-center px-4"
    >
      <div class="pointer-events-auto flex max-w-md flex-col items-center gap-3">
        <div class="flex flex-col items-center gap-1.5 rounded-sm bg-destructive/5 px-3 py-2">
          <p class="text-center text-sm text-destructive">
            {{ t('reader.openFailed', 'Failed to open') }}
          </p>
          <p class="text-center text-xs text-muted-foreground">
            {{ errorMessage }}
          </p>
        </div>
        <Button
          size="sm"
          variant="outline"
          type="button"
          data-id="close-open-error"
          @click.stop="cancelOpen"
        >
          {{ t('reader.close', 'Close') }}
        </Button>
      </div>
    </div>
    <Button
      v-if="showOpenEscape"
      size="icon-sm"
      variant="ghost"
      type="button"
      class="absolute z-50 top-[calc(0.25rem+var(--safe-t))] end-[calc(0.5rem+var(--safe-r))] rtl:end-[calc(0.5rem+var(--safe-l))]"
      data-id="cancel-open"
      :title="errorMessage ? t('reader.close', 'Close') : t('reader.cancelOpen', 'Cancel opening')"
      @click.stop="cancelOpen"
    >
      <X />
    </Button>
    <ReaderChrome
      :reader="reader"
      :open-session="openSession"
      :column-id="columnId"
      :tab-id="tab?.id"
      :is-empty="isEmpty"
      :is-ready="isReaderReady"
      :get-translation-hint="getTranslationHint"
      @close="closeReader"
      @open-file="openFile"
      @open-sample="openSample"
    >
      <ReaderViewport ref="viewport" />
    </ReaderChrome>
  </article>
</template>
