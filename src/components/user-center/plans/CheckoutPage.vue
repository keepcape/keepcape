<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { ArrowLeft, Check, LoaderCircle, X } from '@lucide/vue'
import QRCode from 'qrcode'
import { Button } from '@/components/ui/button'
import { getHostContext, hasHostContext } from '@/hostContext'
import { useLocale } from '@/i18n'
import { THIN_SCROLLBAR_CLASS } from '@/styles/thinScrollbar'
import { useNotifier } from '@/notifier/useNotifier'
import { formatPromotionMoney, formatPromotionPercent, resolvePromotionCode } from '@/user-center/referrals/promotion'
import { isCheckoutFailed, type CheckoutPlatform } from '@/user-center/plans/checkout'
import {
  formatSkuPrice,
  ORDER_GOODS_TYPE,
  resolveServiceKind,
  resolveSkuPeriodLabel,
  SKU_TYPE,
  type PlanSku,
} from '@/user-center/plans/planTypes'
import { loadStoreDisplayPrices, storeDisplayPrices } from './storeDisplayPrices'
import { toIapProducts } from '@/user-center/plans/toIapProducts'
import { useCheckoutStore } from '@/stores/useCheckoutStore'
import type { StoreDisplayPrice } from '@/payment/types'
import alipayLogo from '@/assets/images/alipay.svg?url'
import wechatpayLogo from '@/assets/images/wechatpay.svg?url'
import paypalLogo from '@/assets/images/paypal.svg?url'
import applePayLogo from '@/assets/images/apple-pay.svg?raw'
import googlePayLogo from '@/assets/images/google-pay.svg?url'

const platformLogos: Record<CheckoutPlatform, string> = {
  alipay: alipayLogo,
  wechatpay: wechatpayLogo,
  paypal: paypalLogo,
  applepay: '',
  googlepay: googlePayLogo,
  huaweipay: '',
}

const { t, language } = useLocale()
const checkout = useCheckoutStore()
const selectedPlatform = ref<CheckoutPlatform | null>(null)
const isPayView = ref(false)
const isPaying = ref(false)
type PayStatus = 'idle' | 'ready' | 'waiting' | 'verifying' | 'success' | 'failed'
const payStatus = ref<PayStatus>('idle')
const payError = ref('')
const isFinishedPayStatus = (status: PayStatus) => status === 'success' || status === 'failed'
const shouldPreservePayStatus = (status: PayStatus) =>
  isFinishedPayStatus(status) || status === 'verifying'
const showCheckoutProgress = computed(
  () => payStatus.value === 'verifying' || payStatus.value === 'success',
)
const VERIFY_TAU_MS = 5000
const VERIFY_TICK_MS = 200
const verifyPercent = ref(0)
let verifyTimer: ReturnType<typeof setInterval> | undefined
let verifyStartedAt = 0
const checkoutFailedText = computed(
  () => payError.value || t('userCenter.plansCheckoutFailed', 'Could not start checkout'),
)
const qrcodeUrl = ref('')
const qrCanvas = ref<HTMLCanvasElement | null>(null)
const isCodeOpen = ref(false)
const codeInput = ref('')
const appliedCode = ref('')
const appliedRate = ref<number | null>(null)
const appliedPayAmount = ref<number | null>(null)
const storeOfferPrice = ref<StoreDisplayPrice | null>(null)
const isApplyingCode = ref(false)
const codeError = ref('')
const paypalContainerId = 'user-center-paypal-button-container'

const sku = computed(() => checkout.pendingSku)
const checkoutService = () => (hasHostContext() ? getHostContext().services.checkout : undefined)
const platforms = computed(() => checkoutService()?.listCheckoutPlatforms(language.value) ?? [])
const kind = computed(() => (sku.value ? resolveServiceKind(sku.value) : 'basic'))
const isAlipay = computed(() => selectedPlatform.value === 'alipay')
const isWechat = computed(() => selectedPlatform.value === 'wechatpay')
const isPaypal = computed(() => selectedPlatform.value === 'paypal')
const isNativePay = computed(() => checkoutService()?.isNativePay() === true)
const embedsAlipayPage = () => checkoutService()?.embedsAlipayPage() === true
const showsPromotionCode = computed(() => {
  if (sku.value?.goodsType !== ORDER_GOODS_TYPE.vip) {
    return false
  }
  if (!hasHostContext()) {
    return true
  }
  return getHostContext().supportsPromotionCode?.() !== false
})
const usesNativeCheckout = async (platform: CheckoutPlatform) => {
  const service = checkoutService()
  if (!service) {
    return false
  }
  return service.canNativePay(platform)
}
const isStorePlatform = (platform: CheckoutPlatform | null) =>
  platform === 'applepay' || platform === 'googlepay' || platform === 'huaweipay'
