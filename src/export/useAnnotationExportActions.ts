import type { Reader } from '@foxycape/core/kernal'
import { nextTick, ref } from 'vue'
import { useLocale } from '@/i18n'
import { useNotifier } from '@/notifier/useNotifier'
import { useSettingsStore } from '@/stores'
import { annotationCopyPayload, copyAnnotationText } from './annotationCopy'
import {
  renderAnnotationMarkdown,
  renderAnnotationPlainText,
  saveAnnotationImage,
  saveAnnotationMarkdown,
  shareAnnotationImage,
  type AnnotationExportPorts,
} from './annotationExport'
import type { AnnotationExportItem, AnnotationExportKind } from './annotationMarkdown'

export const useAnnotationExportActions = (input: {
  reader: () => Reader | null
  kind: AnnotationExportKind
  loadItems: (ids: string[]) => Promise<AnnotationExportItem[]>
  ports?: AnnotationExportPorts
  onDone?: () => void
}) => {
  const { t } = useLocale()
  const settings = useSettingsStore()
  const exportOpen = ref(false)
  const busy = ref(false)
  const imageBusy = ref(false)

  const waitForPaint = async () => {
    await nextTick()
    await new Promise<void>((resolve) => {
      requestAnimationFrame(() => {
        requestAnimationFrame(() => resolve())
      })
    })
  }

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
    imageBusy.value = true
    try {
      await waitForPaint()
      const blob = await capture()
      imageBusy.value = false
      const outcome = await shareAnnotationImage(input.ports, blob)
      if (outcome === 'cancelled') {
        return
      }
      if (outcome === 'copied') {
        useNotifier().success(t('reader.shareCopied', 'Image copied'))
      }
      finish()
    } catch {
      useNotifier().error(t('reader.shareFailed', 'Could not share this card'))
    } finally {
      imageBusy.value = false
      busy.value = false
    }
  }

  const saveImage = async (capture: () => Promise<Blob>) => {
    if (busy.value) {
      return
    }
    busy.value = true
    imageBusy.value = true
    try {
      await waitForPaint()
      const blob = await capture()
      imageBusy.value = false
      const saved = await saveAnnotationImage(input.ports, blob)
      if (saved) {
        finish()
      }
    } catch {
      useNotifier().error(t('reader.fileSaveFailed', 'Could not save.'))
    } finally {
      imageBusy.value = false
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
      const copied = await copyAnnotationText(text, async (value) => {
        if (!input.ports?.clipboard) {
          return false
        }
        await input.ports.clipboard.writeText(value)
        return true
      })
      if (!copied) {
        throw new Error(t('reader.annotationExportFailed', 'Could not export'))
      }
      useNotifier().success(t('reader.annotationExportCopied', 'Copied'))
      if (mode === 'markdown') {
        exportOpen.value = false
      }
      finish()
    } catch (error) {
      useNotifier().error(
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
      await saveAnnotationMarkdown(input.ports, {
        reader: input.reader(),
        kind: input.kind,
        title: titleOf(),
        items: await loaded(ids),
        options: options(),
        copy: copy(),
      })
      exportOpen.value = false
      finish()
    } catch {
      useNotifier().error(t('reader.fileSaveFailed', 'Could not save.'))
    } finally {
      busy.value = false
    }
  }

  return {
    exportOpen,
    busy,
    imageBusy,
    share,
    saveImage,
    copyMarkdown: (ids: string[]) => copyText(ids, 'markdown'),
    copyPlainText: (ids: string[]) => copyText(ids, 'plain'),
    confirmExport,
  }
}
