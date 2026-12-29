import { EventNames, type IDocument, type Reader } from '@foxycape/core/kernal'
import { isNullOrWhiteSpace } from '@foxycape/core/kernal/common/text'
import { getSimpleId } from '@/reader-api/getSimpleId'
import { isAiAccessDeniedError } from '@/ai/llm/error'
import { CustomError } from '@/lib/error'
import { DefaultOfficialPlatformId } from '@/ai/llm/model/ILlmModelProvider'
import { beginAiQuotaNoticeCycle, lastRequestedLoginReason, UserEventNames } from '@/user/UserEventNames'
import { onInuseModelChange } from '@/ai/llm/model/inuseModelChange'
import { AiPlatformName, EdgeMTPlatformName, isTranslateAbortError } from '@/services/translator/ITranslator'
import { canCreateTextTranslator, createTextTranslator } from './createTextTranslator'
import type { FulltextTranslateRuntimeDeps } from './BaseTextTranslator'
import {
  loadBookGlossary,
  lockGlossaryEntry,
  renameGlossaryEntry,
  saveBookGlossary,
  type BookGlossary,
} from './glossary'
import {
  applyConfirmedTranslationStart,
  applyReadingTranslationStart,
  createDefaultFulltextPrefs,
  loadFulltextTranslatePrefs,
  saveFulltextTranslatePrefs,
  type FulltextTranslatePrefsDeps,
} from './prefs'
import type {
  FulltextTranslatePrefs,
  ITextTranslator,
  TextTranslateDocProgress,
  TextTranslateSegmentCounts,
  TranslationDisplayMode,
} from './types'

export type FulltextTranslateControllerOptions = {
  prefsDeps: FulltextTranslatePrefsDeps
  runtime: FulltextTranslateRuntimeDeps
  getText: (key: string, fallback: string) => string
  onBusyChange?: (isBusy: boolean) => void
  onChapterProgress?: (progress: TextTranslateSegmentCounts | null) => void
  onSwitchedToAi?: () => void
  onEnabledChange?: (enabled: boolean) => void
  onPrefsChange?: (prefs: FulltextTranslatePrefs) => void
  onTranslateStart?: () => void
  onDocTranslated?: (docUrl: string) => void
}

export class FulltextTranslateController {
  prefs: FulltextTranslatePrefs = createDefaultFulltextPrefs()
  isBusy = false
  get prefsDeps() {
    return this.options.prefsDeps
  }
  private translator: ITextTranslator | null = null
  private translateAbortController: AbortController | null = null
  private tocAbortController: AbortController | null = null
  private tocRestoreInflight: Promise<void> | null = null
  /** Stops new AI requests without removing translations already on the page. */
  private accessPaused = false
  private unbindAccessResume: (() => void) | undefined
  private readonly translateProgressByUrl = new Map<string, TextTranslateDocProgress>()
  private removeInuseModelListener: (() => void) | undefined
  private lastVisibleKey = ''
  private disposed = false

  constructor(
    private readonly reader: Reader,
    private readonly options: FulltextTranslateControllerOptions,
  ) {
    this.bindEvents()
    this.bindAccessResume()
  }

  get enabled(): boolean {
    return this.prefs.enabled
  }

  get canUse(): boolean {
    return canCreateTextTranslator(this.reader)
  }

  getDisplayMode = (): TranslationDisplayMode => this.prefs.translationDisplayMode

  get simpleId(): string {
    return this.getSimpleIdId()
  }

  private prefsLoadedForResourceId: string | null = null

  initialize = async (): Promise<void> => {
    await this.loadPrefsIfNeeded()
    if (this.prefs.enabled && this.canUse) {
      await this.restoreTableOfContents()
      void this.translate()
    }
  }

  /**
   * Register cached-translation preprocess before the first document load,
   * so the iframe is written with translations and the first goto is exact.
   */
  prepareDocumentPreprocess = async (): Promise<void> => {
    await this.loadPrefsIfNeeded()
    if (!this.prefs.enabled || !this.canUse) {
      return
    }
    const translator = this.ensureTranslator()
    translator?.prepareForDocumentLoad()
    await this.restoreTableOfContents()
  }

