import type { LlmModel, LlmSetting } from '../types'

export const DefaultOfficialPlatformId = 'lhx-auto-platformid'
export const DefaultOfficialModelName = 'lhx-auto-model'

export type ModelCapability = 'text' | 'multimodal' | 'vision' | (string & {})

export type InuseModel = {
  platformId: string
  model: string
  modelLabel: string
}

export type ILlmModelProvider = {
  addSetting: (setting: LlmSetting) => Promise<LlmSetting>
  updateSetting: (setting: LlmSetting) => Promise<void>
  removeSetting: (settingId: string) => Promise<boolean>
  /**
   * @param custom when true, return only user-configured platforms
   */
  getSettings: (custom?: boolean) => Promise<LlmSetting[]>
  addModel: (platformId: string, model: LlmModel) => Promise<void>
  removeModel: (platformId: string, model: string) => Promise<void>
  setInUseModel: (platformId: string, model: string) => Promise<void>
  getModel: (capability: ModelCapability) => Promise<{ platformId: string; model: string }>
  getInuseModel: () => Promise<InuseModel>
  listModels: (baseUrl: string, apiKey: string) => Promise<LlmModel[]>
}
