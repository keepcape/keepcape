import type { IEventEmitter } from '@foxycape/core/kernal'
import { AiErrorThrower } from './AiErrorThrower'
import type { ILlmClient } from './ILlmClient'
import { LlmClient } from './LlmClient'
import type { ILlmModelProvider } from './model/ILlmModelProvider'
import { LlmModelProvider } from './model/LlmModelProvider'
import type { LlmDeps } from './types'

export const createLlmServices = (
  deps: LlmDeps,
  events: Pick<IEventEmitter, 'emit'>,
): { llm: ILlmClient; modelProvider: ILlmModelProvider } => {
  const errorThrower = new AiErrorThrower(events)
  const modelProvider = new LlmModelProvider(
    { kv: deps.kv, account: deps.account, locale: deps.locale, isLoggedIn: deps.isLoggedIn },
    errorThrower,
    events,
  )
  const llm = new LlmClient(deps, modelProvider, errorThrower, events)
  return { llm, modelProvider }
}
