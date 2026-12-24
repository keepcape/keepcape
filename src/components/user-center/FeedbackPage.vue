<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { CircleCheck, Copy, ExternalLink, GitPullRequest, LoaderCircle, Mail, MessageCircle } from '@lucide/vue'
import { isNullOrWhiteSpace } from '@foxycape/core/kernal/common/text'
import { Button } from '@/components/ui/button'
import { useAdaptiveChrome } from '@/composables'
import { getHostContext, hasHostContext } from '@/hostContext'
import { useCurrentUser } from '@/components/user/useCurrentUser'
import { useLocale } from '@/i18n'
import { asApiResult } from '@/api'
import { DomNotifier } from '@/notifier/DomNotifier'
import { THIN_SCROLLBAR_CLASS } from '@/styles/thinScrollbar'
import { visibleContactChannels, type ContactChannel, type ContactChannelId } from '@/user-center/contactChannels'

const CONTENT_MAX_LENGTH = 1000
const CONTACT_MAX_LENGTH = 200

const { t } = useLocale()
const currentUser = useCurrentUser(() =>
  hasHostContext() ? getHostContext().services.userSession : undefined,
)
const { isCoarsePointer } = useAdaptiveChrome()
const notifier = new DomNotifier()
const content = ref('')
const contact = ref('')
const isSubmitting = ref(false)
const hasSubmitted = ref(false)

const fieldClass =
  'w-full rounded-md border bg-transparent px-2.5 py-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px]'

const canSubmit = computed(
  () => !isSubmitting.value && !isNullOrWhiteSpace(content.value),
)

const channelIcon = (id: ContactChannelId) => {
  if (id === 'github') {
    return GitPullRequest
  }
  if (id === 'email') {
    return Mail
  }
  return MessageCircle
}

watch(
  () => currentUser.value?.email,
  (email) => {
    if (isNullOrWhiteSpace(contact.value) && email?.trim()) {
      contact.value = email.trim()
    }
  },
  { immediate: true },
)

const onCopy = async (value: string) => {
  try {
    await getHostContext().clipboard.writeText(value)
    notifier.success(t('userCenter.feedbackCopied', 'Copied'))
  } catch {
    notifier.error(t('userCenter.feedbackCopyFailed', 'Could not copy'))
  }
}

const onOpenChannel = (channel: ContactChannel) => {
  const href = channel.href?.trim()
  if (!href) {
    if (channel.copyValue?.trim()) {
      void onCopy(channel.copyValue.trim())
    }
    return
  }
  if (hasHostContext()) {
    void getHostContext().urlOpener.openUrl(href)
    return
  }
  window.open(href, '_blank', 'noopener,noreferrer')
}

const onContinue = () => {
  hasSubmitted.value = false
}

const onSubmit = async () => {
  const text = content.value.trim()
  if (!text || isSubmitting.value) {
    return
  }
  if (!hasHostContext()) {
    notifier.error(t('userCenter.feedbackFailed', 'Could not send feedback'))
    return
  }
  isSubmitting.value = true
  try {
    const result = asApiResult(
      await getHostContext().apiClient.post(
        '/reader/feedback/create',
        {
          dataJson: JSON.stringify({
            content: text,
            contact: contact.value.trim(),
          }),
        },
        true,
      ),
    )
    if (result?.success) {
      content.value = ''
      hasSubmitted.value = true
      return
    }
    notifier.error(
      result?.description || result?.message || t('userCenter.feedbackFailed', 'Could not send feedback'),
    )
  } catch {
    notifier.error(t('userCenter.feedbackFailed', 'Could not send feedback'))
  } finally {
    isSubmitting.value = false
  }
}
</script>

