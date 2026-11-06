export type ContactChannelId = 'github' | 'x' | 'qq' | 'email'

export type ContactChannel = {
  id: ContactChannelId
  href?: string
  copyValue?: string
  labelKey: string
  labelFallback: string
  detailKey: string
  detailFallback: string
  noteKey?: string
  noteFallback?: string
}

export const CONTACT_EMAIL = 'company@tiefeiying.com'
export const QQ_GROUP_NUMBER = '424202623'
export const GITHUB_ISSUES_HREF = 'https://github.com/keepcape/keepcape/issues'

const contactChannels: ContactChannel[] = [
  {
    id: 'github',
    href: GITHUB_ISSUES_HREF,
    labelKey: 'userCenter.feedbackGithub',
    labelFallback: 'GitHub Issues',
    detailKey: 'userCenter.feedbackGithubDetail',
    detailFallback: 'Bugs and feature requests',
  },
  {
    id: 'x',
    href: 'https://x.com/keepcape',
    labelKey: 'userCenter.feedbackX',
    labelFallback: 'X',
    detailKey: 'userCenter.feedbackXDetail',
    detailFallback: 'News and public discussion',
  },
  {
    id: 'qq',
    copyValue: QQ_GROUP_NUMBER,
    labelKey: 'userCenter.feedbackQq',
    labelFallback: 'QQ group',
    detailKey: 'userCenter.feedbackQqDetail',
    detailFallback: QQ_GROUP_NUMBER,
    noteKey: 'userCenter.feedbackQqNote',
    noteFallback: 'Join answer: Keepcape',
  },
  {
    id: 'email',
    href: `mailto:${CONTACT_EMAIL}`,
    copyValue: CONTACT_EMAIL,
    labelKey: 'userCenter.feedbackEmail',
    labelFallback: 'Email',
    detailKey: 'userCenter.feedbackEmailDetail',
    detailFallback: CONTACT_EMAIL,
  },
]

export const visibleContactChannels = contactChannels.filter(
  (channel) => Boolean(channel.href?.trim() || channel.copyValue?.trim()),
)
