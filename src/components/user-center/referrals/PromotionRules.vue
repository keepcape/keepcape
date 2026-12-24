<script setup lang="ts">
import { useLocale } from '@/i18n'
import { THIN_SCROLLBAR_CLASS } from '@/styles/thinScrollbar'

type RuleLine = {
  key: string
  fallback: string
}

type RuleGroup = {
  id: string
  titleKey: string
  titleFallback: string
  noteKey?: string
  noteFallback?: string
  lines: RuleLine[]
}

const { t } = useLocale()

const payoutBrands = ['Alipay', 'PayPal', '支付宝']
const payoutBrandPattern = /(Alipay|PayPal|支付宝)/

const payoutParts = (text: string) => text.split(payoutBrandPattern).filter((part) => part.length > 0)

const isPayoutBrand = (part: string) => payoutBrands.includes(part)

const groups: RuleGroup[] = [
  {
    id: 'code',
    titleKey: 'userCenter.promotionRuleCode',
    titleFallback: 'Using a referral code',
    lines: [
      {
        key: 'userCenter.promotionEnterAtCheckout',
        fallback: 'Friends enter the referral code at checkout.',
      },
      {
        key: 'userCenter.promotionCodeForMembership',
        fallback: 'A referral code applies to Membership purchases.',
      },
      {
        key: 'userCenter.promotionShareWithFriends',
        fallback: 'You can share the same referral code with more than one friend.',
      },
      {
        key: 'userCenter.promotionNoSelfUse',
        fallback: 'You cannot use your own referral code.',
      },
      {
        key: 'userCenter.promotionCodeUnavailable',
        fallback: 'Friends cannot use a referral code after it is disabled or expired.',
      },
    ],
  },
  {
    id: 'commission',
    titleKey: 'userCenter.promotionRuleCommission',
    titleFallback: 'Commission',
    lines: [
      {
        key: 'userCenter.promotionCommissionOnOriginal',
        fallback: 'Earnings are calculated on the original price.',
      },
      {
        key: 'userCenter.promotionRefundCancels',
        fallback: 'A refund cancels the earnings for that order.',
      },
    ],
  },
  {
    id: 'settlement',
    titleKey: 'userCenter.promotionRuleSettlement',
    titleFallback: 'Settlement',
    lines: [
      {
        key: 'userCenter.promotionSettleDate',
        fallback: 'Earnings are settled on the 10th of the following month.',
      },
      {
        key: 'userCenter.promotionPayoutMethod',
        fallback: 'In mainland China, individuals are paid via Alipay and businesses via a business Alipay account or a corporate bank account. Other regions are paid via PayPal.',
      },
      {
        key: 'userCenter.promotionSpendEarnings',
        fallback: 'You can also use your earnings to buy Membership or token packs.',
      },
    ],
  },
  {
    id: 'tax',
    titleKey: 'userCenter.promotionRuleTax',
    titleFallback: 'Tax and invoices',
    noteKey: 'userCenter.promotionTaxMainland',
    noteFallback: 'For users in mainland China',
    lines: [
      {
        key: 'userCenter.promotionTaxWithholding',
        fallback: 'For individuals in mainland China, the platform withholds individual income tax as labor remuneration. The amount paid is after tax.',
      },
      {
        key: 'userCenter.promotionIdRequired',
        fallback: 'Individuals must enter the name on their Alipay account and a resident ID number for tax filing.',
      },
      {
        key: 'userCenter.promotionEnterpriseInvoice',
        fallback: 'Businesses must provide the company name and unified social credit code. A business Alipay account also needs the Alipay login, and a corporate bank account also needs the bank name and account number. A VAT invoice is required. The platform does not withhold individual income tax.',
      },
    ],
  },
]
</script>

<template>
  <div
    class="min-h-0 flex-1 overflow-y-auto px-4 py-4"
    :class="THIN_SCROLLBAR_CLASS"
    data-id="user-center-promotion-rules"
  >
    <div class="mx-auto flex w-full max-w-xl flex-col gap-6">
      <section
        v-for="group in groups"
        :key="group.id"
        class="flex flex-col gap-2"
        :data-id="`user-center-promotion-rules-${group.id}`"
      >
        <h3 class="text-base font-medium text-foreground">
          {{ t(group.titleKey, group.titleFallback) }}
        </h3>
        <p
          v-if="group.noteKey"
          class="text-xs leading-5 text-foreground/80"
        >
          {{ t(group.noteKey, group.noteFallback ?? '') }}
        </p>
        <p
          v-for="line in group.lines"
          :key="line.key"
          class="text-sm leading-6 text-foreground/80"
        >
          <template v-if="line.key === 'userCenter.promotionPayoutMethod'">
            <template
              v-for="(part, index) in payoutParts(t(line.key, line.fallback))"
              :key="index"
            >
              <span
                v-if="isPayoutBrand(part)"
                class="font-bold text-foreground"
              >{{ part }}</span>
              <template v-else>{{ part }}</template>
            </template>
          </template>
          <template v-else>{{ t(line.key, line.fallback) }}</template>
        </p>
      </section>
    </div>
  </div>
</template>
