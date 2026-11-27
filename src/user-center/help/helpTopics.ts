export type HelpTopicId =
  | 'readWithoutAccount'
  | 'addBooks'
  | 'marksAndProgress'
  | 'signInAndSync'
  | 'aiQuota'

export type HelpTopic = {
  id: HelpTopicId
  titleKey: string
  titleFallback: string
  bodyKey: string
  bodyFallback: string
}

export const HELP_TOPICS: HelpTopic[] = [
  {
    id: 'readWithoutAccount',
    titleKey: 'userCenter.helpReadWithoutAccount',
    titleFallback: 'Can I read without signing in?',
    bodyKey: 'userCenter.helpReadWithoutAccountBody',
    bodyFallback:
      'Yes. After you import a book, you can read, highlight, and take notes on this device. Sign in for cloud sync and membership.',
  },
  {
    id: 'addBooks',
    titleKey: 'userCenter.helpAddBooks',
    titleFallback: 'How do I add books to the shelf?',
    bodyKey: 'userCenter.helpAddBooksBody',
    bodyFallback:
      'The bookshelf opens EPUB, PDF, HTML, TXT, MOBI, AZW3, and FB2. Use “Import files” or “Import folder” to add books to the shelf. Some browsers cannot pick a folder—import files instead.',
  },
  {
    id: 'marksAndProgress',
    titleKey: 'userCenter.helpMarksAndProgress',
    titleFallback: 'Will my highlights, notes, and progress be lost?',
    bodyKey: 'userCenter.helpMarksAndProgressBody',
    bodyFallback:
      'Select text to highlight, add a note, or bookmark. Find them later in the Annotations sidebar. Progress is saved with the book, so you can pick up where you stopped.\n\nWithout signing in, this stays on this device.\n\nIf you delete the book from the shelf, its highlights, notes, and bookmarks are deleted with it.\n\nIf you clear the cache and include “Downloaded book files”, cloud and link books download again the next time you open them. Books imported into the app stay. Shelf entries, notes, and highlights remain. If you include “Imported fonts” or “Collected images”, those are deleted too.\n\nIf you mark a book as “Don\'t sync this document”, only the cloud file is removed. The local file, notes, and highlights stay.',
  },
  {
    id: 'signInAndSync',
    titleKey: 'userCenter.helpSignInAndSync',
    titleFallback: 'How do I continue on another device?',
    bodyKey: 'userCenter.helpSignInAndSyncBody',
    bodyFallback:
      'Sign in and join Basic or Pro, then turn on cloud sync.\n\nSync can keep progress, highlights, notes, translations, AI records, book files, and covers. All books sync by default.\n\nIf you turn sync off, data stays on this device and can be lost if it breaks or you uninstall the app.',
  },
  {
    id: 'aiQuota',
    titleKey: 'userCenter.helpAiQuota',
    titleFallback: 'What if I run out of AI quota?',
    bodyKey: 'userCenter.helpAiQuotaBody',
    bodyFallback:
      'You can buy a token pack without joining a plan. If official AI quota runs out, buy a token pack, or use your own API key. Your key does not use official quota.\n\nQuestions are answered from the book you have open, and you can return to the passage.',
  },
]
