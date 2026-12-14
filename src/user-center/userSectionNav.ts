import type { UserCenterSection } from '@/app-shell/types'

export const userSectionTitles: Record<UserCenterSection, { key: string; fallback: string }> = {
  account: { key: 'userCenter.home', fallback: 'My account' },
  accountSettings: { key: 'userCenter.accountSettings', fallback: 'Account settings' },
  promotion: { key: 'userCenter.joinPromotion', fallback: 'Referrals' },
  promotionOrders: { key: 'userCenter.promotionOrders', fallback: 'Referral orders' },
  promotionRules: { key: 'userCenter.promotionRules', fallback: 'Referral rules' },
  promotionSettlement: { key: 'userCenter.promotionSettlement', fallback: 'Payout details' },
  orders: { key: 'userCenter.orders', fallback: 'Orders' },
  plans: { key: 'userCenter.plans', fallback: 'Plans' },
  checkout: { key: 'userCenter.plansCheckout', fallback: 'Checkout' },
  syncSettings: { key: 'userCenter.syncSettings', fallback: 'Sync settings' },
  aiUsage: { key: 'userCenter.aiUsage', fallback: 'AI usage' },
  feedback: { key: 'userCenter.feedback', fallback: 'Feedback' },
  legal: { key: 'userCenter.legal', fallback: 'Service agreement' },
  changelog: { key: 'userCenter.changelog', fallback: 'What’s new' },
  help: { key: 'app.help', fallback: 'Help' },
  about: { key: 'app.about', fallback: 'About' },
}

export const isAccountChildSection = (current: UserCenterSection | null) =>
  current === 'accountSettings' ||
  current === 'promotion' ||
  current === 'promotionOrders' ||
  current === 'promotionRules' ||
  current === 'promotionSettlement' ||
  current === 'orders' ||
  current === 'plans' ||
  current === 'aiUsage' ||
  current === 'checkout' ||
  current === 'syncSettings'

export const isPromotionChildSection = (current: UserCenterSection | null) =>
  current === 'promotionOrders' || current === 'promotionRules' || current === 'promotionSettlement'

export const isAccountMenuSection = (current: UserCenterSection | null) =>
  current === 'account' || isAccountChildSection(current) || isPromotionChildSection(current)

export const isNestedUserSection = (current: UserCenterSection | null) =>
  isAccountChildSection(current) || isPromotionChildSection(current)

export const isSettingsSection = (current: UserCenterSection | null) =>
  current === 'help' ||
  current === 'feedback' ||
  current === 'legal' ||
  current === 'changelog' ||
  current === 'about'

/** Narrow settings tab drills into these. Wide settings keeps About as the default detail. */
export const isSettingsDrillSection = (current: UserCenterSection | null) => isSettingsSection(current)
