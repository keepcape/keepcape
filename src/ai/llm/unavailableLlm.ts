import type { ILlmClient } from './ILlmClient'
import type { ILlmModelProvider } from './model/ILlmModelProvider'
import { DefaultOfficialModelName, DefaultOfficialPlatformId } from './model/ILlmModelProvider'

export const createUnavailableLlmClient = (): ILlmClient => ({
  complete: async () => {
    throw new Error('LLM is not available')
  },
  cancel: async () => undefined,
  cancelAll: async () => undefined,
  resolveModel: async () => ({
    platformId: DefaultOfficialPlatformId,
    model: DefaultOfficialModelName,
    capability: 'text',
  }),
})

export const createUnavailableModelProvider = (): ILlmModelProvider => ({
  addSetting: async (setting) => setting,
  updateSetting: async () => undefined,
  removeSetting: async () => false,
  getSettings: async () => [],
  addModel: async () => undefined,
  removeModel: async () => undefined,
  setInUseModel: async () => undefined,
  getModel: async () => ({
    platformId: DefaultOfficialPlatformId,
    model: DefaultOfficialModelName,
  }),
  getInuseModel: async () => ({
    platformId: DefaultOfficialPlatformId,
    model: DefaultOfficialModelName,
    modelLabel: DefaultOfficialModelName,
  }),
  listModels: async () => [],
})
