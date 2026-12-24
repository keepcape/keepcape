<script setup lang="ts">
import { computed, defineAsyncComponent, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { storeToRefs } from 'pinia'
import { useHistoryLayer } from '@/composables/useHistoryLayer'
import { useWorkspaceStore } from '@/stores/useWorkspaceStore'
import AiSettingsOverlay from '@/components/reader-chrome/ai/AiSettingsOverlay.vue'
import { AppDrawer } from '@/components/ui/overlay'
import { COMPACT_LAYOUT_PX, EXPANDED_LAYOUT_PX } from '@/composables/adaptiveChrome'
import { AI_SHEET_SWIPE_MS, type AiSheetDrag } from '@/components/reader-chrome/ai/useAiSheetSwipe'

const AiPanel = defineAsyncComponent(() => import('@/components/reader-chrome/ai/AiPanel.vue'))
const LoginPanel = defineAsyncComponent(() => import('@/components/user/LoginPanel.vue'))
import ColumnHost from './ColumnHost.vue'
import ColumnResizer from './ColumnResizer.vue'
import { migratePrefKey } from '@/lib/prefKeys'
import { getHostContext } from '@/hostContext'
import { toChatServiceDeps } from '@/hostPorts'
import type { ChatServiceContextDeps } from '@/ai/chat/useChatService'
import { tabBookIds } from '@/ai/bookIdentity'

const MIN_RATIO = 0.12
const DEFAULT_AI_WIDTH = 360
const MIN_AI_WIDTH = 280
const MAX_AI_WIDTH_RATIO = 0.5
const AI_PANEL_WIDTH_KEY = migratePrefKey(
  'foxycape.workspace.aiPanelWidth',
  'keepcape.workspace.aiPanelWidth',
)

const readAiWidth = () => {
  try {
    const raw = localStorage.getItem(AI_PANEL_WIDTH_KEY)
    const value = raw ? Number.parseFloat(raw) : Number.NaN
    return Number.isFinite(value) && value >= MIN_AI_WIDTH ? value : DEFAULT_AI_WIDTH
  } catch {
    return DEFAULT_AI_WIDTH
  }
}

const writeAiWidth = (value: number) => {
  try {
    localStorage.setItem(AI_PANEL_WIDTH_KEY, String(Math.round(value)))
  } catch {
    /* ignore quota */
  }
}

const workspace = useWorkspaceStore()
const { columns, showAi, showLogin, aiSheetDiscardNonce } = storeToRefs(workspace)

const findOpenTabSource = (simpleId: string) => {
  for (const tab of Object.values(workspace.tabs)) {
    if (tab?.url == null) {
      continue
    }
    if (tabBookIds(tab).includes(simpleId)) {
      return { url: tab.url, payload: tab.payload }
    }
  }
  return undefined
}

const chatDeps = computed((): ChatServiceContextDeps =>
  toChatServiceDeps(getHostContext(), { findOpenTabSource }),
)
const root = ref<HTMLElement | null>(null)
const readingColumnEl = ref<HTMLElement | null>(null)
const isNarrow = ref(false)
const isAiSheet = ref(false)
const sheetAlive = ref(false)
const aiWidth = ref(readAiWidth())
const aiSheetDrag = ref<AiSheetDrag>({ offset: 0, animating: false })

const onAiSheetDrag = (payload: AiSheetDrag) => {
  aiSheetDrag.value = payload
}

const aiSheetStyle = computed(() => {
  const drag = aiSheetDrag.value
  if (drag.offset === 0 && !drag.animating) {
    return undefined
  }
  return {
    transform: `translate3d(${drag.offset}px, 0, 0)`,
    transition: drag.animating ? `transform ${AI_SHEET_SWIPE_MS}ms ease-out` : 'none',
  }
})

watch(showAi, (open) => {
  if (!open) {
    aiSheetDrag.value = { offset: 0, animating: false }
  }
})

watch(
  [showAi, isAiSheet],
  ([open, sheet]) => {
    if (open && sheet) {
      sheetAlive.value = true
    }
  },
  { immediate: true },
)

watch(aiSheetDiscardNonce, () => {
  sheetAlive.value = false
})

watch(isAiSheet, (sheet) => {
  if (sheet) {
    return
  }
  sheetAlive.value = false
  workspace.clearAiCitationReturn()
})

type ResizeSession = {
  leftId: string
  rightId: string
  startX: number
  leftRatio: number
  rightRatio: number
  totalRatio: number
  containerWidth: number
}

type AiResizeSession = {
  startX: number
  startWidth: number
  containerWidth: number
}

let session: ResizeSession | null = null
let aiSession: AiResizeSession | null = null
let resizeObserver: ResizeObserver | null = null

const measureNarrow = () => {
  const hostWidth = root.value?.clientWidth ?? 0
  const width = hostWidth > 0
    ? hostWidth
    : (typeof window !== 'undefined' ? window.innerWidth : 0)
  isNarrow.value = width > 0 && width < EXPANDED_LAYOUT_PX
  isAiSheet.value = width > 0 && width <= COMPACT_LAYOUT_PX
}

const onPointerMove = (event: PointerEvent) => {
  if (!session || session.containerWidth <= 0) {
    return
  }
  const delta = (event.clientX - session.startX) / session.containerWidth
  const min = Math.min(MIN_RATIO, session.totalRatio / 2)
  let leftRatio = session.leftRatio + delta
  let rightRatio = session.rightRatio - delta
  if (leftRatio < min) {
    leftRatio = min
    rightRatio = session.totalRatio - min
  }
  if (rightRatio < min) {
    rightRatio = min
    leftRatio = session.totalRatio - min
  }
  workspace.resizeColumns(session.leftId, session.rightId, leftRatio, rightRatio)
}

const endResize = () => {
  session = null
  window.removeEventListener('pointermove', onPointerMove)
  window.removeEventListener('pointerup', endResize)
}

const beginResize = (leftId: string, rightId: string, event: PointerEvent) => {
  event.preventDefault()
  const left = workspace.getColumn(leftId)
  const right = workspace.getColumn(rightId)
  if (!left || !right || !root.value) {
    return
  }
  session = {
    leftId,
    rightId,
    startX: event.clientX,
    leftRatio: left.widthRatio,
    rightRatio: right.widthRatio,
    totalRatio: left.widthRatio + right.widthRatio,
    containerWidth: root.value.clientWidth,
  }
  window.addEventListener('pointermove', onPointerMove)
  window.addEventListener('pointerup', endResize)
}

const clampAiWidth = (width: number, containerWidth: number) => {
  const max = Math.max(MIN_AI_WIDTH, containerWidth * MAX_AI_WIDTH_RATIO)
  return Math.min(max, Math.max(MIN_AI_WIDTH, width))
}

const lockWorkspaceScroll = () => {
  for (const node of [root.value, readingColumnEl.value]) {
    if (!node) {
      continue
    }
    if (node.scrollTop !== 0) {
      node.scrollTop = 0
    }
    if (node.scrollLeft !== 0) {
      node.scrollLeft = 0
    }
  }
}

const onAiPointerMove = (event: PointerEvent) => {
  if (!aiSession) {
    return
  }
  const next = aiSession.startWidth + (aiSession.startX - event.clientX)
  aiWidth.value = clampAiWidth(next, aiSession.containerWidth)
  lockWorkspaceScroll()
}

const endAiResize = () => {
  if (aiSession) {
    writeAiWidth(aiWidth.value)
  }
  aiSession = null
  lockWorkspaceScroll()
  window.removeEventListener('pointermove', onAiPointerMove)
  window.removeEventListener('pointerup', endAiResize)
}

const beginAiResize = (event: PointerEvent) => {
  event.preventDefault()
  aiSession = {
    startX: event.clientX,
    startWidth: aiWidth.value,
    containerWidth: root.value?.clientWidth ?? window.innerWidth,
  }
  lockWorkspaceScroll()
  window.addEventListener('pointermove', onAiPointerMove)
  window.addEventListener('pointerup', endAiResize)
}

const loginPanelRef = ref<{ tryDismiss: () => void } | null>(null)

const dismissLoginOverlay = () => {
  loginPanelRef.value?.tryDismiss()
}

useHistoryLayer(
  () => showAi.value && isNarrow.value,
  () => {
    // Widening past the overlay breakpoint ends the history layer without
    // dismissing AI. Back, backdrop, and close still run while narrow.
    if (!isNarrow.value && showAi.value) {
      return
    }
    workspace.closeAi()
  },
)
useHistoryLayer(
  () => showLogin.value,
  () => workspace.closeLogin(),
)

onMounted(() => {
  measureNarrow()
  if (typeof ResizeObserver !== 'undefined' && root.value) {
    resizeObserver = new ResizeObserver(() => measureNarrow())
    resizeObserver.observe(root.value)
  }
  window.addEventListener('resize', measureNarrow)
})

onBeforeUnmount(() => {
  endResize()
  endAiResize()
  resizeObserver?.disconnect()
  window.removeEventListener('resize', measureNarrow)
})
</script>

<template>
  <div
    ref="root"
    class="relative flex h-full w-full overflow-hidden [overflow-anchor:none]"
    data-id="workspace"
  >
    <div
      ref="readingColumnEl"
      class="flex h-full min-h-0 min-w-0 flex-1 self-stretch overflow-hidden [overflow-anchor:none]"
    >
      <template
        v-for="(column, index) in columns"
        :key="column.id"
      >
        <ColumnHost
          :column-id="column.id"
          :is-narrow="isNarrow"
          :style="{
            flexGrow: column.widthRatio,
            flexShrink: 1,
            flexBasis: 0,
          }"
        />
        <ColumnResizer
          v-if="index < columns.length - 1"
          @pointerdown="beginResize(column.id, columns[index + 1]!.id, $event)"
        />
      </template>
    </div>

    <div
      v-if="sheetAlive && isAiSheet"
      v-show="showAi"
      class="absolute inset-0 z-50 flex min-h-0 flex-col bg-card pt-safe-t pb-safe-b"
      :class="aiSheetDrag.offset !== 0 || aiSheetDrag.animating ? 'will-change-transform' : ''"
      :style="aiSheetStyle"
      data-id="workspace-ai-sheet"
    >
      <AiPanel
        class="min-h-0 flex-1"
        :chat-deps="chatDeps"
        hide-close
        show-back
        @sheet-drag="onAiSheetDrag"
      />
    </div>
    <template v-else-if="showAi">
      <div
        v-if="isNarrow"
        class="absolute inset-0 z-40 bg-black/20"
        data-id="workspace-ai-backdrop"
        @click="workspace.closeAi()"
      />
      <ColumnResizer
        class="relative z-50"
        @pointerdown="beginAiResize($event)"
      />
      <aside
        class="flex h-full min-h-0 shrink-0 flex-col overflow-hidden bg-card"
        :class="isNarrow ? 'absolute inset-y-0 end-0 z-50 shadow-xl' : ''"
        :style="{ width: `${aiWidth}px` }"
        data-id="workspace-ai-panel"
      >
        <AppDrawer side="end">
          <AiPanel :chat-deps="chatDeps" :scroll-header="isNarrow" />
        </AppDrawer>
      </aside>
    </template>

    <AiSettingsOverlay
      :open="showLogin"
      data-id="workspace-login"
      @close="dismissLoginOverlay"
    >
      <LoginPanel
        ref="loginPanelRef"
        @close="workspace.closeLogin()"
      />
    </AiSettingsOverlay>
  </div>
</template>