const usesStoreCatalog = computed(() => {
  const checkout = checkoutService()
  return Boolean(checkout?.mustUseApplePay() || checkout?.mustUseGooglePay() || checkout?.mustUseHuaweiPay())
})
const storeListPrice = computed(() => {
  const planId = sku.value?.planId?.trim()
  if (!planId) {
    return undefined
  }
  return storeDisplayPrices.value[planId]
})
const isAppleIapOnly = computed(
  () =>
    platforms.value.length === 1 &&
    (platforms.value[0] === 'applepay' || platforms.value[0] === 'huaweipay'),
)
const shouldDrillIn = computed(
  () =>
    !isNativePay.value &&
    selectedPlatform.value != null &&
    selectedPlatform.value !== 'alipay' &&
    !isStorePlatform(selectedPlatform.value),
)

const title = computed(() => {
  const current = sku.value
  if (current?.title?.trim()) {
    return current.title.trim()
  }
  if (kind.value === 'pro') {
    return t('userCenter.planPro', 'Pro')
  }
  if (kind.value === 'token') {
    return t('userCenter.planTokenPack', 'Token pack')
  }
  return t('userCenter.planBasic', 'Basic')
})

const periodLabel = computed(() => {
  if (!sku.value) {
    return ''
  }
  const resolved = resolveSkuPeriodLabel(sku.value, kind.value)
  if (!resolved.key) {
    return resolved.fallback
  }
  return t(resolved.key, resolved.fallback)
})

const platformLabel = (platform: CheckoutPlatform) => {
  if (platform === 'alipay') {
    return t('userCenter.orderPayAlipay', 'Alipay')
  }
  if (platform === 'wechatpay') {
    return t('userCenter.orderPayWechat', 'WeChat Pay')
  }
  if (platform === 'applepay') {
    return t('userCenter.orderPayApple', 'Apple Pay')
  }
  if (platform === 'huaweipay') {
    return t('userCenter.orderPayHuawei', 'Huawei Pay')
  }
  if (platform === 'googlepay') {
    return t('userCenter.orderPayGoogle', 'Google Pay')
  }
  return t('userCenter.orderPayPaypal', 'PayPal')
}

const confirmLabel = computed(() => {
  if (payStatus.value === 'failed') {
    return t('userCenter.plansCheckoutRetry', 'Try again')
  }
  const platform = selectedPlatform.value
  if (platform === 'alipay') {
    return t('userCenter.plansAlipayGo', 'Pay with Alipay')
  }
  if (platform === 'wechatpay') {
    return t('userCenter.plansWechatGo', 'Pay with WeChat')
  }
  if (platform === 'applepay' || platform === 'huaweipay') {
    if (sku.value?.type === SKU_TYPE.subscription) {
      return t('userCenter.plansSubscribe', 'Subscribe')
    }
    return t('userCenter.plansBuy', 'Buy')
  }
  if (platform === 'googlepay') {
    return t('userCenter.plansGoogleGo', 'Pay with Google')
  }
  return t('userCenter.plansPaypalGo', 'Pay with PayPal')
})

const clearPaypalButtons = () => {
  const container = document.getElementById(paypalContainerId)
  if (container) {
    container.innerHTML = ''
  }
}

const clearVerifyTimer = () => {
  if (verifyTimer != null) {
    clearInterval(verifyTimer)
    verifyTimer = undefined
  }
}

const stopVerifyProgress = () => {
  clearVerifyTimer()
  verifyStartedAt = 0
  verifyPercent.value = 0
}

const startVerifyProgress = () => {
  if (verifyTimer != null) {
    return
  }
  verifyStartedAt = Date.now()
  verifyPercent.value = 0
  verifyTimer = setInterval(() => {
    const elapsed = Date.now() - verifyStartedAt
    verifyPercent.value = Math.min(99, Math.round(99 * (1 - Math.exp(-elapsed / VERIFY_TAU_MS))))
  }, VERIFY_TICK_MS)
}

