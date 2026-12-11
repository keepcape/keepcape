<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { ChevronDown, ChevronRight, LoaderCircle, X } from '@lucide/vue'
import { PopoverContent, PopoverPortal, PopoverRoot, PopoverTrigger } from 'reka-ui'
import { Button } from '@/components/ui/button'
import { AppModal } from '@/components/ui/overlay'
import { useAdaptiveChrome } from '@/composables'
import { getHostContext, hasHostContext } from '@/hostContext'
import { useLocale } from '@/i18n'
import { THIN_SCROLLBAR_CLASS } from '@/styles/thinScrollbar'
import { getCurrentNotifier } from '../../notifier/notifierActivator'
import {
  fetchCommissionBalances,
  fetchPayoutAccount,
  fetchPromotionSettlements,
  formatPromotionMoney,
  savePayoutAccount,
  type PromotionBalance,
  type PromotionPayoutAccount,
  type PromotionPayoutPlatformName,
  type PromotionSettlementRecord,
} from './promotion'

const { t } = useLocale()
const { isCoarsePointer } = useAdaptiveChrome()
const account = ref<PromotionPayoutAccount | null>(null)
const balances = ref<PromotionBalance[]>([])
const records = ref<PromotionSettlementRecord[]>([])
const isLoading = ref(false)
const hasError = ref(false)
const isEditorOpen = ref(false)
const isSaving = ref(false)
const isPlatformMenuOpen = ref(false)
const platform = ref<PromotionPayoutPlatformName>('alipay')
const accountNo = ref('')
const accountName = ref('')
const idNumber = ref('')
const creditCode = ref('')
const bankName = ref('')
const minAmount = ref('0')

const money = (amount?: number, symbol?: string) => formatPromotionMoney(amount, symbol?.trim() || '')

const platformLabel = (value?: string) => {
  if (value === 'paypal') {
    return t('userCenter.promotionPayoutPaypal', 'PayPal')
  }
  if (value === 'bank') {
    return t('userCenter.promotionPayoutBank', 'Corporate bank account')
  }
  if (value === 'alipaybiz') {
    return t('userCenter.promotionPayoutAlipayBiz', 'Business Alipay')
  }
  return t('userCenter.promotionPayoutAlipay', 'Alipay')
}

const platformOptions = computed(() => [
  {
    value: 'alipay' as const,
    label: t('userCenter.promotionPayoutAlipay', 'Alipay'),
    hint: '',
  },
  {
    value: 'alipaybiz' as const,
    label: t('userCenter.promotionPayoutAlipayBiz', 'Business Alipay'),
    hint: t('userCenter.promotionPayoutAlipayBizRegion', 'Mainland China businesses only'),
  },
  {
    value: 'bank' as const,
    label: t('userCenter.promotionPayoutBank', 'Corporate bank account'),
    hint: t('userCenter.promotionPayoutBankRegion', 'Mainland China businesses only'),
  },
  {
    value: 'paypal' as const,
    label: t('userCenter.promotionPayoutPaypal', 'PayPal'),
    hint: '',
  },
])

const selectPlatform = (value: PromotionPayoutPlatformName) => {
  platform.value = value
  isPlatformMenuOpen.value = false
}

const currencyUnit = computed(() =>
  platform.value === 'paypal'
    ? t('userCenter.promotionPayoutMinUnitUsd', 'US dollars')
    : t('userCenter.promotionPayoutMinUnitCny', 'RMB'),
)

const isResidentId = (value: string) => /^\d{17}[\dX]$/.test(value)

const isCreditCode = (value: string) => /^[0-9A-Z]{18}$/.test(value)

const isBankAccount = (value: string) => /^\d{8,32}$/.test(value)

const statusText = (status?: string) => {
  if (status === 'paid') {
    return t('userCenter.promotionPayoutPaid', 'Paid')
  }
  if (status === 'failed') {
    return t('userCenter.promotionPayoutFailed', 'Failed')
  }
  if (status === 'processing') {
    return t('userCenter.promotionPayoutProcessing', 'Processing')
  }
  return t('userCenter.promotionPayoutPending', 'Waiting to send')
}

const lineText = (record: PromotionSettlementRecord) => {
  const lines = record.lines ?? []
  return lines
    .filter((line) => line.exchangeRate != null && line.exchangeRate !== 1)
    .map((line) =>
      t('userCenter.promotionPayoutRate', '{source} × {rate}', {
        source: `\u2066${money(line.sourceAmount, line.currencySymbol)}\u2069`,
        rate: line.exchangeRate,
      }),
    )
    .join(' · ')
}

