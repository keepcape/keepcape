export type IVerifyCode = {
  send: (account: string, smsType: number) => Promise<unknown>
}
