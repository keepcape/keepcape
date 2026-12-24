import { onBeforeUnmount, ref } from 'vue'
import type { IUserSession } from '@/user/IUserSession'
import type { User } from '@/user/types'

export const useCurrentUser = (sessionSource: () => IUserSession | undefined) => {
  const currentUser = ref<User | undefined>(sessionSource()?.getCurrentUser())
  const session = sessionSource()
  const unsubscribe = session?.subscribe(() => {
    currentUser.value = session.getCurrentUser()
  })

  onBeforeUnmount(() => {
    unsubscribe?.()
  })

  return currentUser
}
