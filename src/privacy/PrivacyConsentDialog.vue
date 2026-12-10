<script setup lang="ts">
import { ref } from 'vue'
import { Button } from '@/components/ui/button'
import { AppModal } from '@/components/ui/overlay'
import { getHostContext } from '@/hostContext'
import { legalDocHrefs } from '@/user-center/legalDocHrefs'

const emit = defineEmits<{
  agreed: []
}>()

const isBusy = ref(false)
const legal = legalDocHrefs('zh-cn')

const openLegalDoc = (href: string) => {
  void getHostContext().urlOpener.openUrl(href)
}

const onAgree = async () => {
  if (isBusy.value) {
    return
  }
  isBusy.value = true
  try {
    await getHostContext().privacyConsent?.agree()
    emit('agreed')
  } catch {
    isBusy.value = false
  }
}

const onDecline = async () => {
  if (isBusy.value) {
    return
  }
  isBusy.value = true
  try {
    await getHostContext().privacyConsent?.decline()
  } finally {
    isBusy.value = false
  }
}
</script>

<template>
  <AppModal
    :close-on-backdrop="false"
    overlay-id="privacy-consent-overlay"
    panel-id="privacy-consent"
    panel-class="w-[min(440px,100%)]"
  >
    <h2 class="text-base font-semibold text-foreground">用户服务协议与隐私政策提示</h2>
    <p class="mt-4 text-sm leading-6 text-foreground">
      欢迎你信任并使用 Keepcape!我们依据相关法律制定了 Keepcape 的
      <button
        type="button"
        class="text-brand-primary underline underline-offset-2"
        data-id="privacy-consent-terms"
        @click="openLegalDoc(legal.termsOfService)"
      >
        《服务条款》
      </button>
      和
      <button
        type="button"
        class="text-brand-primary underline underline-offset-2"
        data-id="privacy-consent-privacy"
        @click="openLegalDoc(legal.privacyPolicy)"
      >
        《隐私政策》
      </button>
      来帮助你了解我们收集、使用、存储和共享个人信息的情况，请你在点击之前仔细阅读并充分理解相关条款，以便了解自己的相关权利。如你同意，请点击“同意并继续”开始接受我们的服务。
    </p>
    <div class="mt-6 flex gap-3">
      <Button
        type="button"
        variant="outline"
        class="flex-1"
        data-id="privacy-consent-decline"
        :disabled="isBusy"
        @click="onDecline"
      >
        不同意
      </Button>
      <Button
        type="button"
        class="flex-1"
        data-id="privacy-consent-agree"
        :disabled="isBusy"
        @click="onAgree"
      >
        同意并继续
      </Button>
    </div>
  </AppModal>
</template>
