export const TAB_SIDEBAR_WIDTH = '3rem'

export const getTabSidebarWidth = (isOpen: boolean) =>
  isOpen ? `calc(${TAB_SIDEBAR_WIDTH} + var(--safe-l))` : '0px'
