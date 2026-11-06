import type { User } from '@/user/types'

/** Netdisk tickets live in their own store. Account records must not keep them. */
export const omitNetdiskOauths = (user: User): User => {
  if (!user.oauths?.some((item) => item.scopeType === 'netdisk')) {
    return user
  }
  return {
    ...user,
    oauths: user.oauths.filter((item) => item.scopeType !== 'netdisk'),
  }
}
