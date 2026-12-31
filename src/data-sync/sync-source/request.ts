/** Caller-supplied HTTP. The app adds auth headers and handles 401. */
export type DriveRequest = (input: string, init?: RequestInit) => Promise<Response>
