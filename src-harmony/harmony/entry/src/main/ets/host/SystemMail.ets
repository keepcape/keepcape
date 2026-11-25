import { common } from '@kit.AbilityKit'
import { AppWindowHost } from './AppWindowHost'

export const isMailtoUrl = (url: string): boolean => {
  const target = url.trim()
  const schemeEnd = target.indexOf(':')
  if (schemeEnd <= 0) {
    return false
  }
  return target.substring(0, schemeEnd).toLowerCase() === 'mailto'
}

/** Opens the system mail composer. A missing mail app rejects without changing the reader page. */
export const openSystemMail = async (url: string): Promise<void> => {
  const target = url.trim()
  if (!isMailtoUrl(target)) {
    throw new Error('Unable to open mail')
  }
  const context: common.UIAbilityContext | undefined = AppWindowHost.abilityContext
  if (!context) {
    throw new Error('Unable to open mail')
  }
  await context.startAbility({
    action: 'ohos.want.action.sendToData',
    uri: target,
    parameters: {
      'ability.params.backToOtherMissionStack': true,
    },
  })
}
