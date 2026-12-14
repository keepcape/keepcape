<script setup lang="ts">
import { onBeforeUnmount, watch } from 'vue'
import { Button } from '@/components/ui/button'
import { AppModal } from '@/components/ui/overlay'
import { useLocale } from '@/i18n'
import { setAccessGateOccupied } from '@/user'
import { memberTrialPromptOpen, settleMemberTrialPrompt } from './trialPrompt'

const { t } = useLocale()

const close = () => {
  settleMemberTrialPrompt()
}

watch(
  memberTrialPromptOpen,
  (open) => {
    setAccessGateOccupied(open)
  },
  { immediate: true },
)

onBeforeUnmount(() => {
  if (memberTrialPromptOpen.value) {
    setAccessGateOccupied(false)
  }
})
</script>

<template>
  <AppModal
    :open="memberTrialPromptOpen"
    overlay-class="z-[70]"
    overlay-id="member-trial-prompt"
    panel-id="member-trial-prompt-panel"
    panel-class="w-[min(360px,100%)]"
    @close="close"
  >
    <p class="text-sm leading-6" data-id="member-trial-prompt-text">
      {{
        t(
          'membership.tryFeatureTip',
          'You are trying a member feature. Each member feature includes a 7-day trial.',
        )
      }}
    </p>
    <div class="mt-4 flex justify-end">
      <Button type="button" data-id="member-trial-prompt-ok" @click="close">
        {{ t('bookshelf.confirm', 'OK') }}
      </Button>
    </div>
  </AppModal>
</template>
