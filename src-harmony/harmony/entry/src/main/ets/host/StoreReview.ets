import { common, Want } from '@kit.AbilityKit'
import { commentManager } from '@kit.AppGalleryKit'
import { AppWindowHost } from './AppWindowHost'

const openWriteReviewPage = async (context: common.UIAbilityContext): Promise<void> => {
  const bundleName = context.abilityInfo.bundleName
  const want: Want = {
    action: 'ohos.want.action.appdetail',
    uri: 'store://appgallery.huawei.com/app/detail?id=' + bundleName + '&action=write-review',
  }
  await context.startAbility(want)
}

/** In-app comment dialog, then the AppGallery write-review page. */
export const openStoreReview = async (): Promise<void> => {
  const context: common.UIAbilityContext | undefined = AppWindowHost.abilityContext
  if (!context) {
    throw new Error('Store review is not available')
  }
  try {
    await commentManager.showCommentDialog(context)
  } catch (_dialogError) {
    try {
      await openWriteReviewPage(context)
    } catch (_pageError) {
      throw new Error('Store review is not available')
    }
  }
}
