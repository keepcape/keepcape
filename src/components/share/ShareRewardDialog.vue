<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue'
import { X } from '@lucide/vue'
import { AppModal } from '@/components/ui/overlay'
import { Button } from '@/components/ui/button'
import { getHostContext, hasHostContext } from '@/hostContext'
import { useLocale } from '@/i18n'
import { refreshAvailableAiTokenCount } from '@/user-center/aiUsage'
import { useHomeShellStore, useWorkspaceStore } from '@/stores'
import {
  presetShareText,
  readCachedShareDraft,
  rewriteShareText,
  SHARE_PAGE_URL,
  stripShareUrls,
  writeCachedShareDraft,
} from '@/services/share/reward/shareDraft'
import { checkShareTopupEligible, claimShareTopup, isAlreadyShared } from '@/services/share/reward/shareTopup'
import { markShareRewardClaimed, useShareReward } from '@/components/share/useShareReward'

type ShareMode = 'desktop' | 'system' | 'fallback'

const { isShareRewardOpen, closeShareReward } = useShareReward(
  hasHostContext() ? getHostContext().apiClient : undefined,
  () => hasHostContext() && getHostContext().services.userSession.isLoggedIn(),
)
const { t, language } = useLocale()
const workspace = useWorkspaceStore()
const homeShell = useHomeShellStore()

const draft = ref('')
const alreadyClaimed = ref(false)
const rewardGranted = ref(false)
const showConfirm = ref(false)
const isClaiming = ref(false)
const isRewriting = ref(false)
const isPreparing = ref(false)
const statusMessage = ref('')
const copied = ref(false)
const shareMode = ref<ShareMode>('desktop')
const isWeChat = ref(false)
let confirmTimer: ReturnType<typeof globalThis.setTimeout> | null = null
let rewriteSerial = 0

const clearConfirmTimer = () => {
  if (confirmTimer) {
    globalThis.clearTimeout(confirmTimer)
    confirmTimer = null
  }
}

const detectMode = () => {
  const agent = globalThis.navigator.userAgent
  isWeChat.value = /MicroMessenger/i.test(agent)
  if (isWeChat.value) {
    shareMode.value = 'fallback'
    return
  }
  const isMobile =
    globalThis.window.matchMedia('(max-width: 767px)').matches ||
    /Android|iPhone|iPad|Mobile/i.test(agent)
  if (!isMobile) {
    shareMode.value = 'desktop'
    return
  }
  shareMode.value = typeof globalThis.navigator.share === 'function' ? 'system' : 'fallback'
}

const resetDialog = () => {
  clearConfirmTimer()
  showConfirm.value = false
  rewardGranted.value = false
  isClaiming.value = false
  statusMessage.value = ''
  copied.value = false
  alreadyClaimed.value = false
  const cached = readCachedShareDraft(language.value)
  if (cached) {
    draft.value = cached
    isPreparing.value = false
    return
  }
  draft.value = ''
  isPreparing.value = true
}

const checkReward = async () => {
  if (!hasHostContext()) {
    return
  }
  try {
    const result = await checkShareTopupEligible(getHostContext().apiClient)
    if (!result?.success && isAlreadyShared(result)) {
      alreadyClaimed.value = true
      markShareRewardClaimed()
    }
  } catch {
    alreadyClaimed.value = false
  }
}

const armConfirm = () => {
  if (alreadyClaimed.value) {
    return
  }
  clearConfirmTimer()
  showConfirm.value = false
  confirmTimer = globalThis.setTimeout(() => {
    showConfirm.value = true
    confirmTimer = null
  }, 3000)
}

const openPlatform = (platform: 'weibo' | 'x' | 'facebook' | 'linkedin') => {
  const url = encodeURIComponent(SHARE_PAGE_URL)
  const text = encodeURIComponent(draft.value)
  const target =
    platform === 'weibo'
      ? `https://service.weibo.com/share/share.php?url=${url}&title=${text}`
      : platform === 'x'
        ? `https://twitter.com/intent/tweet?url=${url}&text=${text}`
        : platform === 'facebook'
          ? `https://www.facebook.com/sharer/sharer.php?u=${url}`
          : `https://www.linkedin.com/sharing/share-offsite/?url=${url}`
  const popup = globalThis.window.open(target, '_blank')
  if (!popup) {
    return
  }
  popup.opener = null
  armConfirm()
}

