<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { X } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { AppModal } from '@/components/ui/overlay'
import { useAdaptiveChrome } from '@/composables'
import { useLocale } from '@/i18n'
import { getHostContext, hasHostContext } from '@/hostContext'
import { useHomeShellStore, useWorkspaceStore } from '@/stores'
import { canShowUpgradePopup } from '@/updater/upgradeLog'
import {
  APP_REVIEW_POPUP_DELAY_MS,
  canShowAlreadyReviewedButton,
  markClickedGoReview,
  markPromptShown,
  markReviewed,
  readAppReviewState,
  shouldAutoPrompt,
  type AppReviewState,
} from '@/app-review/appReviewState'
import { canRequestAppReview, requestAppReview } from '@/app-review/requestAppReview'

const { t } = useLocale()
const { isCoarsePointer } = useAdaptiveChrome()
const homeShell = useHomeShellStore()
const workspace = useWorkspaceStore()
const reviewState = ref<AppReviewState>(readAppReviewState())

const isOpen = computed(() => homeShell.moreDialog === 'appReview')
const showAlreadyReviewed = computed(() => canShowAlreadyReviewedButton(reviewState.value))
const isForeignBlocked = computed(
  () =>
    homeShell.isLoginOpen ||
    homeShell.isDeleteAccountOpen ||
    homeShell.isChangelogOpen ||
    (homeShell.moreDialog !== null && homeShell.moreDialog !== 'appReview'),
)

let delayTimer = 0
let hasAttempted = false
let isPendingRetry = false

const refreshState = () => {
  reviewState.value = readAppReviewState()
}

const canAttempt = () =>
  hasHostContext() &&
  canRequestAppReview(getHostContext()) &&
  shouldAutoPrompt({
    state: readAppReviewState(),
    firstUsedAt: getHostContext().settings.firstUsedAt,
  }) &&
  canShowUpgradePopup({
    view: workspace.view,
    isBlocked: isForeignBlocked.value,
  })

const attemptShow = () => {
  if (hasAttempted || isOpen.value) {
    return
  }
  if (!canAttempt()) {
    isPendingRetry = true
    return
  }
  isPendingRetry = false
  hasAttempted = true
  if (
    !canShowUpgradePopup({
      view: workspace.view,
      isBlocked: isForeignBlocked.value,
    })
  ) {
    hasAttempted = false
    isPendingRetry = true
    return
  }
  reviewState.value = markPromptShown()
  homeShell.openMoreDialog('appReview')
}

const close = () => {
  homeShell.closeMoreDialog()
}

const onGoReview = async () => {
  reviewState.value = markClickedGoReview()
  close()
  await requestAppReview(getHostContext())
}

const onAlreadyReviewed = () => {
  reviewState.value = markReviewed()
  close()
}

onMounted(() => {
  delayTimer = window.setTimeout(() => {
    attemptShow()
  }, APP_REVIEW_POPUP_DELAY_MS)
})

onBeforeUnmount(() => {
  window.clearTimeout(delayTimer)
})

watch(isOpen, (open) => {
  if (open) {
    refreshState()
  }
})

watch([() => workspace.view, isForeignBlocked], () => {
  if (isPendingRetry) {
    attemptShow()
  }
})
</script>

<template>
  <AppModal
    :open="isOpen"
    overlay-id="app-review-dialog"
    panel-class="w-[min(360px,100%)]"
    @close="close"
  >
    <Button
      type="button"
      size="icon-sm"
      variant="ghost"
      class="absolute end-2 top-2"
      :title="t('reader.close', 'Close')"
      data-id="app-review-close"
      @click="close"
    >
      <X class="size-4" />
    </Button>
    <h2 class="mb-2 pe-8 text-sm font-medium">
      {{ t('app.rateApp', 'Rate the app') }}
    </h2>
    <p class="text-sm text-muted-foreground">
      {{
        t(
          'app.rateAppHint',
          'If it helped while you were reading, a written review in the store is welcome.',
        )
      }}
    </p>
    <div class="mt-5 flex flex-col gap-2">
      <Button
        type="button"
        :class="isCoarsePointer ? 'min-h-11' : ''"
        data-id="app-review-go"
        @click="onGoReview"
      >
        {{ t('app.rateAppGo', 'Write a review') }}
      </Button>
      <Button
        v-if="showAlreadyReviewed"
        type="button"
        variant="outline"
        :class="isCoarsePointer ? 'min-h-11' : ''"
        data-id="app-review-already"
        @click="onAlreadyReviewed"
      >
        {{ t('app.rateAppAlready', 'I already rated') }}
      </Button>
    </div>
  </AppModal>
</template>
