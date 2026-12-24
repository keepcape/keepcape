import { defineAsyncComponent, type Component } from 'vue'
import UnknownTabPane from '@/components/workspace/UnknownTabPane.vue'
import type { TabContentType } from '@/tabs/types'

const TAB_COMPONENTS: Record<string, Component> = {
  resource: defineAsyncComponent(() => import('@/components/reader-pane/ReaderPane.vue')),
}

export const getTabComponent = (type: TabContentType) => {
  return TAB_COMPONENTS[type] ?? UnknownTabPane
}
