import { asApiResult } from '@/account'
import { getHostContext, hasHostContext } from '@/hostContext'
import type { IApiClient, SimpleDataList } from '@/network'
import { flattenPlanSkus, ORDER_GOODS_TYPE, type PlanCatalog, type PlanGoods } from './planTypes'

const CATALOG_GOODS_TYPES = [ORDER_GOODS_TYPE.vip, ORDER_GOODS_TYPE.aiTrafficPack] as const
const PLAN_REQUEST_LANGUAGE_FALLBACK = 'en-us'

export const resolvePlanRequestLanguage = () => {
  if (!hasHostContext()) {
    return PLAN_REQUEST_LANGUAGE_FALLBACK
  }
  return getHostContext().device.getLanguage()?.trim() || PLAN_REQUEST_LANGUAGE_FALLBACK
}

const mergePlanGoods = (groups: PlanGoods[][]): PlanGoods[] => {
  const byId = new Map<string, PlanGoods>()
  for (const goods of groups.flat()) {
    const key = goods.id != null ? String(goods.id) : `${goods.goodsType ?? ''}:${goods.skus?.[0]?.id ?? ''}`
    const existing = byId.get(key)
    if (!existing) {
      byId.set(key, { ...goods, skus: [...(goods.skus ?? [])] })
      continue
    }
    const seen = new Set((existing.skus ?? []).map((sku) => sku.id ?? sku.title))
    for (const sku of goods.skus ?? []) {
      const skuKey = sku.id ?? sku.title
      if (skuKey && seen.has(skuKey)) {
        continue
      }
      existing.skus = [...(existing.skus ?? []), sku]
      if (skuKey) {
        seen.add(skuKey)
      }
    }
  }
  return [...byId.values()]
}

export const searchVipPlans = async (
  apiClient: IApiClient,
  localeLanguage: string,
): Promise<PlanCatalog> => {
  const catalogs = await Promise.all(
    CATALOG_GOODS_TYPES.map(async (goodsType) => {
      const result = asApiResult<SimpleDataList<PlanGoods>>(
        await apiClient.get(
          '/reader/vip/search',
          {
            LocaleLanguge: localeLanguage,
            localeLanguage,
            goodsType,
          },
          true,
        ),
      )
      if (!result?.success) {
        throw new Error(result?.description || result?.message || 'Could not load plans')
      }
      return result.data?.itemList ?? []
    }),
  )
  const goods = mergePlanGoods(catalogs)
  return {
    goods,
    skus: flattenPlanSkus(goods),
  }
}