const resetPaySurface = () => {
  stopVerifyProgress()
  qrcodeUrl.value = ''
  payStatus.value = 'idle'
  payError.value = ''
  isPaying.value = false
  clearPaypalButtons()
  checkoutService()?.cancel()
}

const onPaid = async () => {
  clearVerifyTimer()
  verifyPercent.value = 100
  payStatus.value = 'success'
  if (hasHostContext()) {
    await getHostContext().account.refreshUser(true).catch(() => undefined)
  }
  useNotifier().success(t('userCenter.plansCheckoutSuccess', 'Payment succeeded. Your plan is updated.'))
  checkout.completeCheckout(checkoutService())
}

const readPayError = (error: unknown) => {
  if (typeof error === 'string') {
    const text = error.trim()
    return text || undefined
  }
  if (error instanceof Error) {
    const text = error.message.trim()
    return text || undefined
  }
  if (!error || typeof error !== 'object') {
    return undefined
  }
  const record = error as { message?: unknown; description?: unknown; error?: unknown }
  for (const value of [record.message, record.description, record.error]) {
    if (typeof value === 'string' && value.trim()) {
      return value.trim()
    }
  }
  return undefined
}

const onPayFailed = (message?: string) => {
  stopVerifyProgress()
  isPaying.value = false
  payStatus.value = 'failed'
  const text = message?.trim() || ''
  payError.value = text
  useNotifier().error(checkoutFailedText.value)
}

const drawQr = async (url: string) => {
  await nextTick()
  if (!qrCanvas.value) {
    return
  }
  await QRCode.toCanvas(qrCanvas.value, url, { width: 168, margin: 1 })
}

const promotionErrorText = (message: string) => {
  if (message === 'promotion_expired') {
    return t('userCenter.checkoutCodeExpired', 'This code has expired.')
  }
  if (message === 'promotion_disabled') {
    return t('userCenter.checkoutCodeDisabled', 'This code is disabled.')
  }
  if (message === 'promotion_self') {
    return t('userCenter.checkoutCodeSelf', 'You cannot use your own referral code.')
  }
  if (message === 'promotion_goods') {
    return t('userCenter.checkoutCodeGoods', 'This code does not apply to this product.')
  }
  if (message === 'promotion_region') {
    return t('userCenter.checkoutCodeRegion', 'This code is not available for the current store and region.')
  }
  if (message === 'promotion_used') {
    return t('userCenter.checkoutCodeUsed', 'You have already used a referral discount.')
  }
  return t('userCenter.checkoutCodeInvalid', 'Invalid referral code.')
}

const applyCodeValue = async (code: string) => {
  const current = sku.value
  if (!current?.id || !current.goodsId || !code || isApplyingCode.value) {
    return
  }
  if (!hasHostContext()) {
    codeError.value = promotionErrorText('promotion_invalid')
    return
  }
  isApplyingCode.value = true
  codeError.value = ''
  try {
    const resolved = await resolvePromotionCode(
      getHostContext().apiClient,
      code,
      current.goodsId,
      current.id,
      selectedPlatform.value ?? undefined,
    )
    appliedCode.value = code
    appliedRate.value = resolved.buyerDiscountRate ?? null
    appliedPayAmount.value = resolved.payAmount ?? null
    storeOfferPrice.value = null
    if (selectedPlatform.value === 'googlepay' && current.planId) {
      const service = checkoutService()
      let offerPrice: StoreDisplayPrice | null = null
      if (service) {
        try {
          const catalog = checkout.catalogSkus.length ? checkout.catalogSkus : [current]
          offerPrice = await service.quoteStoreOfferPrice({
            platform: 'googlepay',
            goodsId: current.goodsId,
            skuId: current.id,
            promotionCode: code,
            productId: current.planId,
            products: toIapProducts(catalog),
          })
        } catch {
          offerPrice = null
        }
      }
      if (!offerPrice?.formattedPrice?.trim()) {
        appliedCode.value = ''
        appliedRate.value = null
        appliedPayAmount.value = null
        storeOfferPrice.value = null
        codeError.value = t(
          'userCenter.checkoutOfferPriceUnavailable',
          'This code’s store price is unavailable.',
        )
        return
      }
      storeOfferPrice.value = offerPrice
    }
    isCodeOpen.value = false
  } catch (error) {
    appliedCode.value = ''
    appliedRate.value = null
    appliedPayAmount.value = null
    storeOfferPrice.value = null
    const message = error instanceof Error ? error.message : ''
    codeError.value = promotionErrorText(message)
  } finally {
    isApplyingCode.value = false
  }
}