  /**
   * Reapply cached TOC titles after reopen. Uses its own abort controller so
   * body translation / chapter switches cannot cancel the restore.
   */
  restoreTableOfContents = async (): Promise<void> => {
    if (this.disposed || !this.prefs.enabled || !this.canUse) {
      return
    }
    const to = this.prefs.targetLanguage?.trim() ?? ''
    if (isNullOrWhiteSpace(to) || to === 'auto') {
      return
    }
    if (this.tocRestoreInflight) {
      await this.tocRestoreInflight
      return
    }
    const translator = this.ensureTranslator()
    if (!translator) {
      return
    }
    const abortController = new AbortController()
    this.tocAbortController = abortController
    const task = translator
      .translateTableOfContents(this.getSimpleIdId(), to, abortController)
      .catch((error) => {
        this.onBackgroundTranslateError('translateTableOfContents', error)
      })
      .finally(() => {
        if (this.tocRestoreInflight === task) {
          this.tocRestoreInflight = null
        }
        if (this.tocAbortController === abortController) {
          this.tocAbortController = null
        }
      })
    this.tocRestoreInflight = task
    await task
  }

  private loadPrefsIfNeeded = async (): Promise<void> => {
    const simpleId = this.getSimpleIdId()
    if (this.prefsLoadedForResourceId === simpleId) {
      return
    }
    this.prefs = await loadFulltextTranslatePrefs(this.options.prefsDeps, this.bookIds())
    this.prefsLoadedForResourceId = simpleId
    this.options.onPrefsChange?.(this.prefs)
    this.options.onEnabledChange?.(this.prefs.enabled)
  }

  private bindEvents = () => {
    this.reader.events.on(EventNames.DocumentLoad, this.onDocumentLoad)
    this.reader.events.on(EventNames.ProgressChange, this.onVisibleChapterChange)
    this.reader.events.on(EventNames.ThemeChange, this.onThemeChange)
    this.removeInuseModelListener = onInuseModelChange(this.onInuseModelChange)
  }

  private unbindEvents = () => {
    this.reader.events.off(EventNames.DocumentLoad, this.onDocumentLoad)
    this.reader.events.off(EventNames.ProgressChange, this.onVisibleChapterChange)
    this.reader.events.off(EventNames.ThemeChange, this.onThemeChange)
    this.removeInuseModelListener?.()
    this.removeInuseModelListener = undefined
    this.unbindAccessResume?.()
    this.unbindAccessResume = undefined
  }

  private bindAccessResume = () => {
    const events = this.options.runtime.events
    events.on(UserEventNames.LoginSuccessfully, this.resumeAfterSignIn)
    events.on(UserEventNames.JoinMemberSuccessfully, this.resumeAfterSignIn)
    events.on(UserEventNames.RefreshUserSuccessfully, this.resumeAfterAccessGranted)
    events.on(UserEventNames.NeedLogin, this.onNeedLogin)
    events.on(UserEventNames.AiQuotaExhausted, this.onOfficialQuotaExhausted)
    this.unbindAccessResume = () => {
      events.off(UserEventNames.LoginSuccessfully, this.resumeAfterSignIn)
      events.off(UserEventNames.JoinMemberSuccessfully, this.resumeAfterSignIn)
      events.off(UserEventNames.RefreshUserSuccessfully, this.resumeAfterAccessGranted)
      events.off(UserEventNames.NeedLogin, this.onNeedLogin)
      events.off(UserEventNames.AiQuotaExhausted, this.onOfficialQuotaExhausted)
    }
  }

  private onNeedLogin = () => {
    if (lastRequestedLoginReason() !== 'officialAi') {
      return
    }
    this.onOfficialQuotaExhausted()
  }

  private onOfficialQuotaExhausted = () => {
    if (this.disposed || !this.prefs.enabled || this.prefs.type !== AiPlatformName) {
      return
    }
    this.pauseForAccessDenied()
  }

