import type { Reader } from '@foxycape/core/kernal'
import { ref } from 'vue'
import { useLocale } from '@/i18n'
import { copyToClipboard } from '@/lib/clipboard'
import { getAppNotifier } from '@/notifier/getAppNotifier'
import { useSettingsStore } from '@/stores'
import { annotationCopyPayload, copyAnnotationText } from './annotationCopy'
import {
  renderAnnotationMarkdown,
  renderAnnotationPlainText,
  saveAnnotationImage,
  saveAnnotationMarkdown,
  shareAnnotationImage,
} from './annotationExport'
import type { AnnotationExportItem, AnnotationExportKind } from './annotationMarkdown'

export const useAnnotationExportActions = (input: {
  reader: () => Reader | null
  kind: AnnotationExportKind
  loadItems: (ids: string[]) => Promise<AnnotationExportItem[]>
  onDone?: () => void
}) => {
  const { t } = useLocale()
  const settings = useSettingsStore()
  const exportOpen = ref(false)
  const busy = ref(false)

  const options = () => ({
    includeIcon: settings.reader.exportAnnotationIcon,
    includeTime: settings.reader.exportAnnotationTime,
    includeLocation: settings.reader.exportAnnotationLocation,
  })

  const copy = () => ({
    other: t('reader.annotationExportOther', 'Other'),
    page: (page: number) => t('reader.markPage', 'Page {page}', { page }),
  })

  const titleOf = () => input.reader()?.context?.getTitle?.()?.trim() || ''

  const loaded = (ids: string[]) => input.loadItems(ids)

  const finish = () => {
    input.onDone?.()
  }

  const share = async (capture: () => Promise<Blob>) => {
    if (busy.value) {
      return
    }
    busy.value = true
    try {
      const outcome = await shareAnnotationImage(await capture())
      if (outcome === 'cancelled') {
        return
      }
      if (outcome === 'copied') {
        getAppNotifier().success(t('reader.shareCopied', 'Image copied'))
      }
      finish()
    } catch {
      getAppNotifier().error(t('reader.shareFailed', 'Could not share this card'))
    } finally {
      busy.value = false
    }
  }

  const saveImage = async (capture: () => Promise<Blob>) => {
    if (busy.value) {
      return
    }
    busy.value = true
    try {
      await saveAnnotationImage(await capture())
      finish()
    } catch {
      getAppNotifier().error(t('reader.shareFailed', 'Could not share this card'))
    } finally {
      busy.value = false
    }
  }

  const copyText = async (ids: string[], mode: 'markdown' | 'plain') => {
    if (busy.value || ids.length === 0) {
      return
    }
    busy.value = true
    try {
      const payload = {
        reader: input.reader(),
        items: await loaded(ids),
        options: options(),
        copy: copy(),
      }
      const plain = mode === 'plain' ? await renderAnnotationPlainText(payload) : ''
      const markdown = mode === 'markdown' || !plain.trim()
        ? await renderAnnotationMarkdown(payload)
        : ''
      const text = annotationCopyPayload({ mode, plain, markdown })
      const copied = await copyAnnotationText(text, copyToClipboard)
      if (!copied) {
        throw new Error(t('reader.annotationExportFailed', 'Could not export'))
      }
      getAppNotifier().success(t('reader.annotationExportCopied', 'Copied'))
      finish()
    } catch (error) {
      getAppNotifier().error(
        error instanceof Error && error.message
          ? error.message
          : t('reader.annotationExportFailed', 'Could not export'),
      )
    } finally {
      busy.value = false
    }
  }

  const confirmExport = async (ids: string[]) => {
    if (busy.value || ids.length === 0) {
      return
    }
    busy.value = true
    try {
      await saveAnnotationMarkdown({
        reader: input.reader(),
        kind: input.kind,
        title: titleOf(),
        items: await loaded(ids),
        options: options(),
        copy: copy(),
        exportedMessage: t('reader.annotationExported', 'Exported'),
        viewLabel: t('reader.annotationExportView', 'View'),
      })
      exportOpen.value = false
      finish()
    } catch (error) {
      getAppNotifier().error(
        error instanceof Error && error.message
          ? error.message
          : t('reader.annotationExportFailed', 'Could not export'),
      )
    } finally {
      busy.value = false
    }
  }

  return {
    exportOpen,
    busy,
    share,
    saveImage,
    copyMarkdown: (ids: string[]) => copyText(ids, 'markdown'),
    copyPlainText: (ids: string[]) => copyText(ids, 'plain'),
    confirmExport,
  }
}
