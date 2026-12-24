<script setup lang="ts">
import { computed } from 'vue'
import { useWorkspaceStore } from '@/stores'
import { getTabComponent } from '@/components/workspace/tab-registry'
import type { TabContent, TabCover } from '@/tabs'
import TabStrip from './TabStrip.vue'

const props = defineProps<{
  columnId: string
  isNarrow?: boolean
}>()

const workspace = useWorkspaceStore()

const column = computed(() => workspace.getColumn(props.columnId))
const columnTabs = computed(() => workspace.getColumnTabs(props.columnId))
const isActive = computed(() => workspace.activeColumnId === props.columnId)

const onOpened = (
  tab: TabContent,
  payload: { source: unknown; title: string; cover?: TabCover },
) => {
  workspace.updateTab(tab.id, {
    url: payload.source,
    title: payload.title,
    ...(payload.cover != null ? { cover: payload.cover } : {}),
  })
}

const onActivate = () => {
  workspace.setActiveColumn(props.columnId)
}
</script>

<template>
  <section
    v-if="column"
    class="relative flex h-full min-h-0 min-w-0 flex-1 flex-row overflow-hidden bg-background"
    :class="isActive ? 'z-[1]' : ''"
    data-id="workspace-column"
    :data-column-id="columnId"
    @click="onActivate"
  >
    <TabStrip
      :column="column"
      :tabs="columnTabs"
      :is-narrow="isNarrow"
    />
    <div class="relative h-full min-w-0 flex-1 overflow-hidden">
      <div
        v-for="tab in columnTabs"
        :key="tab.id"
        v-show="tab.id === column.activeTabId"
        class="absolute inset-0 h-full w-full overflow-hidden"
        :data-tab-id="tab.id"
      >
        <component
          :is="getTabComponent(tab.type)"
          :source="tab.url"
          :auto-open-sample="false"
          :tab="tab"
          :column-id="columnId"
          @activate="onActivate"
          @opened="onOpened(tab, $event)"
        />
      </div>
    </div>
  </section>
</template>