  private resumeAfterSignIn = () => {
    if (this.disposed || !this.accessPaused || !this.prefs.enabled) {
      return
    }
    this.clearAccessPause()
    void this.translate()
  }

  private resumeAfterAccessGranted = () => {
    if (this.disposed || !this.accessPaused || !this.prefs.enabled) {
      return
    }
    void this.resumeIfAccessAllows()
  }

  private resumeIfAccessAllows = async () => {
    if (this.disposed || !this.accessPaused || !this.prefs.enabled) {
      return
    }
    if (!(await this.hasAiAccess())) {
      return
    }
    this.accessPaused = false
    await this.translate()
  }

  private hasAiAccess = async (): Promise<boolean> => {
    const { account } = this.options.runtime
    const user = await account.getUser()
    if (!user?.accessToken) {
      return false
    }
    if (this.prefs.type !== AiPlatformName) {
      return true
    }
    const modelProvider = this.options.runtime.modelProvider
    const inuse = await modelProvider.getInuseModel()
    if (inuse.platformId !== DefaultOfficialPlatformId) {
      const settings = await modelProvider.getSettings()
      const setting = settings.find((item) => item.id === inuse.platformId)
      if (setting && !setting.isOfficial) {
        return true
      }
    }
    return (user.availableAITokenCount ?? 0) > 0
  }

  private pauseForAccessDenied = () => {
    if (this.disposed) {
      return
    }
    this.accessPaused = true
    this.translateAbortController?.abort()
    this.resetProgress()
  }

  private clearAccessPause = () => {
    this.accessPaused = false
  }

  private persistPrefs = async () => {
    await saveFulltextTranslatePrefs(this.options.prefsDeps, this.prefs, this.bookIds())
    this.options.onPrefsChange?.(this.prefs)
  }

  private ensureTranslator = (): ITextTranslator | null => {
    if (this.translator) {
      return this.translator
    }
    const translator = createTextTranslator(this.reader, () => this.prefs, this.options.runtime)
    if (!translator) {
      return null
    }
    this.translator = translator
    translator.prepareForDocumentLoad()
    return translator
  }

  private onThemeChange = async () => {
    if (!this.prefs.enabled) {
      return
    }
    const translator = this.ensureTranslator()
    await translator?.refreshSettings(this.getSimpleIdId(), true)
  }

  private onDocumentLoad = async (doc: IDocument) => {
    if (!this.prefs.enabled || !this.canUse || this.accessPaused) {
      return
    }
    await this.translateDocument(doc)
  }

  private onVisibleChapterChange = () => {
    if (this.disposed || !this.prefs.enabled || !this.canUse || this.accessPaused) {
      return
    }
    const key = [...this.visibleDocUrls()].sort().join('\n')
    if (!key || key === this.lastVisibleKey) {
      return
    }
    this.lastVisibleKey = key
    void this.translateMismatchedVisibleChapters()
  }

  private translateMismatchedVisibleChapters = async (): Promise<void> => {
    const to = this.prefs.targetLanguage?.trim() ?? ''
    if (isNullOrWhiteSpace(to) || to === 'auto') {
      return
    }
    const translator = this.ensureTranslator()
    if (!translator) {
      return
    }
    const visible = translator.listVisibleDocuments()
    for (const doc of visible) {
      if (await translator.matchesCurrentOptions(doc, to)) {
        continue
      }
      await this.translateDocument(doc)
    }
  }

  private getSimpleIdId = (): string => getSimpleId(this.reader)

  private bookIds = () => ({
    simpleId: this.reader.context?.id
  })

  private setBusy = (isBusy: boolean) => {
    this.isBusy = isBusy
    this.options.onBusyChange?.(isBusy)
  }

  private visibleDocUrls = (): Set<string> => {
    const translator = this.translator ?? this.ensureTranslator()
    return new Set((translator?.listVisibleDocuments() ?? []).map((doc) => doc.url))
  }

