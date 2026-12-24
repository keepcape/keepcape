export type IPdfPasswordPrompt = {
  prompt: (reason: string) => Promise<string | null>
}

export const createWindowPdfPasswordPrompt = (): IPdfPasswordPrompt => ({
  prompt: async (reason) => {
    if (typeof window === 'undefined' || typeof window.prompt !== 'function') {
      return null
    }
    return window.prompt(reason)
  },
})
