import type { Reader } from '@foxycape/core/kernal'
import { createFulltextPrefsHostDeps, type FulltextTranslatePrefsHost } from './createFulltextPrefsHostDeps'
import { createTextTranslator } from './createTextTranslator'
import { loadFulltextTranslatePrefs } from './prefs'
import type { FulltextTranslateRuntimeDeps } from './BaseTextTranslator'

export const prepareFulltextPreprocessIfEnabled = async (
  reader: Reader,
  host: FulltextTranslatePrefsHost & FulltextTranslateRuntimeDeps,
): Promise<void> => {
  const prefs = await loadFulltextTranslatePrefs(createFulltextPrefsHostDeps(host), {
    simpleId: reader.context?.id
  })
  if (!prefs.enabled) {
    return
  }
  const translator = createTextTranslator(reader, () => prefs, host)
  translator?.prepareForDocumentLoad()
}