  private applyBusyFromSnapshot = () => {
    if (this.translateProgressByUrl.size === 0) {
      this.setBusy(false)
      this.options.onChapterProgress?.(null)
      return
    }
    const visibleUrls = this.visibleDocUrls()
    let chapterProgress: TextTranslateSegmentCounts | null = null
    let isBusy = false
    for (const [docUrl, state] of this.translateProgressByUrl) {
      if (!visibleUrls.has(docUrl) || state.progress < 0 || state.progress >= 1) {
        continue
      }
      isBusy = true
      if ((state.total ?? 0) > 0) {
        chapterProgress = { translated: state.translated ?? 0, total: state.total ?? 0 }
        break
      }
    }
    this.setBusy(isBusy)
    this.options.onChapterProgress?.(isBusy ? chapterProgress : null)
  }

  private markDocTranslated = (docUrl: string) => {
    this.translateProgressByUrl.delete(docUrl)
    this.options.onDocTranslated?.(docUrl)
  }

  private rememberDocProgress = (item: TextTranslateDocProgress) => {
    if (item.progress >= 1) {
      this.markDocTranslated(item.docUrl)
      return
    }
    const previous = this.translateProgressByUrl.get(item.docUrl)
    this.translateProgressByUrl.set(item.docUrl, {
      docUrl: item.docUrl,
      progress: item.progress,
      translated: item.translated ?? previous?.translated ?? 0,
      total: item.total ?? previous?.total ?? 0,
    })
  }

  private updateTranslateProgress = (_total: number, docs: TextTranslateDocProgress[]): void => {
    for (const item of docs) {
      this.rememberDocProgress(item)
    }
    this.applyBusyFromSnapshot()
  }

  private updateTranslateProgressSingleDoc = (
    docUrl: string,
    progress: number,
    counts?: TextTranslateSegmentCounts,
  ): void => {
    this.rememberDocProgress({
      docUrl,
      progress,
      translated: counts?.translated,
      total: counts?.total,
    })
    this.applyBusyFromSnapshot()
  }

  private resetProgress = () => {
    this.translateProgressByUrl.clear()
    this.setBusy(false)
    this.options.onChapterProgress?.(null)
  }

  private onBackgroundTranslateError = (label: string, error: unknown) => {
    if (isTranslateAbortError(error)) {
      return
    }
    if (isAiAccessDeniedError(error)) {
      this.pauseForAccessDenied()
      return
    }
    console.warn(label, error)
  }

  private notifyError = (error: unknown) => {
    if (isTranslateAbortError(error)) {
      return
    }
    if (isAiAccessDeniedError(error)) {
      this.pauseForAccessDenied()
      return
    }
    if (error instanceof CustomError && error.code === 'no-ai-provider') {
      this.reader.notifier?.error(
        this.options.getText(
          'reader.fulltextTranslateNoAiToken',
          'AI quota is exhausted. Choose another engine or configure an AI provider.',
        ),
      )
      return
    }
    const message = error instanceof Error ? error.message : String(error)
    this.reader.notifier?.error(
      message || this.options.getText('reader.fulltextTranslateFailed', 'Translation failed'),
    )
  }

  translate = async (): Promise<void> => {
    if (this.accessPaused || !this.canUse) {
      return
    }
    const to = this.prefs.targetLanguage?.trim() ?? ''
    if (isNullOrWhiteSpace(to) || to === 'auto') {
      this.reader.notifier?.info(
        this.options.getText('reader.fulltextTranslateSelectLanguage', 'Please select a target language first'),
      )
      return
    }
    if (!this.prefs.enabled) {
      this.prefs.enabled = true
      await this.persistPrefs()
      this.options.onEnabledChange?.(true)
    }
    const translator = this.ensureTranslator()
    if (!translator) {
      this.reader.notifier?.info(
        this.options.getText('reader.fulltextTranslateUnsupported', 'Full-text translation is not supported for this format'),
      )
      return
    }

    this.options.onTranslateStart?.()
    beginAiQuotaNoticeCycle()
    this.translateAbortController?.abort()
    const abortController = new AbortController()
    this.translateAbortController = abortController
    this.resetProgress()
    this.setBusy(true)
    try {
      const simpleId = this.getSimpleIdId()
      if (this.prefs.type === AiPlatformName) {
        void translator.ensureGlossaryExtracted(simpleId, to, abortController).catch((error) => {
          this.onBackgroundTranslateError('ensureGlossaryExtracted', error)
        })
      }
      void translator.translateTableOfContents(simpleId, to, abortController).catch((error) => {
        this.onBackgroundTranslateError('translateTableOfContents', error)
      })
      await translator.translate(simpleId, to, this.updateTranslateProgress, abortController)
    } catch (error) {
      this.notifyError(error)
    } finally {
      if (this.translateAbortController === abortController) {
        this.resetProgress()
      }
    }
  }

