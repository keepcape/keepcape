export type NetdiskAuthorizeCallbacks = {
  success?: () => Promise<void>
  failed?: () => Promise<void>
}

/** Device netdisk consent. Does not sign the user in. */
export interface INetdiskAuthorize {
  authorize: (platform: string, callbacks?: NetdiskAuthorizeCallbacks) => Promise<void>
}
