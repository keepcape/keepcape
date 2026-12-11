import type { IEventEmitter } from '@foxycape/core/kernal'
import { getHostContext } from '@/hostContext'
import { AiErrorThrower } from './AiErrorThrower'
import type { ILlmClient } from './ILlmClient'
import { LlmClient } from './LlmClient'
import type { ILlmModelProvider } from './model/ILlmModelProvider'
import { LlmModelProvider } from './model/LlmModelProvider'
import type { LlmDeps } from './types'

export type Llm = {
  client: ILlmClient
  modelProvider: ILlmModelProvider
}

export const createLlm = async (
  deps: LlmDeps,
  events: Pick<IEventEmitter, 'emit'>,
): Promise<Llm> => {
  const errorThrower = new AiErrorThrower(events)
  const modelProvider = new LlmModelProvider(
    { kv: deps.kv, account: deps.account, locale: deps.locale },
    errorThrower,
    events,
  )
  const client = new LlmClient(deps, modelProvider, errorThrower, events)
  return { client, modelProvider }
}

let cached: Promise<Llm> | undefined

export const getLlm = async (): Promise<Llm> => {
  if (!cached) {
    const { apiClient, account, aiQuota, storage, events, locale } = getHostContext()
    cached = createLlm(
      {
        apiClient,
        account,
        aiQuota,
        kv: storage.kv,
        locale,
      },
      events,
    )
  }
  return cached
}
