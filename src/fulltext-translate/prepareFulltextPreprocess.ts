import type { Reader } from '@foxycape/core/kernal'
import { createFulltextPrefsHostDeps } from './createFulltextPrefsHostDeps'
import { createTextTranslator } from './createTextTranslator'
import { loadFulltextTranslatePrefs } from './prefs'

export const prepareFulltextPreprocessIfEnabled = async (reader: Reader): Promise<void> => {
  const prefs = await loadFulltextTranslatePrefs(createFulltextPrefsHostDeps(), {
    simpleId: reader.context?.id
  })
  if (!prefs.enabled) {
    return
  }
  const translator = createTextTranslator(reader, () => prefs)
  translator?.prepareForDocumentLoad()
}
