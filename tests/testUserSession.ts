import { getHostContext, hasHostContext } from '@/hostContext'
import { createUserSession } from '@/user/userQueries'
import type { User } from '@/user/types'

export type { User } from '@/user/types'
export {
  UserEventNames,
  requestLogin,
  consumePendingLoginRequest,
  requestAiQuotaNotice,
  beginAiQuotaNoticeCycle,
  consumePendingAiQuotaNotice,
  requestStorageFullNotice,
  consumePendingStorageFullNotice,
  setAccessGateOccupied,
} from '@/user/UserEventNames'
export { isEmail } from '@/user/isEmail'
export { createUserSession } from '@/user/userQueries'

const fallbackSession = createUserSession()

export const testUserSession = () => {
  if (!hasHostContext()) {
    return fallbackSession
  }
  const host = getHostContext()
  host.services.userSession ??= createUserSession()
  return host.services.userSession
}

export const setCurrentUser = (value?: User) => {
  testUserSession().setCurrentUser(value)
}

export const currentUser = {
  get value() {
    return testUserSession().getCurrentUser()
  },
}
