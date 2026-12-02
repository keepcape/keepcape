import { common } from '@kit.AbilityKit'
import { BusinessError } from '@kit.BasicServicesKit'
import { iap } from '@kit.IAPKit'
import { util } from '@kit.ArkTS'

const CANCEL_CODE = 1001860000
const PAGE_GUARD = 20
const PRODUCT_BATCH = 200

export class HarmonyStorePrice {
  productId: string = ''
  formattedPrice: string = ''
  amount: number = 0
  currencyCode: string = ''
}

export class HarmonyPurchaseOutcome {
  cancelled: boolean = false
  purchaseOrderId: string = ''
  purchaseToken: string = ''
  jwsPurchaseOrder: string = ''
  productId: string = ''
  productType: number = 0
  developerPayload: string = ''
}

class CatalogItem {
  productId: string = ''
  buyType: string = ''
}

class PurchaseDataBody {
  jwsPurchaseOrder: string = ''
}

class PurchaseOrderFields {
  purchaseOrderId: string = ''
  purchaseToken: string = ''
  productId: string = ''
  developerPayload: string = ''
  productType: number = 0
}

const productTypeOf = (buyType: string): iap.ProductType => {
  return buyType === 'subscription' ? iap.ProductType.AUTORENEWABLE : iap.ProductType.CONSUMABLE
}

const describeError = (error: Object): Error => {
  const coded = error as BusinessError
  const code = typeof coded.code === 'number' ? coded.code : 0
  const message = error instanceof Error && error.message.length > 0 ? error.message : '华为内购失败'
  if (code === 0) {
    return error instanceof Error ? error : new Error(message)
  }
  return new Error(`${message} (${code})`)
}

const isCancel = (error: Object): boolean => {
  const coded = error as BusinessError
  return coded.code === CANCEL_CODE
}

const decodeJwsPayload = (jws: string): string => {
  const parts = jws.split('.')
  if (parts.length < 2 || parts[1].length === 0) {
    throw new Error('华为购买票据无效')
  }
  const helper = new util.Base64Helper()
  const bytes = helper.decodeSync(parts[1], util.Type.BASIC_URL_SAFE)
  const decoder = util.TextDecoder.create('utf-8')
  return decoder.decodeToString(bytes)
}

const readPurchaseData = (purchaseData: string): HarmonyPurchaseOutcome => {
  const body = JSON.parse(purchaseData) as PurchaseDataBody
  const jws = body.jwsPurchaseOrder ?? ''
  if (jws.length === 0) {
    throw new Error('华为购买票据无效')
  }
  const fields = JSON.parse(decodeJwsPayload(jws)) as PurchaseOrderFields
  const outcome = new HarmonyPurchaseOutcome()
  outcome.jwsPurchaseOrder = jws
  outcome.purchaseOrderId = fields.purchaseOrderId ?? ''
  outcome.purchaseToken = fields.purchaseToken ?? ''
  outcome.productId = fields.productId ?? ''
  outcome.developerPayload = fields.developerPayload ?? ''
  outcome.productType = fields.productType ?? 0
  if (outcome.purchaseOrderId.length === 0 || outcome.purchaseToken.length === 0) {
    throw new Error('华为购买票据无效')
  }
  return outcome
}

const readCatalog = (productsJson: string): CatalogItem[] => {
  if (productsJson.trim().length === 0) {
    return []
  }
  const parsed = JSON.parse(productsJson) as CatalogItem[]
  const items: CatalogItem[] = []
  for (let index = 0; index < parsed.length; index++) {
    const source = parsed[index]
    const productId = (source.productId ?? '').trim()
    if (productId.length === 0) {
      continue
    }
    const item = new CatalogItem()
    item.productId = productId
    item.buyType = source.buyType ?? ''
    items.push(item)
  }
  return items
}

const ensureReady = async (context: common.UIAbilityContext): Promise<void> => {
  await iap.queryEnvironmentStatus(context)
}

const queryTypedProducts = async (
  context: common.UIAbilityContext,
  productType: iap.ProductType,
  productIds: string[],
): Promise<HarmonyStorePrice[]> => {
  const prices: HarmonyStorePrice[] = []
  let offset = 0
  while (offset < productIds.length) {
    const batch: string[] = []
    const end = Math.min(offset + PRODUCT_BATCH, productIds.length)
    for (let index = offset; index < end; index++) {
      batch.push(productIds[index])
    }
    offset = end
    const products = await iap.queryProducts(context, { productType: productType, productIds: batch })
    for (let index = 0; index < products.length; index++) {
      const product = products[index]
      const formatted = (product.localPrice ?? '').trim()
      if (formatted.length === 0) {
        continue
      }
      const price = new HarmonyStorePrice()
      price.productId = product.id
      price.formattedPrice = formatted
      price.amount = product.microPrice / 1000000
      price.currencyCode = product.currency
      prices.push(price)
    }
  }
  return prices
}