const applyCode = async () => {
  await applyCodeValue(codeInput.value.trim())
}

const closeCodeInput = () => {
  isCodeOpen.value = false
  codeInput.value = ''
  codeError.value = ''
}

const removeCode = () => {
  appliedCode.value = ''
  appliedRate.value = null
  appliedPayAmount.value = null
  storeOfferPrice.value = null
  codeInput.value = ''
  codeError.value = ''
  isCodeOpen.value = false
}

const appliedCodeText = computed(() => {
  if (appliedCode.value && isStorePlatform(selectedPlatform.value)) {
    return t('userCenter.checkoutCodeAppliedStore', 'Referral code applied')
  }
  const percent = formatPromotionPercent(appliedRate.value ?? undefined)
  const amount = formatPromotionMoney(appliedPayAmount.value ?? undefined, sku.value?.currencySymbol)
  if (!percent) {
    return ''
  }
  return t('userCenter.checkoutCodeApplied', '{percent} off, pay {amount}', {
    percent,
    amount,
  })
})

const hasAppliedDiscount = computed(
  () => Boolean(appliedCode.value) && appliedPayAmount.value != null && !isStorePlatform(selectedPlatform.value),
)

const storeOfferPriceText = computed(() => storeOfferPrice.value?.formattedPrice?.trim() ?? '')
const storeListPriceText = computed(() => storeListPrice.value?.formattedPrice?.trim() ?? '')
const hasPricedStoreCheckout = computed(() => {
  if (!isStorePlatform(selectedPlatform.value)) {
    return true
  }
  if (selectedPlatform.value === 'googlepay' && appliedCode.value) {
    return Boolean(storeOfferPriceText.value)
  }
  return Boolean(storeListPriceText.value)
})

const checkoutPriceText = computed(() => {
  const current = sku.value
  if (!current) {
    return ''
  }
  if (selectedPlatform.value === 'googlepay' && appliedCode.value) {
    return storeOfferPriceText.value
  }
  if (selectedPlatform.value === 'googlepay' && storeOfferPriceText.value) {
    return storeOfferPriceText.value
  }
  if (isStorePlatform(selectedPlatform.value)) {
    return storeListPriceText.value
  }
  if (hasAppliedDiscount.value) {
    return formatPromotionMoney(appliedPayAmount.value ?? undefined, current.currencySymbol)
  }
  return formatSkuPrice(current)
})

const checkoutOriginalPriceText = computed(() => {
  const current = sku.value
  if (!current) {
    return ''
  }
  if (selectedPlatform.value === 'googlepay') {
    const offerPrice = storeOfferPriceText.value
    const listed = storeListPriceText.value
    if (offerPrice && listed && offerPrice !== listed) {
      return listed
    }
    return ''
  }
  if (isStorePlatform(selectedPlatform.value) || !hasAppliedDiscount.value) {
    return ''
  }
  return formatSkuPrice(current)
})

