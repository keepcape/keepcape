<script setup lang="ts">
import { shelfPorts } from '@/components/bookshelf/shelfPorts'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { Check, Feather, LoaderCircle, MoreHorizontal } from '@lucide/vue'
import { getExtension } from '@foxycape/core/kernal/common/path'
import { asBookSyncScope } from '@/cloud/bookSyncScope'
import { Button } from '@/components/ui/button'
import { getHostContext, hasHostContext, joinHostAssetUrl } from '@/hostContext'
import { useCurrentUser } from '@/components/user/useCurrentUser'
import { useLocale } from '@/i18n'
import { formatLocaleDate } from '@/lib/formatDisplayDate'
import { formatCatalogCover } from '@/mediaTypes/formatCatalog'
import { formatProgress } from '@/bookshelf/formatProgress'
import {
  formatResourceExtension,
  formatResourceSize,
  joinMetaParts,
  pickResourceText,
  resourceSourceLabel,
} from '@/bookshelf/resourceListMeta'
import { deriveReadStatus } from '@/bookshelf/readStatus'
import { isUnsyncedResource } from '@/bookshelf/syncStatus'
import type { BookshelfDisplayMode, BookshelfItem, ResourceItemMenuAnchor } from '@/bookshelf/types'
import { usableBookTitle } from '@/resource'
import { useBookshelfStore } from '@/stores/useBookshelfStore'
import type { SegmentSummaryGeneratorContextDeps } from '@/ai/summary/useSegmentSummaryGenerator'
import { useResumeHookStore } from '@/stores/useResumeHookStore'

const props = withDefaults(
  defineProps<{
    summaryDeps: SegmentSummaryGeneratorContextDeps
    resource: BookshelfItem
    mode?: BookshelfDisplayMode
    isEditing?: boolean
    isSelected?: boolean
    isMenuOpen?: boolean
    isHookSpotlight?: boolean
  }>(),
  {
    mode: 'grid',
    isEditing: false,
    isSelected: false,
    isMenuOpen: false,
    isHookSpotlight: false,
  },
)

const emit = defineEmits<{
  open: []
  detail: []
  hook: []
  toggle: []
  actions: [origin?: ResourceItemMenuAnchor]
}>()

const { t, language } = useLocale()
const bookshelf = useBookshelfStore()
const resumeHook = useResumeHookStore()

const isListMode = computed(() => props.mode === 'list')
const label = computed(
  () => usableBookTitle(props.resource.title) || props.resource.fileName || t('tabs.untitled', 'Untitled'),
)
const authorText = computed(() => pickResourceText(props.resource, 'author'))
const publisherText = computed(() => pickResourceText(props.resource, 'publisher'))
const issueDateText = computed(() => {
  const raw = pickResourceText(props.resource, 'issueDate')
  return raw ? formatLocaleDate(raw, language.value) : ''
})
const abstractText = computed(() => pickResourceText(props.resource, 'abstract'))
const extensionText = computed(() => formatResourceExtension(props.resource))
const sizeText = computed(() => formatResourceSize(props.resource.size))
const sourceText = computed(() => resourceSourceLabel(props.resource.from, t))
const biblioText = computed(() => joinMetaParts([publisherText.value, issueDateText.value]))
const fileMetaText = computed(() =>
  joinMetaParts([extensionText.value, sizeText.value, sourceText.value]),
)
const progressText = computed(() => formatProgress(props.resource.progress))
const progressToneClass = computed(() => {
  const progress = props.resource.progress
  if (typeof progress !== 'number' || !Number.isFinite(progress) || progress <= 0) {
    return 'text-muted-foreground'
  }
  // if (progress >= 0.99) {
  //   return 'text-brand-primary font-medium'
  // }
  // if (progress > 0.5) {
  //   return 'text-brand-primary/95'
  // }
  // if (progress > 0.3) {
  //   return 'text-brand-primary/80'
  // }
  return 'text-muted-foreground'
})
const resumeHookItem = computed(() => resumeHook.cardHookItem(props.resource))
const hookText = computed(() => resumeHookItem.value?.hook?.trim() ?? '')
const canOpenHook = computed(() => Boolean(hookText.value || resumeHookItem.value?.recap?.trim()))
const hookLineText = computed(() => hookText.value || resumeHookItem.value?.recap?.trim() || '')
const showHookIcon = computed(
  () => props.isHookSpotlight && canOpenHook.value && !props.isEditing,
)
const showCoverHook = computed(() => showHookIcon.value && !isListMode.value)
const showListHook = computed(() => showHookIcon.value && isListMode.value)
const hookIconBaseClass =
  'peer z-10 flex size-4 shrink-0 items-center justify-center'
