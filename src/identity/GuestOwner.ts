import type { IOwner } from './IOwner'

/** Local owner used by a host that has no account. Matches the anonymous storage owner. */
export class GuestOwner implements IOwner {
  getOwnerId = async () => ''
}
