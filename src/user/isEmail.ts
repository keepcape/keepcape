export const emailPattern = /^(\w)+(\.\w+)*@(\w)+((\.\w{2,3}){1,3})$/

export const isEmail = (value: string) => emailPattern.test(value)