const startPay = async (platform: CheckoutPlatform, current: PlanSku, nativeCheckout = false) => {
  if (!current.id || !current.goodsId || isPaying.value) {
    return
  }
  if (platform === 'googlepay' && appliedCode.value && !storeOfferPriceText.value) {
    onPayFailed(
      t('userCenter.checkoutOfferPriceUnavailable', 'This code’s store price is unavailable.'),
    )
    return
  }
  if (!hasPricedStoreCheckout.value) {
    return
  }
  stopVerifyProgress()
  isPaying.value = true
  payStatus.value = 'waiting'
  payError.value = ''
  let payWindow: Window | null = null
  if (!nativeCheckout && platform === 'alipay' && !embedsAlipayPage()) {
    payWindow = window.open('about:blank')
    if (!payWindow) {
      onPayFailed(t('userCenter.plansPayWindowBlocked', 'Please allow pop-ups to continue with Alipay.'))
      return
    }
  }
  const catalog = checkout.catalogSkus.length ? checkout.catalogSkus : [current]
  try {
    const result = await getHostContext().services.checkout.checkoutSku(platform, current.goodsId, current.id, {
      payWindow,
      paypalButtonContainer: `#${paypalContainerId}`,
      currency: current.currency,
      amount: current.currentPrice,
      displayName: current.title,
      productId: current.planId,
      promotionCode: appliedCode.value || undefined,
      buyType: current.type === SKU_TYPE.subscription ? 'subscription' : 'onetime-purchase',
      useType: 'consumable',
      products: toIapProducts(catalog),
      onChecking: () => {
        if (platform === 'paypal' || isNativePay.value) {
          payStatus.value = 'verifying'
          startVerifyProgress()
          return
        }
        payStatus.value = 'waiting'
      },
      onApprove: async () => {
        await onPaid()
      },
      onError: (error) => {
        onPayFailed(readPayError(error))
      },
      onCancel: () => {
        stopVerifyProgress()
        isPaying.value = false
        payStatus.value = 'ready'
      },
    })
    if (isCheckoutFailed(result)) {
      payWindow?.close()
      onPayFailed(readPayError(result))
      return
    }
    if (result?.from === 'native') {
      if (!shouldPreservePayStatus(payStatus.value)) {
        payStatus.value = 'waiting'
      }
      return
    }
    if (result?.type === 'qrcode' && result.qrcodeUrl) {
      if (!isPayView.value) {
        isPayView.value = true
        await nextTick()
      }
      qrcodeUrl.value = result.qrcodeUrl
      await drawQr(result.qrcodeUrl)
    }
    isPaying.value = false
    if (!shouldPreservePayStatus(payStatus.value)) {
      payStatus.value = result?.type === 'redirect' ? 'waiting' : 'ready'
    }
  } catch (error) {
    payWindow?.close()
    const message = readPayError(error)
    onPayFailed(message?.startsWith('promotion_') ? promotionErrorText(message) : message)
  }
}

const selectPlatform = (platform: CheckoutPlatform) => {
  if (isPayView.value || isPaying.value) {
    return
  }
  selectedPlatform.value = platform
}

const confirmPay = async () => {
  const current = sku.value
  const platform = selectedPlatform.value
  if (!current || !platform) {
    return
  }
  const nativeCheckout = await usesNativeCheckout(platform)
  if (shouldDrillIn.value && !nativeCheckout) {
    isPayView.value = true
    await nextTick()
  }
  await startPay(platform, current, nativeCheckout)
}

const backToPlatforms = () => {
  isPayView.value = false
  resetPaySurface()
}

watch(selectedPlatform, (next, previous) => {
  if (next === previous || !appliedCode.value) {
    return
  }
  void applyCodeValue(appliedCode.value)
})

watch(
  platforms,
  (next) => {
    if (next.length === 1 && isStorePlatform(next[0])) {
      selectedPlatform.value = next[0]
      return
    }
    if (selectedPlatform.value && !next.includes(selectedPlatform.value)) {
      selectedPlatform.value = null
      isPayView.value = false
      resetPaySurface()
    }
  },
  { immediate: true },
)

onMounted(() => {
  if (!sku.value) {
    checkout.closeCheckout(checkoutService())
    return
  }
  if (!usesStoreCatalog.value) {
    return
  }
  const catalog = checkout.catalogSkus.length ? checkout.catalogSkus : [sku.value]
  const service = checkoutService()
  if (service) {
    void loadStoreDisplayPrices(service, catalog)
  }
})

onBeforeUnmount(() => {
  stopVerifyProgress()
  checkoutService()?.cancel()
})
</script>

