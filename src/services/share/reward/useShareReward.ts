import { ref } from 'vue'
import type { IApiClient } from '@/api/IApiClient'
import { isLoggedIn } from '@/user'
import { checkShareTopupEligible, isAlreadyShared } from './shareTopup'

const isShareRewardOpen = ref(false)
const isShareRewardEligible = ref(false)

export const markShareRewardClaimed = () => {
  isShareRewardEligible.value = false
}

export const useShareReward = (apiClient?: IApiClient) => {
  const openShareReward = () => {
    isShareRewardOpen.value = true
  }

  const closeShareReward = () => {
    isShareRewardOpen.value = false
  }

  const refreshShareRewardEligibility = async () => {
    if (!isLoggedIn() || !apiClient) {
      isShareRewardEligible.value = false
      return false
    }
    try {
      const result = await checkShareTopupEligible(apiClient)
      const eligible = result?.success === true && !isAlreadyShared(result)
      isShareRewardEligible.value = eligible
      return eligible
    } catch {
      isShareRewardEligible.value = false
      return false
    }
  }

  return {
    isShareRewardOpen,
    isShareRewardEligible,
    openShareReward,
    closeShareReward,
    refreshShareRewardEligibility,
  }
}
