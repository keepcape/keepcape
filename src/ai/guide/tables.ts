import { TableNames } from '@/stores/TableNames'

export const RESOURCE_QUESTIONS_TABLE = TableNames.ResourceQuestionsTableName

export interface ResourceQuestions {
  questions: string[]
}
