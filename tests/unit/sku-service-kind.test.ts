import { describe, expect, it } from 'vitest'

const basic = 'basic'
const pro = 'pro'

const normalize = (value?: string) => {
  if (!value?.trim()) {
    return basic
  }
  const next = value.trim().toLowerCase()
  if (next === pro || next === 'plus') {
    return pro
  }
  return basic
}

const resolveForOrder = (
  goodsType?: number,
  orderType?: number,
  skuServiceKind?: string,
  currentUserKind?: string,
) => {
  const isTokenPack = goodsType === 4 || goodsType === 6 || orderType === 10
  const isStoragePack = goodsType === 7
  const isVipGoods = !isTokenPack && !isStoragePack && (goodsType == null || goodsType === 3)
  if (!isVipGoods) {
    return currentUserKind
  }
  return normalize(skuServiceKind)
}

describe('SkuServiceKind.ResolveForOrder', () => {
  it('writes basic from the purchased SKU even when the order includes AI tokens', () => {
    expect(resolveForOrder(3, 1, 'basic')).toBe('basic')
    expect(resolveForOrder(3, 1, 'sync')).toBe('basic')
  })

  it('writes pro from the purchased SKU even when the SKU has no AI tokens', () => {
    expect(resolveForOrder(3, 1, 'pro')).toBe('pro')
    expect(resolveForOrder(3, 1, 'PLUS')).toBe('pro')
  })

  it('does not overwrite the current membership kind for token or storage packs', () => {
    expect(resolveForOrder(6, 1, undefined, 'pro')).toBe('pro')
    expect(resolveForOrder(7, 1, undefined, 'basic')).toBe('basic')
  })
})