const recordTime = (record: PromotionSettlementRecord) => {
  const value = record.paidTime || record.createTime
  if (!value) {
    return ''
  }
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) {
    return String(value)
  }
  return date.toLocaleString()
}

const load = async () => {
  isLoading.value = true
  hasError.value = false
  try {
    if (!hasHostContext()) {
      account.value = null
      balances.value = []
      records.value = []
      return
    }
    const apiClient = getHostContext().apiClient
    const [nextAccount, nextBalances, nextRecords] = await Promise.all([
      fetchPayoutAccount(apiClient),
      fetchCommissionBalances(apiClient),
      fetchPromotionSettlements(apiClient),
    ])
    account.value = nextAccount
    balances.value = nextBalances
    records.value = nextRecords
  } catch {
    hasError.value = true
  } finally {
    isLoading.value = false
  }
}

const openEditor = () => {
  const current = account.value?.platform
  platform.value = current === 'paypal' || current === 'bank' || current === 'alipaybiz' ? current : 'alipay'
  accountNo.value = account.value?.account ?? ''
  accountName.value = account.value?.accountName ?? ''
  idNumber.value = account.value?.idNumber ?? ''
  creditCode.value = account.value?.creditCode ?? ''
  bankName.value = account.value?.bankName ?? ''
  minAmount.value = String(account.value?.minPayoutAmount ?? 0)
  isEditorOpen.value = true
}

const closeEditor = () => {
  isPlatformMenuOpen.value = false
  isEditorOpen.value = false
}

const onSave = async () => {
  if (isSaving.value) {
    return
  }
  const notifier = getCurrentNotifier()
  const isAlipay = platform.value === 'alipay'
  const isAlipayBiz = platform.value === 'alipaybiz'
  const isBank = platform.value === 'bank'
  const nextAccount = (isBank ? accountNo.value.replace(/\s+/g, '') : accountNo.value).trim()
  const nextName = isAlipay || isAlipayBiz || isBank ? accountName.value.trim() : ''
  const nextId = isAlipay ? idNumber.value.trim().toUpperCase() : ''
  const nextCredit = isAlipayBiz || isBank ? creditCode.value.trim().toUpperCase() : ''
  const nextBankName = isBank ? bankName.value.trim() : ''
  const minimum = Number(minAmount.value)
  const hasValidMinimum = Number.isFinite(minimum) && minimum >= 0
  const hasValidName = nextName.length > 0 && nextName.length <= 128
  const invalidAlipayBiz = t('userCenter.promotionPayoutInvalidAlipayBiz', 'Enter the Alipay account, company name, and an 18-character credit code. The minimum must be 0 or more.')
  const invalidBank = t('userCenter.promotionPayoutInvalidBank', 'Enter the company name, an 18-character credit code, the bank name, and a numeric account number. The minimum must be 0 or more.')
  const invalidAlipay = t('userCenter.promotionPayoutInvalid', 'Enter the account, name, and a valid resident ID number. The minimum must be 0 or more.')
  const invalidPaypal = t('userCenter.promotionPayoutInvalidPaypal', 'Enter an email and a minimum of 0 or more.')
  if (!hasValidMinimum) {
    notifier.info(isBank ? invalidBank : isAlipayBiz ? invalidAlipayBiz : isAlipay ? invalidAlipay : invalidPaypal)
    return
  }
  if (isAlipay && (nextAccount.length === 0 || nextAccount.length > 128 || !hasValidName || !isResidentId(nextId))) {
    notifier.info(invalidAlipay)
    return
  }
  if (isAlipayBiz && (nextAccount.length === 0 || nextAccount.length > 128 || !hasValidName || !isCreditCode(nextCredit))) {
    notifier.info(invalidAlipayBiz)
    return
  }
  if (isBank && (!hasValidName || nextBankName.length === 0 || nextBankName.length > 128 || !isCreditCode(nextCredit) || !isBankAccount(nextAccount))) {
    notifier.info(invalidBank)
    return
  }
  if (platform.value === 'paypal' && (nextAccount.length === 0 || nextAccount.length > 128 || !nextAccount.includes('@'))) {
    notifier.info(
      nextAccount.includes('@')
        ? invalidPaypal
        : t('userCenter.promotionPayoutEmail', 'PayPal needs an email address.'),
    )
    return
  }
  if (!hasHostContext()) {
    closeEditor()
    return
  }
  isSaving.value = true
  try {
    account.value = await savePayoutAccount(getHostContext().apiClient, {
      platform: platform.value,
      account: nextAccount,
      accountName: nextName,
      idNumber: nextId,
      creditCode: nextCredit,
      bankName: nextBankName,
      minPayoutAmount: minimum,
    })
    notifier.success(t('userCenter.promotionPayoutSaved', 'Payout account saved'))
    closeEditor()
  } catch {
    notifier.error(t('userCenter.promotionPayoutSaveFailed', 'Could not save the payout account'))
  } finally {
    isSaving.value = false
  }
}