const shareWithSystem = async () => {
  if (typeof globalThis.navigator.share !== 'function') {
    shareMode.value = 'fallback'
    return
  }
  try {
    await globalThis.navigator.share({
      title: 'Keepcape',
      text: draft.value,
      url: SHARE_PAGE_URL,
    })
    armConfirm()
  } catch (error: unknown) {
    if (error instanceof globalThis.DOMException && error.name === 'AbortError') {
      return
    }
    shareMode.value = 'fallback'
  }
}

const copyDraft = async () => {
  const sentence = draft.value.trim()
  const text = sentence ? `${sentence} ${SHARE_PAGE_URL}` : SHARE_PAGE_URL
  try {
    await getHostContext().clipboard.writeText(text)
  } catch {
    return
  }
  copied.value = true
  globalThis.window.setTimeout(() => {
    copied.value = false
  }, 1500)
  armConfirm()
}

const rewrite = async (manual = false) => {
  if (isRewriting.value && !manual) {
    return
  }
  const serial = ++rewriteSerial
  const requestLocale = language.value
  isRewriting.value = true
  statusMessage.value = ''
  try {
    if (!hasHostContext()) {
      throw new Error('missing host')
    }
    const next = stripShareUrls(await rewriteShareText(getHostContext().apiClient, requestLocale))
    if (serial !== rewriteSerial) {
      return
    }
    if (!next) {
      throw new Error('empty share rewrite')
    }
    writeCachedShareDraft(requestLocale, next)
    if (isShareRewardOpen.value && language.value === requestLocale) {
      draft.value = next
    }
  } catch {
    if (serial !== rewriteSerial || !isShareRewardOpen.value) {
      return
    }
    const cached = readCachedShareDraft(language.value)
    draft.value = cached || presetShareText(language.value)
    if (manual) {
      statusMessage.value = t('shareReward.regenerateFailed', 'Could not write another line. Using the preset instead.')
    }
  } finally {
    if (serial === rewriteSerial) {
      isRewriting.value = false
      isPreparing.value = false
    }
  }
}

const claimReward = async () => {
  if (isClaiming.value || alreadyClaimed.value || !hasHostContext()) {
    return
  }
  isClaiming.value = true
  statusMessage.value = ''
  try {
    const host = getHostContext()
    const result = await claimShareTopup(host.apiClient)
    if (result?.success) {
      alreadyClaimed.value = true
      showConfirm.value = false
      rewardGranted.value = true
      markShareRewardClaimed()
      try {
        await refreshAvailableAiTokenCount(host.apiClient, host.account)
      } catch {
        // 领取已经成功，用量页下次打开会再同步余额
      }
      return
    }
    if (isAlreadyShared(result)) {
      alreadyClaimed.value = true
      showConfirm.value = false
      markShareRewardClaimed()
      statusMessage.value = t('shareReward.already', 'You already claimed this.')
      return
    }
    statusMessage.value = t('shareReward.failed', 'Could not add the tokens. Try again later.')
  } catch {
    statusMessage.value = t('shareReward.failed', 'Could not add the tokens. Try again later.')
  } finally {
    isClaiming.value = false
  }
}

const viewUsage = () => {
  closeShareReward()
  workspace.showHome()
  homeShell.openUserSection('aiUsage')
}

watch(isShareRewardOpen, (open) => {
  if (!open) {
    clearConfirmTimer()
    return
  }
  detectMode()
  resetDialog()
  void checkReward()
  if (!draft.value) {
    void rewrite(false)
  }
})

onBeforeUnmount(() => {
  clearConfirmTimer()
})
</script>

