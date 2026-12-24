import type { IAccount } from '@/account'
import type { ILlmModelProvider } from '@/ai/llm/model/ILlmModelProvider'

export type AiModelAvailability =
  | { ok: true }
  | { ok: false; reason: 'need-login' | 'no-token' | 'no-model' }

export type UsableAiModelDeps = {
  account: Pick<IAccount, 'getUser'>
  modelProvider: ILlmModelProvider
}

export const resolveAiModelAvailability = (input: {
  hasCustomModel: boolean
  isLoggedIn: boolean
  tokenCount: number
}): AiModelAvailability => {
  if (input.hasCustomModel || (input.isLoggedIn && input.tokenCount > 0)) {
    return { ok: true }
  }
  if (!input.isLoggedIn) {
    return { ok: false, reason: 'need-login' }
  }
  if (input.tokenCount <= 0) {
    return { ok: false, reason: 'no-token' }
  }
  return { ok: false, reason: 'no-model' }
}

export const isUsableAiModel = (input: {
  hasCustomModel: boolean
  isLoggedIn: boolean
  tokenCount: number
}) => resolveAiModelAvailability(input).ok

export const resolveUsableAiModel = async (deps: UsableAiModelDeps) => {
  try {
    const modelProvider = deps.modelProvider
    const customSettings = await modelProvider.getSettings(true)
    const hasCustomModel = customSettings.some((setting) => (setting.models ?? []).some((model) => model.name.trim()))
    const user = await deps.account.getUser()
    return resolveAiModelAvailability({
      hasCustomModel,
      isLoggedIn: !!user?.accessToken,
      tokenCount: user?.availableAITokenCount ?? 0,
    })
  } catch {
    return { ok: false as const, reason: 'no-model' as const }
  }
}

export const hasUsableAiModel = async (deps: UsableAiModelDeps) =>
  (await resolveUsableAiModel(deps)).ok
