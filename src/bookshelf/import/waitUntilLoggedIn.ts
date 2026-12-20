import { watch } from 'vue'
import type { IEventEmitter } from '@foxycape/core/kernal'
import { useHomeShellStore } from '@/stores'
import { UserEventNames } from '@/user'
import { isLoggedIn } from '@/user/userQueries'
import { useBookshelfStore } from '../useBookshelfStore'

/** Wait for an app login. The import sheet covers the login layer, so close it first. */
export const waitUntilLoggedIn = async (events?: IEventEmitter) => {
  if (isLoggedIn()) {
    return true
  }
  if (!events) {
    return false
  }
  const bookshelf = useBookshelfStore()
  if (bookshelf.isImportPanelOpen) {
    bookshelf.closeImportPanel()
  }
  const home = useHomeShellStore()
  return new Promise<boolean>((resolve) => {
    let settled = false
    const finish = (value: boolean) => {
      if (settled) {
        return
      }
      settled = true
      events.off(UserEventNames.LoginSuccessfully, onSuccess)
      stopWatch()
      resolve(value)
    }
    const onSuccess = () => finish(true)
    events.on(UserEventNames.LoginSuccessfully, onSuccess)
    const stopWatch = watch(
      () => home.isLoginOpen,
      (open) => {
        if (!open) {
          finish(isLoggedIn())
        }
      },
    )
    home.openLogin()
  })
}