onMounted(() => {
  void load()
})
</script>

<template>
  <div
    class="flex min-h-0 flex-1 flex-col overflow-y-auto px-4 py-4 mb-4"
    :class="THIN_SCROLLBAR_CLASS"
    data-id="user-center-promotion-settlement"
  >
    <div class="mx-auto flex w-full max-w-xl flex-col gap-4">
      <div
        v-if="isLoading"
        class="flex min-h-24 items-center justify-center text-sm text-muted-foreground"
      >
        <LoaderCircle class="size-4 animate-spin" />
        <span class="ms-2">{{ t('userCenter.promotionLoading', 'Loading…') }}</span>
      </div>
      <p
        v-else-if="hasError"
        class="px-1 text-sm text-muted-foreground"
      >
        {{ t('userCenter.promotionLoadFailed', 'Could not load referrals.') }}
      </p>
      <template v-else>
        <button
          type="button"
          class="flex w-full items-center gap-3 rounded-xl border px-3 py-3 text-start hover:bg-accent"
          :class="isCoarsePointer ? 'min-h-11' : ''"
          data-id="user-center-promotion-payout-card"
          @click="openEditor"
        >
          <span class="min-w-0 flex-1">
            <span class="block text-xs font-medium text-muted-foreground">
              {{ t('userCenter.promotionPayoutAccount', 'Payout account') }}
            </span>
            <template v-if="account">
              <span class="mt-1 block text-base font-semibold">
                {{ platformLabel(account.platform) }}
                <span dir="ltr">{{ account.account }}</span>
              </span>
              <span
                v-if="account.accountName"
                class="mt-1 block text-sm text-muted-foreground"
              >{{ account.accountName }}</span>
              <span
                v-if="account.platform === 'alipay' && account.idNumber"
                class="mt-1 block text-sm text-muted-foreground"
                dir="ltr"
              >{{ account.idNumber }}</span>
              <span
                v-if="account.platform === 'bank' && account.bankName"
                class="mt-1 block text-sm text-muted-foreground"
              >{{ account.bankName }}</span>
              <span
                v-if="(account.platform === 'bank' || account.platform === 'alipaybiz') && account.creditCode"
                class="mt-1 block text-sm text-muted-foreground"
                dir="ltr"
              >{{ account.creditCode }}</span>
              <span class="mt-1 block text-sm text-muted-foreground">
                {{ t('userCenter.promotionPayoutMin', 'Minimum payout') }}
                <span dir="ltr">{{ money(account.minPayoutAmount, account.settlementCurrencySymbol) }}</span>
              </span>
            </template>
            <span
              v-else
              class="mt-1 block text-base font-semibold"
            >
              {{ t('userCenter.promotionPayoutAdd', 'Add payout account') }}
            </span>
          </span>
          <ChevronRight class="size-4 shrink-0 text-muted-foreground rtl:-scale-x-100" />
        </button>

        <section data-id="user-center-promotion-balances">
          <article
            v-if="balances.length === 0"
            class="rounded-xl border px-3 py-2"
          >
            <p class="text-xs text-muted-foreground">
              {{ t('userCenter.promotionBalance', 'Available balance') }}
            </p>
            <p class="mt-1 text-lg font-semibold tabular-nums">
              <span dir="ltr">{{ money(0, account?.settlementCurrencySymbol) }}</span>
            </p>
          </article>
          <template v-else>
            <h3 class="text-sm font-medium">
              {{ t('userCenter.promotionBalance', 'Available balance') }}
            </h3>
            <div class="mt-2 flex flex-col gap-2">
              <article
                v-for="item in balances"
                :key="item.currency"
                class="rounded-md border px-3 py-3"
              >
                <p class="text-lg font-semibold tabular-nums">
                  <span dir="ltr">{{ money(item.availableAmount, item.currencySymbol) }}</span>
                </p>
              </article>
            </div>
          </template>
        </section>

        <section
          v-if="records.length > 0"
          data-id="user-center-promotion-payout-records"
        >
          <h3 class="text-sm font-medium">
            {{ t('userCenter.promotionPayoutRecords', 'Payouts') }}
          </h3>
          <div class="mt-2 flex flex-col gap-2">
            <article
              v-for="record in records"
              :key="String(record.id)"
              class="rounded-md border px-3 py-3"
            >
              <div class="flex items-start justify-between gap-3">
                <p class="text-base font-semibold tabular-nums">
                  <span dir="ltr">{{ money(record.amount, record.currencySymbol) }}</span>
                </p>
                <span class="shrink-0 rounded-md bg-muted px-1.5 py-0.5 text-xs text-muted-foreground">
                  {{ statusText(record.status) }}
                </span>
              </div>
              <p class="mt-1 text-sm text-muted-foreground">
                {{ platformLabel(record.platform) }}
                <span dir="ltr">{{ record.account }}</span>
              </p>
              <p
                v-if="lineText(record)"
                class="mt-1 text-xs text-muted-foreground"
              >
                {{ lineText(record) }}
              </p>
              <p class="mt-1 text-xs text-muted-foreground">
                {{ recordTime(record) }}
              </p>
            </article>
          </div>
        </section>
      </template>
    </div>

    <AppModal
      :open="isEditorOpen"
      overlay-id="promotion-payout-account"
      @close="closeEditor"
    >
      <Button
        type="button"
        size="icon-sm"
        variant="ghost"
        class="absolute end-2 top-2"
        :title="t('reader.close', 'Close')"
        @click="closeEditor"
      >
        <X class="size-4" />
      </Button>
      <h2 class="mb-4 pe-8 text-sm font-medium">
        {{ account ? t('userCenter.promotionPayoutEdit', 'Change payout account') : t('userCenter.promotionPayoutAdd', 'Add payout account') }}
      </h2>
      <div class="flex flex-col gap-3">
        <div class="flex flex-col gap-2 text-sm">
          <span class="text-muted-foreground">{{ t('userCenter.promotionPayoutPlatform', 'Platform') }}</span>
          <PopoverRoot v-model:open="isPlatformMenuOpen">
            <PopoverTrigger as-child>
              <button
                type="button"
                class="flex h-10 w-full items-center gap-2 rounded-md border border-input bg-background pe-3 ps-3 text-sm"
                data-id="promotion-payout-platform"
                :aria-expanded="isPlatformMenuOpen"
              >
                <span class="min-w-0 flex-1 truncate text-start">{{ platformLabel(platform) }}</span>
                <ChevronDown class="size-4 shrink-0 text-muted-foreground" />
              </button>
            </PopoverTrigger>
            <PopoverPortal>
              <PopoverContent
                align="start"
                :side-offset="4"
                class="z-[90] flex w-[var(--reka-popover-trigger-width)] flex-col gap-1 rounded-md border bg-popover p-2 text-popover-foreground shadow-md"
                @pointerdown.stop
              >
                <button
                  v-for="option in platformOptions"
                  :key="option.value"
                  type="button"
                  class="rounded px-2 py-1.5 text-start hover:bg-accent"
                  :class="platform === option.value ? 'bg-accent' : ''"
                  :aria-selected="platform === option.value"
                  @click="selectPlatform(option.value)"
                >
                  <span class="block text-sm">{{ option.label }}</span>
                  <span
                    v-if="option.hint"
                    class="mt-0.5 block text-xs text-muted-foreground"
                  >{{ option.hint }}</span>
                </button>
              </PopoverContent>
            </PopoverPortal>
          </PopoverRoot>
        </div>
        <template v-if="platform === 'alipaybiz'">
          <label class="flex flex-col gap-2 text-sm">
            <span class="text-muted-foreground">{{ t('userCenter.promotionPayoutAccountNo', 'Account') }}</span>
            <input
              v-model="accountNo"
              type="text"
              maxlength="128"
              class="h-10 rounded-md border border-input bg-background px-3 text-sm"
              data-id="promotion-payout-account"
            >
          </label>
          <label class="flex flex-col gap-2 text-sm">
            <span class="text-muted-foreground">{{ t('userCenter.promotionPayoutCompanyName', 'Company name') }}</span>
            <input
              v-model="accountName"
              type="text"
              maxlength="128"
              class="h-10 rounded-md border border-input bg-background px-3 text-sm"
              data-id="promotion-payout-company"
            >
          </label>
          <label class="flex flex-col gap-2 text-sm">
            <span class="text-muted-foreground">{{ t('userCenter.promotionPayoutCreditCode', 'Unified social credit code') }}</span>
            <input
              v-model="creditCode"
              type="text"
              maxlength="18"
              class="h-10 rounded-md border border-input bg-background px-3 text-sm"
              data-id="promotion-payout-credit-code"
            >
            <span class="text-xs text-muted-foreground">
              {{ t('userCenter.promotionPayoutAlipayBizHint', 'The company name must match the name on the Alipay account. A VAT invoice is required. The platform does not withhold individual income tax.') }}
            </span>
          </label>
        </template>
        <template v-else-if="platform === 'bank'">
          <label class="flex flex-col gap-2 text-sm">
            <span class="text-muted-foreground">{{ t('userCenter.promotionPayoutCompanyName', 'Company name') }}</span>
            <input
              v-model="accountName"
              type="text"
              maxlength="128"
              class="h-10 rounded-md border border-input bg-background px-3 text-sm"
              data-id="promotion-payout-company"
            >
          </label>
          <label class="flex flex-col gap-2 text-sm">
            <span class="text-muted-foreground">{{ t('userCenter.promotionPayoutCreditCode', 'Unified social credit code') }}</span>
            <input
              v-model="creditCode"
              type="text"
              maxlength="18"
              class="h-10 rounded-md border border-input bg-background px-3 text-sm"
              data-id="promotion-payout-credit-code"
            >
          </label>
          <label class="flex flex-col gap-2 text-sm">
            <span class="text-muted-foreground">{{ t('userCenter.promotionPayoutBankName', 'Bank name') }}</span>
            <input
              v-model="bankName"
              type="text"
              maxlength="128"
              class="h-10 rounded-md border border-input bg-background px-3 text-sm"
              data-id="promotion-payout-bank-name"
            >
          </label>
          <label class="flex flex-col gap-2 text-sm">
            <span class="text-muted-foreground">{{ t('userCenter.promotionPayoutBankAccount', 'Bank account number') }}</span>
            <input
              v-model="accountNo"
              type="text"
              maxlength="32"
              inputmode="numeric"
              class="h-10 rounded-md border border-input bg-background px-3 text-sm"
              data-id="promotion-payout-account"
            >
            <span class="text-xs text-muted-foreground">
              {{ t('userCenter.promotionPayoutBankHint', 'A VAT invoice is also required. The platform pays by bank transfer and does not send this automatically.') }}
            </span>
          </label>
        </template>
        <template v-else>
          <label class="flex flex-col gap-2 text-sm">
            <span class="text-muted-foreground">{{ t('userCenter.promotionPayoutAccountNo', 'Account') }}</span>
            <input
              v-model="accountNo"
              type="text"
              maxlength="128"
              class="h-10 rounded-md border border-input bg-background px-3 text-sm"
              data-id="promotion-payout-account"
            >
          </label>
          <label
            v-if="platform === 'alipay'"
            class="flex flex-col gap-2 text-sm"
          >
            <span class="text-muted-foreground">{{ t('userCenter.promotionPayoutName', 'Account name') }}</span>
            <input
              v-model="accountName"
              type="text"
              maxlength="128"
              class="h-10 rounded-md border border-input bg-background px-3 text-sm"
              data-id="promotion-payout-name"
            >
          </label>
          <label
            v-if="platform === 'alipay'"
            class="flex flex-col gap-2 text-sm"
          >
            <span class="text-muted-foreground">{{ t('userCenter.promotionPayoutIdNumber', 'Resident ID number') }}</span>
            <input
              v-model="idNumber"
              type="text"
              maxlength="18"
              class="h-10 rounded-md border border-input bg-background px-3 text-sm"
              data-id="promotion-payout-id-number"
            >
            <span class="text-xs text-muted-foreground">
              {{ t('userCenter.promotionPayoutIdHint', 'Must match the Alipay account name. Used for tax filing.') }}
            </span>
          </label>
        </template>
        <label class="flex flex-col gap-2 text-sm">
          <span class="text-muted-foreground">{{ t('userCenter.promotionPayoutMin', 'Minimum payout') }}</span>
          <input
            v-model="minAmount"
            type="number"
            min="0"
            step="0.01"
            class="h-10 rounded-md border border-input bg-background px-3 text-sm"
            data-id="promotion-payout-minimum"
          >
          <span class="text-xs text-muted-foreground">
            {{ t('userCenter.promotionPayoutMinHint', 'Paid in {currency} when the converted balance is above this amount. Use 0 to pay any amount above 0.', { currency: currencyUnit }) }}
          </span>
        </label>
      </div>
      <div class="mt-5 flex justify-end gap-2">
        <Button
          type="button"
          size="sm"
          variant="ghost"
          @click="closeEditor"
        >
          {{ t('bookshelf.cancel', 'Cancel') }}
        </Button>
        <Button
          type="button"
          size="sm"
          :disabled="isSaving"
          data-id="promotion-payout-save"
          @click="onSave"
        >
          <LoaderCircle
            v-if="isSaving"
            class="size-4 animate-spin"
          />
          {{ t('userCenter.save', 'Save') }}
        </Button>
      </div>
    </AppModal>
  </div>
</template>