const coverHookIconClass = `${hookIconBaseClass} text-white/70 drop-shadow-[0_1px_1px_rgba(0,0,0,0.4)]`
const listHookIconClass = `${hookIconBaseClass} text-muted-foreground/50`
const hookHintClass =
  'pointer-events-none z-10 hidden truncate text-start text-[10px] leading-4 text-white/80 [@media(hover:hover)]:peer-hover:block'
const coverSrc = computed(() => bookshelf.coverSrc(props.resource))
const isExtracting = computed(() => bookshelf.isCoverExtracting(props.resource))
const currentUser = useCurrentUser(() =>
  hasHostContext() ? getHostContext().services.userSession : undefined,
)
const bookSyncScope = computed(() => asBookSyncScope(currentUser.value?.bookSyncScope))
const isUnsynced = computed(() => isUnsyncedResource(props.resource, bookSyncScope.value))
const syncBadgeText = computed(() =>
  isUnsynced.value ? t('bookshelf.unsynced', 'Unsynced') : t('bookshelf.synced', 'Synced'),
)
const resourceIdentity = computed(
  () => props.resource.simpleId || props.resource.id || '',
)
const defaultCoverSrc = computed(() => {
  const name = props.resource.fileName || props.resource.title || ''
  const extension = (props.resource.extension || getExtension(name, true) || '').toLowerCase()
  return joinHostAssetUrl(formatCatalogCover(extension))
})

watch(
  resourceIdentity,
  () => {
    bookshelf.prepareCover(shelfPorts(), props.resource)
    if (deriveReadStatus(props.resource) === 'reading') {
      void resumeHook.ensure(props.summaryDeps, props.resource.simpleId)
    }
  },
  { immediate: true },
)

const onMoreClick = (event: MouseEvent) => {
  const target = event.currentTarget
  if (!(target instanceof HTMLElement)) {
    return
  }
  emit('actions', { type: 'more', rect: target.getBoundingClientRect() })
}

const COVER_LIFT_MS = 280
const coverFaceRef = ref<HTMLElement | null>(null)
const coverTilt = ref(0)
let coverLiftGhost: HTMLElement | null = null
let coverLiftTimer: ReturnType<typeof setTimeout> | undefined

