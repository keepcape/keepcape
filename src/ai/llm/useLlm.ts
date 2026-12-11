import type { IEventEmitter } from '@foxycape/core/kernal'
import { AiErrorThrower } from './AiErrorThrower'
import type { ILlmClient } from './ILlmClient'
import { LlmClient } from './LlmClient'
import type { ILlmModelProvider } from './model/ILlmModelProvider'
import { LlmModelProvider, type LlmModelProviderDeps } from './model/LlmModelProvider'
import type { LlmDeps } from './types'

let cachedProvider: ILlmModelProvider | undefined
let cachedClient: ILlmClient | undefined

export const useModelProvider = (
  deps: LlmModelProviderDeps,
  events: Pick<IEventEmitter, 'emit'>,
): ILlmModelProvider => {
  if (!cachedProvider) {
    cachedProvider = new LlmModelProvider(deps, new AiErrorThrower(events), events)
  }
  return cachedProvider
}

export const useLlmClient = (
  deps: LlmDeps,
  events: Pick<IEventEmitter, 'emit'>,
): ILlmClient => {
  if (!cachedClient) {
    const modelProvider = useModelProvider(
      { kv: deps.kv, account: deps.account, locale: deps.locale },
      events,
    )
    cachedClient = new LlmClient(deps, modelProvider, new AiErrorThrower(events), events)
  }
  return cachedClient
}