  translateDocument = async (doc: IDocument): Promise<void> => {
    if (!this.prefs.enabled || !this.canUse || this.accessPaused) {
      return
    }
    const to = this.prefs.targetLanguage?.trim() ?? ''
    if (isNullOrWhiteSpace(to) || to === 'auto') {
      return
    }
    const translator = this.ensureTranslator()
    if (!translator) {
      return
    }
    try {
      this.updateTranslateProgressSingleDoc(doc.url, 0)
      await translator.translateDocument(
        doc,
        to,
        this.updateTranslateProgressSingleDoc,
        this.translateAbortController ?? undefined,
      )
      this.markDocTranslated(doc.url)
      this.applyBusyFromSnapshot()
    } catch (error) {
      if (isTranslateAbortError(error)) {
        return
      }
      this.notifyError(error)
    }
  }

  closeFulltextTranslation = async (): Promise<void> => {
    this.clearAccessPause()
    this.translateAbortController?.abort()
    this.translateAbortController = null
    this.tocAbortController?.abort()
    this.tocAbortController = null
    this.tocRestoreInflight = null
    this.resetProgress()
    this.prefs.enabled = false
    await this.persistPrefs()
    this.options.onEnabledChange?.(false)
    const translator = this.translator
    this.translator = null
    try {
      await translator?.closeTranslate(this.getSimpleIdId())
    } catch (error) {
      console.warn('closeFulltextTranslation', error)
    }
    try {
      await translator?.dispose()
    } catch (error) {
      console.warn('closeFulltextTranslation', error)
    }
  }

  private onInuseModelChange = () => {
    if (this.disposed || !this.prefs.enabled || this.prefs.type !== AiPlatformName || !this.canUse) {
      return
    }
    this.clearAccessPause()
    void this.retranslateVisibleChapters()
  }

  /** Engine or in-use model changes only refresh the chapter on screen. */
  private retranslateVisibleChapters = async (): Promise<void> => {
    if (this.accessPaused || !this.canUse || !this.prefs.enabled) {
      return
    }
    const to = this.prefs.targetLanguage?.trim() ?? ''
    if (isNullOrWhiteSpace(to) || to === 'auto') {
      return
    }
    const translator = this.ensureTranslator()
    if (!translator) {
      return
    }
    beginAiQuotaNoticeCycle()
    this.translateAbortController?.abort()
    const abortController = new AbortController()
    this.translateAbortController = abortController
    this.resetProgress()

    const visible = translator.listVisibleDocuments()
    let appliedCurrentAi = false
    let startedTranslate = false
    for (const doc of visible) {
      if (abortController.signal.aborted) {
        return
      }
      if (await translator.matchesCurrentOptions(doc, to)) {
        if (this.prefs.type === AiPlatformName) {
          appliedCurrentAi = true
        }
        continue
      }
      const applied = await translator.applyCachedTranslation(doc, to)
      if (abortController.signal.aborted) {
        return
      }
      if (applied) {
        if (this.prefs.type === AiPlatformName) {
          appliedCurrentAi = true
        }
        continue
      }
      if (!startedTranslate) {
        this.options.onTranslateStart?.()
      }
      startedTranslate = true
      await this.translateDocument(doc)
    }
    this.lastVisibleKey = [...this.visibleDocUrls()].sort().join('\n')
    if (
      appliedCurrentAi &&
      !startedTranslate &&
      this.prefs.type === AiPlatformName &&
      !abortController.signal.aborted
    ) {
      this.options.onSwitchedToAi?.()
    }
  }

