export class CustomError extends Error {
  constructor(
    message?: string,
    public code?: ErrorCode,
  ) {
    super(message)
  }
}

export type ErrorCode = string & {}
