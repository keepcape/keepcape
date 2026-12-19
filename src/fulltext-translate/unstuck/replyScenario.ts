export const plainVoice =
  'Talk as if you are sitting beside the reader, and speak about the text. Say the plain meaning directly. Do not talk about the reader being stuck, and do not open with a stock phrase such as "this passage means" or "according to the context".'

export const pronunciationForm =
  'When you give a pronunciation, put the source language\'s own form immediately after the word and before the sense: IPA for English, wrapped in slashes such as /ˈkəʊldli/, tone-marked pinyin for Chinese, kana for Japanese, and the usual phonetic guide or IPA for other languages. If a reader of the reply language cannot read that notation, add one reading aid in the reply language\'s script, in parentheses, right after the source word\'s pronunciation. The reading aid is a pronunciation of the source word, not a meaning. Do not add a reading to a gloss or translation in the reply language. Omit the pronunciation when unsure. Do not invent one. Do not repeat it later. On the second match, give a pronunciation only for a proper name, or when the pronunciation itself blocks understanding.'

export const scenarioChoice = (replyLanguage: string, uiLanguage: string) =>
  [
    `Reply language: ${replyLanguage}. Interface language: ${uiLanguage}.`,
    'Compare the languages themselves, not the code strings. zh-Hans, zh-CN, and zh-cn are the same language. en-US and en are the same language.',
    'Judge the selection\'s language from the selection, the nearby text, and the book. Do not name that language. Do not say which situation you chose.',
    'Stop at the first match.',
    'First: the selection\'s language differs from the reply language. The reader is reading a foreign text and needs this point made clear in the reply language.',
    'Second: the selection\'s language, the reply language, and the interface language are the same. The reader already speaks this language and does not know this word, this sense, or this sentence.',
    `Third: the selection\'s language matches the reply language, and the interface language does not. The reader is staying inside the reply language. Write in the reply language. Do not switch to the interface language.`,
  ].join(' ')
