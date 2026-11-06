import { getHostContext } from '@/hostContext'
import type { ILlmClient } from './ILlmClient'
import { LlmClient } from './LlmClient'
import type { ILlmModelProvider } from './model/ILlmModelProvider'
import { LlmModelProvider } from './model/LlmModelProvider'
import type { LlmDeps } from './types'

export type Llm = {
  client: ILlmClient
  modelProvider: ILlmModelProvider
}

export const createLlm = async (deps: LlmDeps): Promise<Llm> => {
  const modelProvider = new LlmModelProvider(deps)
  const client = new LlmClient(deps, modelProvider)
  return { client, modelProvider }
}

let cached: Promise<Llm> | undefined

export const getLlm = async (): Promise<Llm> => {
  if (!cached) {
    const { apiClient, account, aiQuota, storage } = getHostContext()
    cached = createLlm({
      apiClient,
      account,
      aiQuota,
      kv: storage.kv,
    })
  }
  return cached
}