export const queryIapProducts = async (
  context: common.UIAbilityContext,
  productsJson: string,
): Promise<HarmonyStorePrice[]> => {
  await ensureReady(context)
  const items = readCatalog(productsJson)
  const consumable: string[] = []
  const subscription: string[] = []
  for (let index = 0; index < items.length; index++) {
    if (items[index].buyType === 'subscription') {
      subscription.push(items[index].productId)
    } else {
      consumable.push(items[index].productId)
    }
  }
  const prices: HarmonyStorePrice[] = []
  const consumablePrices = await queryTypedProducts(context, iap.ProductType.CONSUMABLE, consumable)
  const subscriptionPrices = await queryTypedProducts(context, iap.ProductType.AUTORENEWABLE, subscription)
  for (let index = 0; index < consumablePrices.length; index++) {
    prices.push(consumablePrices[index])
  }
  for (let index = 0; index < subscriptionPrices.length; index++) {
    prices.push(subscriptionPrices[index])
  }
  return prices
}

export const createIapPurchase = async (
  context: common.UIAbilityContext,
  productId: string,
  buyType: string,
  developerPayload: string,
): Promise<HarmonyPurchaseOutcome> => {
  const id = productId.trim()
  if (id.length === 0) {
    throw new Error('缺少华为商品号')
  }
  await ensureReady(context)
  const productType = productTypeOf(buyType)
  const parameter: iap.PurchaseParameter = {
    productId: id,
    productType: productType,
  }
  if (developerPayload.trim().length > 0) {
    parameter.developerPayload = developerPayload.trim()
  }
  try {
    const created = await iap.createPurchase(context, parameter)
    const outcome = readPurchaseData(created.purchaseData)
    outcome.productType = productType
    return outcome
  } catch (error) {
    const caught = error as Object
    if (isCancel(caught)) {
      const cancelled = new HarmonyPurchaseOutcome()
      cancelled.cancelled = true
      cancelled.productType = productType
      return cancelled
    }
    throw describeError(caught)
  }
}

export const finishIapPurchase = async (
  context: common.UIAbilityContext,
  buyType: string,
  purchaseToken: string,
  purchaseOrderId: string,
): Promise<void> => {
  const token = purchaseToken.trim()
  const orderId = purchaseOrderId.trim()
  if (token.length === 0 || orderId.length === 0) {
    throw new Error('华为购买票据无效')
  }
  await iap.finishPurchase(context, {
    productType: productTypeOf(buyType),
    purchaseToken: token,
    purchaseOrderId: orderId,
  })
}

const collectPurchases = async (
  context: common.UIAbilityContext,
  productType: iap.ProductType,
  queryType: iap.PurchaseQueryType,
): Promise<string[]> => {
  const entries: string[] = []
  let token = ''
  for (let page = 0; page < PAGE_GUARD; page++) {
    const parameter: iap.QueryPurchasesParameter = {
      productType: productType,
      queryType: queryType,
    }
    if (token.length > 0) {
      parameter.continuationToken = token
    }
    const result = await iap.queryPurchases(context, parameter)
    const list = result.purchaseDataList ?? []
    for (let index = 0; index < list.length; index++) {
      entries.push(list[index])
    }
    token = result.continuationToken ?? ''
    if (token.length === 0) {
      break
    }
  }
  return entries
}

const hasOrder = (items: HarmonyPurchaseOutcome[], purchaseOrderId: string): boolean => {
  for (let index = 0; index < items.length; index++) {
    if (items[index].purchaseOrderId === purchaseOrderId) {
      return true
    }
  }
  return false
}

const appendPurchases = async (
  context: common.UIAbilityContext,
  productType: iap.ProductType,
  queryType: iap.PurchaseQueryType,
  purchases: HarmonyPurchaseOutcome[],
): Promise<void> => {
  const entries = await collectPurchases(context, productType, queryType)
  for (let index = 0; index < entries.length; index++) {
    try {
      const outcome = readPurchaseData(entries[index])
      if (outcome.productType === 0 && productType !== iap.ProductType.CONSUMABLE) {
        outcome.productType = productType
      }
      if (!hasOrder(purchases, outcome.purchaseOrderId)) {
        purchases.push(outcome)
      }
    } catch (_error) {
    }
  }
}

export const queryIapPurchases = async (context: common.UIAbilityContext): Promise<HarmonyPurchaseOutcome[]> => {
  await ensureReady(context)
  const purchases: HarmonyPurchaseOutcome[] = []
  await appendPurchases(context, iap.ProductType.CONSUMABLE, iap.PurchaseQueryType.UNFINISHED, purchases)
  await appendPurchases(context, iap.ProductType.AUTORENEWABLE, iap.PurchaseQueryType.UNFINISHED, purchases)
  await appendPurchases(context, iap.ProductType.AUTORENEWABLE, iap.PurchaseQueryType.CURRENT_ENTITLEMENT, purchases)
  return purchases
}