const prefersReducedMotion = () => {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

const coverFaceStyle = computed(() =>
  coverTilt.value === 0 ? undefined : { '--cover-tilt': `${coverTilt.value}deg` },
)

const clearCoverLift = () => {
  if (coverLiftTimer) {
    clearTimeout(coverLiftTimer)
    coverLiftTimer = undefined
  }
  coverLiftGhost?.remove()
  coverLiftGhost = null
}

const playCoverLift = () => {
  if (prefersReducedMotion()) {
    return
  }
  const face = coverFaceRef.value
  if (!face || typeof document === 'undefined') {
    return
  }
  const rect = face.getBoundingClientRect()
  if (rect.width <= 0 || rect.height <= 0) {
    return
  }
  clearCoverLift()
  const ghost = face.cloneNode(true) as HTMLElement
  ghost.classList.add('bookshelf-cover-lift')
  ghost.style.left = `${rect.left}px`
  ghost.style.top = `${rect.top}px`
  ghost.style.width = `${rect.width}px`
  ghost.style.height = `${rect.height}px`
  document.body.appendChild(ghost)
  coverLiftGhost = ghost
  requestAnimationFrame(() => {
    ghost.classList.add('is-lifted')
  })
  coverLiftTimer = setTimeout(clearCoverLift, COVER_LIFT_MS + 40)
}

const onCoverPointerMove = (event: PointerEvent) => {
  if (event.pointerType !== 'mouse' || prefersReducedMotion()) {
    return
  }
  const face = coverFaceRef.value
  if (!face) {
    return
  }
  const rect = face.getBoundingClientRect()
  coverTilt.value = event.clientX < rect.left + rect.width / 2 ? -2 : 2
}

const onCoverPointerLeave = () => {
  coverTilt.value = 0
}

const onActivate = () => {
  if (props.isEditing) {
    emit('toggle')
    return
  }
  playCoverLift()
  emit('open')
}

const PRESS_VISUAL_MS = 160
const PRESS_COMMIT_MS = 450
const PRESS_MOVE_PX = 10

const isPressing = ref(false)
let pressVisualTimer: ReturnType<typeof setTimeout> | undefined
let pressCommitTimer: ReturnType<typeof setTimeout> | undefined
let pressStartX = 0
let pressStartY = 0
let pressPointerId = -1
let suppressClick = false

const clearPressTimers = () => {
  if (pressVisualTimer) {
    clearTimeout(pressVisualTimer)
    pressVisualTimer = undefined
  }
  if (pressCommitTimer) {
    clearTimeout(pressCommitTimer)
    pressCommitTimer = undefined
  }
}

const detachPressListeners = () => {
  window.removeEventListener('pointermove', onCardPointerMove)
  window.removeEventListener('pointerup', endPress)
  window.removeEventListener('pointercancel', endPress)
}

const cancelPress = () => {
  clearPressTimers()
  detachPressListeners()
  isPressing.value = false
  pressPointerId = -1
}

const commitPress = () => {
  clearPressTimers()
  detachPressListeners()
  isPressing.value = false
  pressPointerId = -1
  suppressClick = true
  bookshelf.setEditing(true)
  if (!bookshelf.isSelected(props.resource)) {
    bookshelf.toggleSelected(props.resource)
  }
  if (typeof navigator.vibrate === 'function') {
    navigator.vibrate(10)
  }
}

const onCardPointerDown = (event: PointerEvent) => {
  suppressClick = false
  if (event.pointerType !== 'touch' || props.isEditing || event.button !== 0) {
    return
  }
  cancelPress()
  pressPointerId = event.pointerId
  pressStartX = event.clientX
  pressStartY = event.clientY
  window.addEventListener('pointermove', onCardPointerMove)
  window.addEventListener('pointerup', endPress)
  window.addEventListener('pointercancel', endPress)
  pressVisualTimer = setTimeout(() => {
    isPressing.value = true
  }, PRESS_VISUAL_MS)
  pressCommitTimer = setTimeout(commitPress, PRESS_COMMIT_MS)
}

const onCardPointerMove = (event: PointerEvent) => {
  if (pressPointerId !== event.pointerId) {
    return
  }
  const dx = event.clientX - pressStartX
  const dy = event.clientY - pressStartY
  if (dx * dx + dy * dy > PRESS_MOVE_PX * PRESS_MOVE_PX) {
    cancelPress()
  }
}

const endPress = (event: PointerEvent) => {
  if (pressPointerId !== event.pointerId) {
    return
  }
  cancelPress()
}

const onCardClickCapture = (event: MouseEvent) => {
  if (!suppressClick) {
    return
  }
  suppressClick = false
  event.preventDefault()
  event.stopPropagation()
}

watch(resourceIdentity, () => {
  suppressClick = false
  cancelPress()
})

onBeforeUnmount(() => {
  cancelPress()
  clearCoverLift()
})

const onHookClick = () => {
  if (props.isEditing) {
    emit('toggle')
    return
  }
  if (canOpenHook.value) {
    emit('hook')
  }
}
</script>

<template>
  <article
    class="group relative flex min-w-0 select-none text-card-foreground/80 [-webkit-touch-callout:none]  rounded-[3px]"
    :class="[
      isListMode
        ? 'h-full flex-row items-start gap-3 rounded-lg px-1 py-0.5 hover:bg-accent/40'
        : 'h-full flex-col',
      isSelected
        ? 'shadow-[0_4px_14px_rgba(0,0,0,0.08)] dark:shadow-[0_4px_14px_rgba(0,0,0,0.28)]'
        : '',
      'cursor-pointer',
      isPressing ? 'scale-[0.96]' : '',
      'origin-center transition-transform duration-150 ease-out',
    ]"
    :data-id="`bookshelf-item-${resource.id}`"
    @contextmenu.prevent
    @dragstart.prevent
    @pointerdown="onCardPointerDown"
    @click.capture="onCardClickCapture"
    @click="onActivate"
  >
    <div
      ref="coverFaceRef"
      class="bookshelf-cover__face relative shrink-0 overflow-hidden rounded-[3px]"
      :class="isListMode ? 'h-33 w-25' : 'aspect-[3/4] w-full'"
      :style="coverFaceStyle"
      @pointermove="onCoverPointerMove"
      @pointerleave="onCoverPointerLeave"
    >
      <div class="flex h-full w-full items-center justify-center p-1">
        <div
          v-if="isExtracting"
          class="flex h-full w-full flex-col items-center justify-center gap-1.5 px-1.5 text-center"
          data-id="bookshelf-cover-extracting"
        >
          <LoaderCircle
            class="animate-spin text-muted-foreground"
            :class="isListMode ? 'size-4' : 'size-6'"
            stroke-width="1.75"
          />
          <span
            class="text-muted-foreground"
            :class="isListMode ? 'text-[9px] leading-tight' : 'text-[12px] leading-4'"
          >
            {{ t('bookshelf.extractingCover', 'Extracting cover...') }}
          </span>
        </div>
        <img
          v-else-if="coverSrc"
          :src="coverSrc"
          alt=""
          draggable="false"
          class="h-full w-full object-cover rounded-[3px] [-webkit-user-drag:none]"
        >
        <img
          v-else
          :src="defaultCoverSrc"
          alt=""
          draggable="false"
          class="h-full w-full object-cover  rounded-[3px] [-webkit-user-drag:none]"
        >
      </div>
      <button
        v-if="showCoverHook"
        type="button"
        :class="[coverHookIconClass, 'absolute bottom-1 end-1']"
        data-id="bookshelf-item-resume-hook"
        :aria-label="t('bookshelf.resumeHookNext', 'Up next')"
        @click.stop="onHookClick"
      >
        <Feather
          class="size-3.5"
          stroke-width="1.5"
        />
      </button>
      <span
        v-if="showCoverHook"
        :class="[hookHintClass, 'absolute inset-x-1 bottom-7 rounded bg-black/40 px-1.5 py-0.5']"
        data-id="bookshelf-item-resume-hook-hint"
        aria-hidden="true"
      >
        {{ hookLineText }}
      </span>
      <span
        v-if="bookshelf.showSyncBadge"
        class="absolute start-1 top-1 max-w-[calc(100%-0.5rem)] truncate rounded-[3px]  px-1 py-px text-[10px] leading-4 text-white"
        :class="isUnsynced ? 'bg-black/65' : 'bg-emerald-700/80'"
        :data-id="isUnsynced ? 'bookshelf-cover-unsynced' : 'bookshelf-cover-synced'"
      >
        {{ syncBadgeText }}
      </span>
      <span
        v-if="isEditing"
        class="absolute bottom-1 end-1 flex size-6 items-center justify-center rounded-full  shadow-sm"
        :class="isSelected ? 'bg-brand-primary text-brand-primary-foreground' : 'bg-white text-muted-foreground'"
      >
        <Check
          v-if="isSelected"
          class="size-4"
          stroke-width="2.5"
        />
        <span
          v-else
          class="size-5.5 rounded-full border border-muted-foreground/50"
        />
      </span>
    </div>
    <div
      class="min-w-0"
      :class="
        isListMode
          ? 'grid flex-1 grid-cols-[minmax(0,1fr)_auto] items-start gap-x-2 gap-y-0.5 self-start pt-0.5'
          : 'grid grid-cols-[minmax(0,1fr)_auto] px-1 pb-1 pt-1.5'
      "
    >
      <div
        class="min-w-0"
        :class="isListMode ? 'col-start-1 row-start-1 line-clamp-2 text-[14px] leading-5' : 'col-span-2 truncate text-[14px] leading-4'"
      >
        {{ label }}
      </div>
      <div
        v-if="!isListMode"
        class="col-start-1 row-start-2 min-h-8 min-w-0 pe-1 truncate text-[12px] leading-8 text-muted-foreground [@media(hover:none)]:hidden"
        data-id="bookshelf-item-author"
      >
        {{ authorText }}
      </div>
      <div
        class="relative flex min-h-8 shrink-0 items-center gap-0.5 [@media(hover:hover)]:justify-end"
        :class="
          isListMode
            ? 'col-start-2 row-start-1 justify-end self-start'
            : '[@media(hover:hover)]:col-start-2 [@media(hover:hover)]:row-start-2 [@media(hover:none)]:col-start-1 [@media(hover:none)]:row-start-2 [@media(hover:none)]:col-span-2 [@media(hover:none)]:justify-between'
        "
      >
        <button
          v-if="showListHook"
          type="button"
          :class="listHookIconClass"
          data-id="bookshelf-item-resume-hook"
          :aria-label="t('bookshelf.resumeHookNext', 'Up next')"
          @click.stop="onHookClick"
        >
          <Feather
            class="size-3.5"
            stroke-width="1.5"
          />
        </button>
        <span
          v-if="showListHook"
          :class="[hookHintClass, 'absolute end-full top-1/2 me-1 max-w-48 -translate-y-1/2 rounded bg-black/40 px-1.5 py-0.5']"
          data-id="bookshelf-item-resume-hook-hint"
          aria-hidden="true"
        >
          {{ hookLineText }}
        </span>
        <span
          class="tabular-nums text-[12px] leading-6 min-w-8 text-center"
          :class="[
            progressToneClass,
            isMenuOpen ? '[@media(hover:hover)]:invisible' : '[@media(hover:hover)]:group-hover:invisible',
            isListMode ? '[@media(hover:none)]:hidden' : '',
          ]"
        >
          {{ progressText }}
        </span>
        <Button
          v-if="!isEditing"
          size="icon-sm"
          variant="ghost"
          type="button"
          class="[@media(hover:hover)]:absolute [@media(hover:hover)]:end-0 [@media(hover:hover)]:top-1/2 [@media(hover:hover)]:-translate-y-1/2 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:pointer-events-none [@media(hover:hover)]:group-hover:pointer-events-auto [@media(hover:hover)]:group-hover:opacity-100"
          :class="isMenuOpen ? '[@media(hover:hover)]:pointer-events-auto [@media(hover:hover)]:opacity-100' : ''"
          :data-id="`resource-more-${resource.id}`"
          :title="t('bookshelf.more', 'More')"
          @click.stop="onMoreClick"
        >
          <MoreHorizontal class="size-4 text-muted-foreground/70"/>
        </Button>
      </div>
      <template v-if="isListMode">
        <div
          v-if="authorText"
          class="col-span-2 min-w-0 truncate text-[12px] leading-4 text-muted-foreground"
          data-id="bookshelf-item-author"
        >
          <span class="[@media(hover:none)]:hidden">{{ authorText }}</span>
          <span class="[@media(hover:hover)]:hidden">
            <span :class="progressToneClass">{{ progressText }}</span>
            · {{ authorText }}
          </span>
        </div>
        <div
          v-else
          class="col-span-2 min-w-0 truncate text-[12px] leading-4 [@media(hover:hover)]:hidden"
          :class="progressToneClass"
          data-id="bookshelf-item-author"
        >
          {{ progressText }}
        </div>
        <div
          v-if="biblioText"
          class="col-span-2 min-w-0 truncate text-[12px] leading-4 text-muted-foreground"
          data-id="bookshelf-item-biblio"
        >
          {{ biblioText }}
        </div>
        <div
          v-if="fileMetaText"
          class="col-span-2 min-w-0 truncate text-[12px] leading-4 text-muted-foreground/80"
          data-id="bookshelf-item-file-meta"
        >
          {{ fileMetaText }}
        </div>
        <p
          v-if="abstractText"
          class="col-span-2 line-clamp-2 text-[12px] leading-4 text-muted-foreground/70"
          data-id="bookshelf-item-abstract"
        >
          {{ abstractText }}
        </p>
      </template>
    </div>
  </article>
</template>

<style scoped>
.bookshelf-cover__face {
  transform: translateY(0) rotate(var(--cover-tilt, 0deg));
  transition: transform 180ms ease;
  will-change: transform;
}

@media (hover: hover) and (pointer: fine) {
  .group:hover .bookshelf-cover__face {
    transform: translateY(-2px) rotate(var(--cover-tilt, 2deg));
  }
}

@media (prefers-reduced-motion: reduce) {
  .bookshelf-cover__face,
  .group:hover .bookshelf-cover__face {
    transform: none;
    transition: none;
  }
}
</style>

<style>
.bookshelf-cover-lift {
  position: fixed;
  z-index: 80;
  margin: 0;
  pointer-events: none;
  transform-origin: center center;
}

.bookshelf-cover-lift.is-lifted {
  animation: bookshelf-cover-lift 280ms ease-out forwards;
}

@keyframes bookshelf-cover-lift {
  to {
    opacity: 0;
    transform: translateY(-6px);
  }
}
</style>