<template>
  <div
    class="relative min-h-0 flex-1 overflow-y-auto px-4 py-4"
    :class="THIN_SCROLLBAR_CLASS"
    data-id="user-center-checkout-page"
  >
    <div
      v-if="sku"
      class="mx-auto flex w-full max-w-xl flex-col gap-4"
    >
      <section
        class="rounded-xl border px-3 py-3"
        data-id="user-center-checkout-summary"
      >
        <p class="text-xs font-medium text-muted-foreground">
          {{ t('userCenter.plansCheckoutSummary', 'Order summary') }}
        </p>
        <div class="mt-2 flex items-start justify-between gap-3">
          <div class="min-w-0">
            <p class="text-sm font-medium">
              {{ title }}
            </p>
          </div>
          <div class="flex shrink-0 flex-col items-end">
            <p
              class="text-2xl font-semibold tracking-tight "
              dir="ltr"
              data-id="user-center-checkout-price"
            >
              {{ checkoutPriceText || t('userCenter.plansPriceUnavailable', 'Price unavailable') }}<span
                v-if="periodLabel && checkoutPriceText"
                class="text-xs font-normal text-muted-foreground"
              >/{{ periodLabel }}</span>
            </p>
            <p
              v-if="checkoutOriginalPriceText"
              class="text-sm text-muted-foreground line-through"
              dir="ltr"
              data-id="user-center-checkout-original-price"
            >
              {{ checkoutOriginalPriceText }}
            </p>
          </div>
        </div>
        <div
          v-if="showsPromotionCode && !isPayView && !showCheckoutProgress"
          class="mt-2"
          :class="isCodeOpen && !appliedCode ? '' : 'flex justify-end'"
          data-id="user-center-checkout-code"
        >
          <button
            v-if="!isCodeOpen && !appliedCode"
            type="button"
            class="inline-flex min-h-8 items-center rounded-md px-2 text-sm text-primary hover:bg-accent"
            data-id="user-center-checkout-have-code"
            @click="isCodeOpen = true"
          >
            {{ t('userCenter.checkoutHaveCode', 'I have a code') }}
          </button>
          <div
            v-else-if="appliedCode"
            class="flex items-center justify-end gap-3 text-sm"
            data-id="user-center-checkout-code-applied"
          >
            <span>{{ appliedCodeText }}</span>
            <button
              type="button"
              class="shrink-0 text-primary"
              data-id="user-center-checkout-remove-code"
              @click="removeCode"
            >
              {{ t('userCenter.checkoutRemoveCode', 'Remove') }}
            </button>
          </div>
          <div
            v-else
            class="flex flex-col gap-2"
          >
            <div class="flex items-center gap-2">
              <button
                type="button"
                class="flex size-9 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground disabled:pointer-events-none disabled:opacity-40"
                :disabled="isApplyingCode"
                :aria-label="t('reader.close', 'Close')"
                data-id="user-center-checkout-close-code"
                @click="closeCodeInput"
              >
                <X class="size-4" />
              </button>
              <input
                v-model="codeInput"
                type="text"
                maxlength="6"
                autocapitalize="characters"
                autocomplete="off"
                class="h-9 min-w-0 flex-1 rounded-md border bg-background px-3 text-sm uppercase"
                :placeholder="t('userCenter.checkoutCodePlaceholder', 'Referral code')"
                data-id="user-center-checkout-code-input"
                @keydown.enter.prevent="applyCode"
              >
              <Button
                type="button"
                size="sm"
                :disabled="isApplyingCode || !codeInput.trim()"
                data-id="user-center-checkout-apply-code"
                @click="applyCode"
              >
                <LoaderCircle
                  v-if="isApplyingCode"
                  class="size-4 animate-spin"
                />
                {{ t('userCenter.checkoutApplyCode', 'Apply') }}
              </Button>
            </div>
            <p
              v-if="codeError"
              class="text-sm text-destructive"
              data-id="user-center-checkout-code-error"
            >
              {{ codeError }}
            </p>
          </div>
        </div>
      </section>

      <section
        v-if="showCheckoutProgress"
        class="flex flex-col items-center gap-3 rounded-xl border px-3 py-10"
        data-id="user-center-checkout-verifying"
      >
        <p class="text-sm text-muted-foreground">
          {{ t('userCenter.plansCheckoutVerifying', 'Confirming your order…') }}
        </p>
        <p
          class="text-3xl font-semibold tabular-nums tracking-tight"
          dir="ltr"
        >
          {{ verifyPercent }}%
        </p>
      </section>

      <section
        v-if="!isPayView && !showCheckoutProgress"
        data-id="user-center-checkout-methods"
      >
        <h3
          v-if="!isAppleIapOnly"
          class="px-1 text-xs font-medium text-muted-foreground"
        >
          {{ t('userCenter.plansChoosePay', 'Choose a payment method') }}
        </h3>
        <div
          v-if="!isAppleIapOnly"
          class="mt-3 flex flex-col gap-2"
        >
          <button
            v-for="platform in platforms"
            :key="platform"
            type="button"
            class="flex w-full items-center gap-3 rounded-xl border px-3 py-2 text-start text-base hover:bg-accent"
            :class="selectedPlatform === platform ? 'border-primary/40 bg-primary/5' : ''"
            :disabled="isPaying"
            :data-id="`user-center-checkout-${platform}`"
            @click="selectPlatform(platform)"
          >
            <span
              class="flex size-9 shrink-0 items-center justify-center"
              aria-hidden="true"
            >
              <span
                v-if="platform === 'applepay'"
                class="size-8 text-foreground [&_svg]:size-full"
                v-html="applePayLogo"
              />
              <img
                v-else
                class="size-8 object-contain"
                :src="platformLogos[platform]"
                alt=""
              >
            </span>
            <span class="min-w-0 flex-1 font-medium">
              {{ platformLabel(platform) }}
            </span>
            <Check
              v-if="selectedPlatform === platform"
              class="size-5 shrink-0 text-primary"
              data-id="user-center-checkout-selected"
            />
          </button>
        </div>
        <Button
          v-if="selectedPlatform"
          type="button"
          :class="isAppleIapOnly ? 'w-full text-base' : 'mt-4 w-full min-h-12 text-base'"
          :disabled="isPaying || !hasPricedStoreCheckout"
          data-id="user-center-checkout-confirm"
          @click="confirmPay"
        >
          <LoaderCircle
            v-if="isPaying"
            class="size-4 animate-spin"
          />
          {{ confirmLabel }}
        </Button>
        <p
          v-if="payStatus === 'waiting'"
          class="mt-3 px-1 text-xs text-muted-foreground"
          data-id="user-center-checkout-waiting"
        >
          {{ t('userCenter.plansCheckoutWaiting', 'Waiting for payment…') }}
        </p>
        <p
          v-else-if="payStatus === 'failed'"
          class="mt-3 px-1 text-xs text-destructive"
          data-id="user-center-checkout-failed"
        >
          {{ checkoutFailedText }}
        </p>
      </section>

      <section
        v-show="isPayView && !showCheckoutProgress"
        class="overflow-hidden rounded-xl border"
        data-id="user-center-checkout-pay-view"
      >
        <button
          type="button"
          class="flex w-full items-center gap-2 border-b px-3 py-3 text-start text-sm font-medium hover:bg-accent disabled:pointer-events-none disabled:opacity-50"
          :disabled="isPaying"
          data-id="user-center-checkout-back"
          @click="backToPlatforms"
        >
          <ArrowLeft class="size-4 shrink-0 rtl:-scale-x-100" />
          <span class="min-w-0 truncate">
            {{ t('userCenter.plansCheckoutBack', 'Choose another payment method') }}
          </span>
        </button>
        <div class="flex flex-col items-center px-3 py-4">
          <p class="mb-3 text-xs text-muted-foreground">
            <template v-if="isWechat">
              {{ t('userCenter.plansWechatHint', 'Scan the QR code with WeChat to finish payment.') }}
            </template>
            <template v-else-if="isPaypal">
              {{ t('userCenter.plansPaypalHint', 'Complete payment with PayPal below.') }}
            </template>
            <template v-else>
              {{ t('userCenter.plansChoosePayHint', 'You will finish payment on the next page.') }}
            </template>
          </p>
          <canvas
            v-show="isWechat && qrcodeUrl"
            ref="qrCanvas"
            class="h-[168px] w-[168px] rounded-md bg-white"
            width="168"
            height="168"
            data-id="user-center-checkout-wechat-qr"
          />
          <div
            v-show="isPaypal"
            class="w-full"
            data-id="user-center-checkout-paypal-box"
          >
            <div :id="paypalContainerId" />
          </div>
          <LoaderCircle
            v-if="isPaying"
            class="mt-2 size-5 animate-spin text-muted-foreground"
            data-id="user-center-checkout-loading"
          />
          <p
            v-else-if="payStatus === 'waiting'"
            class="mt-2 text-xs text-muted-foreground"
            data-id="user-center-checkout-waiting"
          >
            {{ t('userCenter.plansCheckoutWaiting', 'Waiting for payment…') }}
          </p>
          <p
            v-else-if="payStatus === 'failed'"
            class="mt-2 text-xs text-destructive"
            data-id="user-center-checkout-failed"
          >
            {{ checkoutFailedText }}
          </p>
        </div>
      </section>
    </div>
  </div>
</template>
