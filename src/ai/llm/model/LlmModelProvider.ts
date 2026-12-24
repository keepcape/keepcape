import type { IEventEmitter, ILocale } from '@foxycape/core/kernal'
import { removeAll } from '@foxycape/core/kernal/common/array'
import { getRandomId } from '@foxycape/core/kernal/common/uuid'
import type { IAccount } from '@/account'
import type { IKVStorage } from '@/storage/IKVStorage'
import { notifyOfficialQuotaExhausted } from '@/user/officialAiAccess'
import type { IAiErrorThrower } from '../IAiErrorThrower'
import type { LlmModel, LlmSetting } from '../types'
import {
  DefaultOfficialModelName,
  DefaultOfficialPlatformId,
  type ILlmModelProvider,
  type InuseModel,
  type ModelCapability,
} from './ILlmModelProvider'
import { emitInuseModelChange } from './inuseModelChange'

const LLM_MODELS_TABLE = 'llm-models'
const LIST_MODELS_TIMEOUT_MS = 8000

const cloneModel = (model: LlmModel): LlmModel => ({
  name: model.name,
  title: model.title,
  isInUse: model.isInUse,
  maxInput: model.maxInput,
  maxOutput: model.maxOutput,
  supportReasoning: model.supportReasoning,
  supportJson: model.supportJson,
  supportMultimodal: model.supportMultimodal,
  isOfficial: model.isOfficial,
  preferSummary: model.preferSummary,
  supportLongContext: model.supportLongContext,
})

const cloneSetting = (setting: LlmSetting): LlmSetting => ({
  id: setting.id,
  platform: setting.platform,
  models: (setting.models ?? []).map(cloneModel),
  baseUrl: setting.baseUrl,
  apiKey: setting.apiKey,
  isOfficial: setting.isOfficial,
  preferModels: setting.preferModels ? [...setting.preferModels] : undefined,
  providerWebsite: setting.providerWebsite,
})

export type LlmModelProviderDeps = {
  kv: IKVStorage
  account: Pick<IAccount, 'getUser'>
  locale: Pick<ILocale, 'getText'>
  isLoggedIn: () => boolean
}

export class LlmModelProvider implements ILlmModelProvider {
  constructor(
    private readonly deps: LlmModelProviderDeps,
    private readonly errorThrower: IAiErrorThrower,
    private readonly events: Pick<IEventEmitter, 'emit'>,
  ) {}

  addSetting = async (setting: LlmSetting): Promise<LlmSetting> => {
    const next = cloneSetting(setting)
    if (!next.id) {
      next.id = getRandomId()
    }
    if (!next.baseUrl) {
      throw new Error('Missing baseUrl')
    }
    if (!next.platform) {
      throw new Error('Missing platform name')
    }
    await this.deps.kv.set(LLM_MODELS_TABLE, next.id, next)
    return next
  }

  updateSetting = async (setting: LlmSetting): Promise<void> => {
    if (!setting.id) {
      return
    }
    await this.deps.kv.set(LLM_MODELS_TABLE, setting.id, cloneSetting(setting))
  }

  removeSetting = async (settingId: string): Promise<boolean> => {
    if (!settingId) {
      return false
    }
    const exist = await this.deps.kv.get<LlmSetting>(LLM_MODELS_TABLE, settingId)
    if (!exist) {
      return false
    }
    await this.deps.kv.delete(LLM_MODELS_TABLE, settingId)
    return true
  }

  getSettings = async (custom?: boolean): Promise<LlmSetting[]> => {
    const settingMap = await this.deps.kv.getAll<LlmSetting>(LLM_MODELS_TABLE)
    const allSettings = Array.from(settingMap.values())
    const autoSetting = allSettings.find((x) => x.id === DefaultOfficialPlatformId)
    removeAll(allSettings, (x) => x.isOfficial)
    if (custom) {
      return allSettings
    }
    const setDefaultModel = !!autoSetting?.models?.find((x) => x.isInUse) || allSettings.length === 0
    allSettings.unshift(this.getDefaultSetting(setDefaultModel))
    return allSettings
  }

  addModel = async (platformId: string, model: LlmModel): Promise<void> => {
    const addingModel = cloneModel(model)
    const settings = await this.getSettings()
    const setting = settings.find((x) => x.id === platformId)
    if (!setting) {
      return
    }
    if (setting.models) {
      const existModel = setting.models.find((x) => x.name.toLowerCase() === addingModel.name.toLowerCase())
      if (!existModel) {
        setting.models.push(addingModel)
      } else {
        existModel.title = addingModel.title ?? existModel.title
      }
    } else {
      setting.models = [addingModel]
    }
    await this.deps.kv.set(LLM_MODELS_TABLE, setting.id, setting)
  }

