import { toBookshelfPorts } from '@/bookshelf/IBookshelfPorts'
import { isReadingBackgroundBusy } from '@/fulltext-translate/readingBackground/flight'
import { getHostContext } from '@/hostContext'
import { useWorkspaceStore } from '@/stores'

export const shelfPorts = () =>
  toBookshelfPorts(getHostContext(), {
    workspace: useWorkspaceStore(),
    isBookBusy: isReadingBackgroundBusy,
  })
