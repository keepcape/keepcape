export type IGuideQuestionGenerator = {
  generateQuestions: (
    simpleId: string,
    progressCallback?: (progress: number) => void,
  ) => Promise<string[]>
  getQuestions: (simpleId: string) => Promise<string[]>
}