  removeModel = async (settingId: string, model: string): Promise<void> => {
    const settings = await this.getSettings()
    const setting = settings.find((x) => x.id === settingId)
    if (!setting) {
      return
    }
    removeAll(setting.models, (x) => x.name === model)
    await this.deps.kv.set(LLM_MODELS_TABLE, setting.id, setting)
  }

  setInUseModel = async (platformId: string, model: string): Promise<void> => {
    const settings = await this.getSettings()
    const setting = settings.find((x) => x.id === platformId)
    if (!setting) {
      this.errorThrower.throw('Not found ai platform: ' + (platformId ?? ''), 'no-ai-provider')
    }
    for (const item of settings) {
      for (const m of item.models ?? []) {
        m.isInUse = item.id === platformId && m.name === model
      }
    }
    for (const item of settings) {
      await this.updateSetting(item)
    }
    emitInuseModelChange({ platformId, model })
  }

  getInuseModel = async (): Promise<InuseModel> => {
    const settings = await this.getSettings()
    const setting = settings.find((x) => x.models?.find((y) => y.isInUse))
    const model = setting?.models?.find((x) => x.isInUse)
    if (!setting || !model?.name) {
      return {
        platformId: DefaultOfficialPlatformId,
        model: DefaultOfficialModelName,
        modelLabel: this.officialModelLabel(),
      }
    }
    return {
      platformId: setting.id,
      model: model.name,
      modelLabel: this.resolveModelLabel(setting, model),
    }
  }

  getModel = async (capability: ModelCapability) => {
    const settings = await this.getSettings()
    const user = await this.deps.account.getUser()
    if (user && (user.availableAITokenCount ?? 0) <= 0) {
      removeAll(settings, (x) => x.isOfficial)
      if (settings.length === 0) {
        notifyOfficialQuotaExhausted(this.events, { intensity: 'dialog', isLoggedIn: this.deps.isLoggedIn })
        this.errorThrower.throw('Official AI quota used up', 'no-ai-token')
      }
    }

    let setting: LlmSetting | undefined
    if (capability === 'summary') {
      setting = settings.find((x) => x.models?.find((y) => y.preferSummary))
    } else if (capability === 'vision' || capability === 'multimodal') {
      setting = settings.find((x) => x.models?.find((y) => y.supportMultimodal))
      if (!setting) {
        return { platformId: DefaultOfficialPlatformId, model: DefaultOfficialModelName }
      }
    }

    if (!setting) {
      setting = settings.find((x) => x.models?.find((y) => y.isInUse))
    }

    if (setting) {
      const model = setting.models.find((x) => x.isInUse)
      return { platformId: setting.id, model: model?.name ?? DefaultOfficialModelName }
    }
    return { platformId: DefaultOfficialPlatformId, model: DefaultOfficialModelName }
  }

  listModels = async (baseUrl: string, apiKey: string): Promise<LlmModel[]> => {
    const OpenAI = (await import('openai')).default
    const openai = new OpenAI({
      apiKey,
      baseURL: baseUrl,
      dangerouslyAllowBrowser: true,
      timeout: LIST_MODELS_TIMEOUT_MS,
      maxRetries: 0,
    })
    const pageModels = await openai.models.list()
    if (!pageModels) {
      return []
    }
    const models: LlmModel[] = []
    for (const pm of pageModels.data) {
      models.push({ name: pm.id, title: pm.id })
    }
    models.sort((a, b) => a.name.localeCompare(b.name))
    return models
  }

  private officialModelLabel = (): string =>
    this.deps.locale.getText('reader.officialModel', 'Official model')

  private resolveModelLabel = (setting: LlmSetting, model: LlmModel): string => {
    const isOfficial = setting.isOfficial || setting.id === DefaultOfficialPlatformId
    if (isOfficial) {
      return this.officialModelLabel()
    }
    return model.title || model.name || ''
  }

  private getDefaultSetting = (setDefaultModel?: boolean): LlmSetting => ({
    id: DefaultOfficialPlatformId,
    isOfficial: true,
    platform: 'Official',
    baseUrl: '',
    models: [
      {
        isOfficial: true,
        name: DefaultOfficialModelName,
        title: 'Official model',
        isInUse: setDefaultModel,
      },
    ],
  })
}
