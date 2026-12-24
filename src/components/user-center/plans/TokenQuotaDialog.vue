<script setup lang="ts">
import { computed } from 'vue'
import { X } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { AppModal } from '@/components/ui/overlay'
import { useLocale } from '@/i18n'
import { SMALL_SCROLLBAR_CLASS } from '@/styles/thinScrollbar'
import { formatTokenAmount } from '@/user-center/aiUsage'
import { estimateTokenQuota, formatQuotaCount } from '@/user-center/plans/tokenQuotaEstimate'

const props = defineProps<{
  open: boolean
  tokens: number
}>()

const emit = defineEmits<{
  close: []
}>()

const { t, language } = useLocale()
const estimate = computed(() => estimateTokenQuota(props.tokens))
const amountLabel = computed(() => formatTokenAmount(props.tokens))
const countLabel = (count: number) => formatQuotaCount(count, language.value)
</script>

<template>
  <AppModal
    :open="open"
    overlay-id="user-center-plans-token-quota"
    panel-class="flex max-h-full w-[min(440px,100%)] flex-col"
    @close="emit('close')"
  >
    <Button
      type="button"
      size="icon-sm"
      variant="ghost"
      class="absolute end-2 top-2"
      data-id="user-center-plans-token-quota-close"
      @click="emit('close')"
    >
      <X class="size-4" />
    </Button>
    <h3 class="mb-2 shrink-0 pe-8 text-sm font-medium">
      {{ t('userCenter.plansTokenQuotaTitle', 'AI quota') }}
    </h3>
    <div
      class="min-h-0 flex-1 overflow-y-auto text-xs leading-5 text-muted-foreground"
      :class="SMALL_SCROLLBAR_CLASS"
    >
      <p
        v-if="tokens <= 0"
        data-id="user-center-plans-token-quota-empty"
      >
        {{ t('userCenter.plansTokenQuotaEmpty', 'You need to configure your own AI model.') }}
      </p>
      <p
        v-else
        data-id="user-center-plans-token-quota-lead"
      >
        {{
          t('userCenter.plansTokenQuotaLead', '{amount} is about enough for any one of these:', {
            amount: amountLabel,
          })
        }}
      </p>
      <ul
        v-if="tokens > 0"
        class="mt-3 flex list-disc flex-col gap-1.5 ps-4"
      >
        <li data-id="user-center-plans-token-quota-explain">
          {{
            t('userCenter.plansTokenQuotaExplain', 'about {count} AI explanations', {
              count: countLabel(estimate.explain),
            })
          }}
        </li>
        <li data-id="user-center-plans-token-quota-lookup">
          {{
            t('userCenter.plansTokenQuotaLookup', 'or about {count} AI word lookups', {
              count: countLabel(estimate.lookup),
            })
          }}
        </li>
        <li data-id="user-center-plans-token-quota-selection">
          {{
            t('userCenter.plansTokenQuotaSelection', 'or about {count} AI selection translations', {
              count: countLabel(estimate.selection),
            })
          }}
        </li>
        <li data-id="user-center-plans-token-quota-qa">
          {{
            t('userCenter.plansTokenQuotaQa', 'or about {count} AI questions', {
              count: countLabel(estimate.qa),
            })
          }}
        </li>
        <li data-id="user-center-plans-token-quota-translate">
          {{
            t(
              'userCenter.plansTokenQuotaTranslate',
              'or about {chars} characters of full-text translation',
              { chars: countLabel(estimate.characters) },
            )
          }}
        </li>
      </ul>
      <p
        v-if="tokens > 0"
        class="mt-3"
        data-id="user-center-plans-token-quota-foot"
      >
        {{
          t(
            'userCenter.plansTokenQuotaFoot',
            'Each line is a separate estimate. They do not add together. Actual use varies with the length of the text.',
          )
        }}
      </p>
    </div>
  </AppModal>
</template>