  updatePrefs = async (patch: Partial<FulltextTranslatePrefs>, retranslate?: boolean): Promise<void> => {
    if (retranslate) {
      this.clearAccessPause()
    }
    if (retranslate && this.prefs.enabled) {
      this.translateAbortController?.abort()
    }
    const previousType = this.prefs.type
    this.prefs = { ...this.prefs, ...patch }
    await this.persistPrefs()
    if (!this.prefs.enabled) {
      return
    }
    const translator = this.ensureTranslator()
    await translator?.refreshSettings(this.getSimpleIdId())
    if (!retranslate) {
      return
    }
    if (patch.type != null && patch.type !== previousType) {
      await this.retranslateVisibleChapters()
      return
    }
    await this.translate()
  }

  updateTranslationDisplayMode = async (mode: TranslationDisplayMode): Promise<void> => {
    await this.updatePrefs({ translationDisplayMode: mode })
  }

  confirmAndTranslate = async (next: FulltextTranslatePrefs): Promise<void> => {
    this.clearAccessPause()
    this.prefs = applyConfirmedTranslationStart(next)
    await this.persistPrefs()
    this.options.onEnabledChange?.(true)
    await this.translate()
  }

  startReadingTranslation = async (): Promise<void> => {
    this.clearAccessPause()
    if (!this.canUse) {
      this.reader.notifier?.info(
        this.options.getText(
          'reader.fulltextTranslateUnsupported',
          'Full-text translation is not supported for this format',
        ),
      )
      return
    }
    const uiLanguage = this.options.prefsDeps.getUiLanguage() || 'en'
    const translator = await this.options.prefsDeps.getTranslator(EdgeMTPlatformName)
    const languages = await translator.getLanguages(uiLanguage)
    const language = await translator.getLanguage(uiLanguage, languages)
    this.prefs = applyReadingTranslationStart(this.prefs, language.code || uiLanguage)
    await this.persistPrefs()
    this.options.onEnabledChange?.(true)
    await this.translate()
  }

  dismissOffer = async (): Promise<void> => {
    this.prefs = { ...this.prefs, offerDismissed: true }
    await this.persistPrefs()
  }

  dismissAiQualityHint = async (): Promise<void> => {
    if (this.prefs.aiQualityHintDismissed) {
      return
    }
    this.prefs = { ...this.prefs, aiQualityHintDismissed: true }
    await this.persistPrefs()
  }

  loadGlossary = async (): Promise<BookGlossary> =>
    loadBookGlossary(this.options.runtime, this.getSimpleIdId(), this.prefs.targetLanguage?.trim() ?? '')

  ensureGlossaryExtracted = async (): Promise<BookGlossary> => {
    const simpleId = this.getSimpleIdId()
    const to = this.prefs.targetLanguage?.trim() ?? ''
    const translator = this.ensureTranslator()
    if (this.prefs.type === AiPlatformName) {
      await translator?.ensureGlossaryExtracted(simpleId, to, this.translateAbortController ?? undefined)
    }
    return loadBookGlossary(this.options.runtime, simpleId, to)
  }

  lockGlossaryName = async (entryId: string): Promise<BookGlossary> => {
    const next = lockGlossaryEntry(await this.loadGlossary(), entryId)
    await saveBookGlossary(this.options.runtime, next)
    await this.translator?.applyLockedGlossaryToOpenDocuments()
    return next
  }

  renameGlossaryName = async (entryId: string, target: string): Promise<BookGlossary> => {
    const next = renameGlossaryEntry(await this.loadGlossary(), entryId, target)
    await saveBookGlossary(this.options.runtime, next)
    await this.translator?.applyLockedGlossaryToOpenDocuments()
    return next
  }

  async dispose(): Promise<void> {
    if (this.disposed) {
      return
    }
    this.disposed = true
    this.unbindEvents()
    this.translateAbortController?.abort()
    this.translateAbortController = null
    this.tocAbortController?.abort()
    this.tocAbortController = null
    this.tocRestoreInflight = null
    await this.translator?.dispose()
    this.translator = null
  }
}
