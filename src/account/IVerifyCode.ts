export const SmsType = {
  Register: 1,
  FindPassword: 2,
  Login: 3,
  BindEmail: 4,
} as const

type SmsTypeValue = (typeof SmsType)[keyof typeof SmsType]

export type IVerifyCode = {
  send: (account: string, smsType: SmsTypeValue) => Promise<unknown>
}