<template>
  <div
    class="min-h-0 flex-1 overflow-y-auto px-4 py-4"
    :class="THIN_SCROLLBAR_CLASS"
    data-id="user-center-feedback"
  >
    <div class="mx-auto flex w-full max-w-lg flex-col gap-8">
      <section data-id="user-center-feedback-channels">
        <h3 class="px-1 text-sm font-medium">
          {{ t('userCenter.feedbackChannels', 'Community and contact') }}
        </h3>
        <p class="mt-1 px-1 text-xs text-muted-foreground">
          {{
            t(
              'userCenter.feedbackChannelsLead',
              'Technical issues are best reported on GitHub. Use the other channels if you prefer not to.',
            )
          }}
        </p>
        <div class="mt-3 flex flex-col gap-1">
          <div
            v-for="channel in visibleContactChannels"
            :key="channel.id"
            class="flex items-center gap-2 rounded-md px-2 py-1.5"
            :data-id="`user-center-feedback-channel-${channel.id}`"
          >
            <button
              class="flex min-w-0 flex-1 items-center gap-3 rounded-md px-1 py-1.5 text-start text-sm hover:bg-accent"
              :class="isCoarsePointer ? 'min-h-11' : ''"
              type="button"
              :data-id="`user-center-feedback-channel-${channel.id}-open`"
              @click="onOpenChannel(channel)"
            >
              <component
                :is="channelIcon(channel.id)"
                class="size-4 shrink-0 text-muted-foreground"
              />
              <span class="min-w-0 flex-1">
                <span class="block truncate">{{ t(channel.labelKey, channel.labelFallback) }}</span>
                <span class="mt-0.5 block truncate text-xs text-muted-foreground">
                  {{ t(channel.detailKey, channel.detailFallback) }}
                </span>
                <span
                  v-if="channel.noteKey"
                  class="mt-0.5 block truncate text-xs text-muted-foreground"
                >
                  {{ t(channel.noteKey, channel.noteFallback) }}
                </span>
              </span>
            </button>
            <Button
              v-if="channel.copyValue"
              type="button"
              variant="ghost"
              :size="isCoarsePointer ? 'icon' : 'icon-sm'"
              :class="isCoarsePointer ? 'min-h-11 min-w-11' : ''"
              :data-id="`user-center-feedback-channel-${channel.id}-copy`"
              :title="t('userCenter.feedbackCopy', 'Copy')"
              @click="onCopy(channel.copyValue)"
            >
              <Copy />
            </Button>
            <Button
              v-if="channel.href"
              type="button"
              variant="ghost"
              :size="isCoarsePointer ? 'icon' : 'icon-sm'"
              :class="isCoarsePointer ? 'min-h-11 min-w-11' : ''"
              :data-id="`user-center-feedback-channel-${channel.id}-link`"
              :title="t('userCenter.feedbackOpen', 'Open')"
              @click="onOpenChannel(channel)"
            >
              <ExternalLink />
            </Button>
          </div>
        </div>
      </section>

      <section data-id="user-center-feedback-form">
        <h3 class="px-1 text-sm font-medium">
          {{ t('userCenter.feedbackForm', 'Write to us') }}
        </h3>
        <div
          v-if="hasSubmitted"
          class="mt-3 flex flex-col items-center gap-3 px-1"
          data-id="user-center-feedback-thanks"
        >
          <CircleCheck
            class="size-10 text-green-600 dark:text-green-500"
            aria-hidden="true"
          />
          <p class="text-center text-base">
            {{ t('userCenter.feedbackSuccess', 'Thank you for your feedback.') }}
          </p>
          <Button
            type="button"
            variant="outline"
            :class="isCoarsePointer ? 'min-h-11' : ''"
            data-id="user-center-feedback-continue"
            @click="onContinue"
          >
            {{ t('userCenter.feedbackContinue', 'Send more feedback') }}
          </Button>
        </div>
        <form
          v-else
          class="mt-3 flex flex-col gap-3 px-1"
          @submit.prevent="onSubmit"
        >
          <label class="flex flex-col gap-1.5">
            <span class="text-sm">{{ t('userCenter.feedbackContent', 'Message') }}</span>
            <textarea
              v-model="content"
              :class="fieldClass"
              class="min-h-28 resize-y"
              :maxlength="CONTENT_MAX_LENGTH"
              required
              :placeholder="t('userCenter.feedbackContentPlaceholder', 'What would you like to tell us?')"
              data-id="user-center-feedback-content"
            />
          </label>
          <label class="flex flex-col gap-1.5">
            <span class="text-sm">{{ t('userCenter.feedbackContact', 'Contact') }}</span>
            <input
              v-model="contact"
              :class="fieldClass"
              type="text"
              :maxlength="CONTACT_MAX_LENGTH"
              :placeholder="t('userCenter.feedbackContactPlaceholder', 'Your email')"
              data-id="user-center-feedback-contact"
            >
          </label>
          <div class="flex justify-end">
            <Button
              type="submit"
              :disabled="!canSubmit"
              :class="isCoarsePointer ? 'min-h-11' : ''"
              data-id="user-center-feedback-submit"
            >
              <LoaderCircle
                v-if="isSubmitting"
                class="size-4 animate-spin"
              />
              {{
                isSubmitting
                  ? t('userCenter.feedbackSubmitting', 'Sending…')
                  : t('userCenter.feedbackSubmit', 'Submit')
              }}
            </Button>
          </div>
        </form>
      </section>
    </div>
  </div>
</template>