<template>
  <AppModal
    :open="isShareRewardOpen"
    overlay-id="share-reward"
    overlay-class="z-[80]"
    panel-id="share-reward-dialog"
    panel-class="flex w-[min(520px,100%)] flex-col gap-4"
    @close="closeShareReward"
  >
    <header class="flex items-center gap-2">
      <h2 class="min-w-0 flex-1 truncate text-base font-medium">
        {{ t('shareReward.title', 'Share') }}
      </h2>
      <Button
        type="button"
        size="icon-sm"
        variant="ghost"
        :aria-label="t('shareReward.decline', 'I don\'t want to share')"
        @click="closeShareReward"
      >
        <X class="size-4" />
      </Button>
    </header>

    <div
      v-if="rewardGranted"
      class="flex flex-col gap-3"
    >
      <p class="text-sm leading-6">
        {{ t('shareReward.rewarded', '1M tokens have been added.') }}
      </p>
      <Button
        type="button"
        variant="outline"
        data-id="share-reward-view-usage"
        @click="viewUsage"
      >
        {{ t('shareReward.viewUsage', 'View usage') }}
      </Button>
    </div>

    <div
      v-else-if="showConfirm && !alreadyClaimed"
      class="flex flex-col gap-2"
    >
      <Button
        type="button"
        variant="outline"
        :disabled="isClaiming"
        data-id="share-reward-confirm"
        @click="claimReward"
      >
        {{ t('shareReward.shared', 'I shared it') }}
      </Button>
      <Button
        type="button"
        variant="outline"
        data-id="share-reward-decline"
        @click="closeShareReward"
      >
        {{ t('shareReward.decline', 'I don\'t want to share') }}
      </Button>
      <p
        v-if="statusMessage"
        class="text-sm text-muted-foreground"
      >
        {{ statusMessage }}
      </p>
    </div>

    <template v-else>
      <p
        class="rounded-xl border p-3 text-sm leading-6"
        :class="isPreparing ? 'text-muted-foreground' : ''"
        data-id="share-reward-draft"
      >
        {{ isPreparing ? t('shareReward.preparing', 'Preparing a line to share…') : draft }}
      </p>
      <template v-if="!isPreparing">
        <div class="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            :disabled="isRewriting || alreadyClaimed"
            data-id="share-reward-regenerate"
            @click="rewrite(true)"
          >
            {{
              isRewriting
                ? t('shareReward.regenerating', 'Writing another line…')
                : t('shareReward.regenerate', 'Try another line')
            }}
          </Button>
        </div>
        <div
          v-if="shareMode === 'system'"
          class="grid gap-2"
        >
          <Button
            type="button"
            data-id="share-reward-system"
            @click="shareWithSystem"
          >
            {{ t('shareReward.title', 'Share') }}
          </Button>
        </div>
        <div
          v-else-if="shareMode === 'desktop'"
          class="grid grid-cols-2 gap-2"
        >
          <Button
            type="button"
            variant="outline"
            data-id="share-reward-weibo"
            @click="openPlatform('weibo')"
          >
            {{ t('shareReward.weibo', 'Weibo') }}
          </Button>
          <Button
            type="button"
            variant="outline"
            data-id="share-reward-x"
            @click="openPlatform('x')"
          >
            {{ t('shareReward.x', 'X') }}
          </Button>
          <Button
            type="button"
            variant="outline"
            data-id="share-reward-facebook"
            @click="openPlatform('facebook')"
          >
            {{ t('shareReward.facebook', 'Facebook') }}
          </Button>
          <Button
            type="button"
            variant="outline"
            data-id="share-reward-linkedin"
            @click="openPlatform('linkedin')"
          >
            {{ t('shareReward.linkedin', 'LinkedIn') }}
          </Button>
        </div>
        <div
          v-else
          class="grid gap-2"
        >
          <Button
            type="button"
            variant="outline"
            @click="openPlatform('weibo')"
          >
            {{ t('shareReward.weibo', 'Weibo') }}
          </Button>
          <Button
            type="button"
            variant="outline"
            @click="openPlatform('x')"
          >
            {{ t('shareReward.x', 'X') }}
          </Button>
          <Button
            type="button"
            variant="outline"
            @click="openPlatform('facebook')"
          >
            {{ t('shareReward.facebook', 'Facebook') }}
          </Button>
          <Button
            type="button"
            variant="outline"
            @click="openPlatform('linkedin')"
          >
            {{ t('shareReward.linkedin', 'LinkedIn') }}
          </Button>
          <Button
            type="button"
            variant="outline"
            data-id="share-reward-copy"
            @click="copyDraft"
          >
            {{ copied ? t('shareReward.copied', 'Copied') : t('shareReward.copy', 'Copy text') }}
          </Button>
        </div>
        <p
          v-if="isWeChat"
          class="text-sm text-muted-foreground"
        >
          {{
            t(
              'shareReward.wechatHint',
              'WeChat cannot open the system share sheet. Open this page in a browser, then share.',
            )
          }}
        </p>
      </template>
      <p
        v-if="alreadyClaimed && !statusMessage"
        class="text-sm text-muted-foreground"
      >
        {{ t('shareReward.already', 'You already claimed this.') }}
      </p>
      <p
        v-if="statusMessage"
        class="text-sm text-muted-foreground"
      >
        {{ statusMessage }}
      </p>
    </template>
  </AppModal>
</template>
