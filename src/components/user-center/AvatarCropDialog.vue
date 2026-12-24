<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { LoaderCircle, X } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { AppModal } from '@/components/ui/overlay'
import { useLocale } from '@/i18n'
import {
  AVATAR_CROP_MAX_ZOOM,
  applyAvatarCropScale,
  clampAvatarCropOffset,
  computeAvatarCropRect,
  computeCoverScale,
  createCoverTransform,
  cropAvatarImage,
} from '@/user-center/cropAvatarImage'

const props = defineProps<{
  open: boolean
  file: File | null
}>()

const emit = defineEmits<{
  close: []
  confirm: [blob: Blob]
}>()

const { t } = useLocale()
const viewportRef = ref<HTMLElement>()
const imageRef = ref<HTMLImageElement>()
const objectUrl = ref('')
const imageWidth = ref(0)
const imageHeight = ref(0)
const boxSize = ref(280)
const offsetX = ref(0)
const offsetY = ref(0)
const scale = ref(1)
const isCropping = ref(false)

const minScale = computed(() =>
  computeCoverScale(imageWidth.value, imageHeight.value, boxSize.value),
)
const maxScale = computed(() => minScale.value * AVATAR_CROP_MAX_ZOOM)
const zoomRatio = computed({
  get: () => {
    const span = maxScale.value - minScale.value
    if (span <= 0) {
      return 0
    }
    return (scale.value - minScale.value) / span
  },
  set: (ratio: number) => {
    setScale(minScale.value + Math.min(1, Math.max(0, ratio)) * (maxScale.value - minScale.value))
  },
})

const pointers = new Map<number, { x: number; y: number }>()
let lastPinchDistance = 0
let dragStart = { x: 0, y: 0, offsetX: 0, offsetY: 0 }

const revokeObjectUrl = () => {
  if (objectUrl.value) {
    URL.revokeObjectURL(objectUrl.value)
    objectUrl.value = ''
  }
}

const applyTransform = (next: { offsetX: number; offsetY: number; scale: number }) => {
  offsetX.value = next.offsetX
  offsetY.value = next.offsetY
  scale.value = next.scale
}

const setScale = (nextScale: number) => {
  applyTransform(
    applyAvatarCropScale(
      { offsetX: offsetX.value, offsetY: offsetY.value, scale: scale.value },
      nextScale,
      imageWidth.value,
      imageHeight.value,
      boxSize.value,
    ),
  )
}

const resetTransform = () => {
  const next = createCoverTransform(imageWidth.value, imageHeight.value, boxSize.value)
  applyTransform(next)
}

const measureBox = () => {
  const size = viewportRef.value?.clientWidth
  if (size && size > 0) {
    boxSize.value = size
  }
}

const onImageLoad = async () => {
  const image = imageRef.value
  if (!image) {
    return
  }
  imageWidth.value = image.naturalWidth
  imageHeight.value = image.naturalHeight
  await nextTick()
  measureBox()
  resetTransform()
}

const close = () => {
  if (isCropping.value) {
    return
  }
  emit('close')
}

const onConfirm = async () => {
  const image = imageRef.value
  if (!image || isCropping.value || imageWidth.value <= 0) {
    return
  }
  isCropping.value = true
  try {
    const rect = computeAvatarCropRect(
      imageWidth.value,
      imageHeight.value,
      { offsetX: offsetX.value, offsetY: offsetY.value, scale: scale.value },
      boxSize.value,
    )
    emit('confirm', await cropAvatarImage(image, rect))
  } finally {
    isCropping.value = false
  }
}

const pointerCount = () => pointers.size

const onPointerDown = (event: PointerEvent) => {
  if (isCropping.value) {
    return
  }
  viewportRef.value?.setPointerCapture(event.pointerId)
  pointers.set(event.pointerId, { x: event.clientX, y: event.clientY })
  if (pointers.size === 1) {
    dragStart = {
      x: event.clientX,
      y: event.clientY,
      offsetX: offsetX.value,
      offsetY: offsetY.value,
    }
    lastPinchDistance = 0
    return
  }
  if (pointers.size === 2) {
    const [first, second] = [...pointers.values()]
    if (first && second) {
      lastPinchDistance = Math.hypot(first.x - second.x, first.y - second.y)
    }
  }
}

const onPointerMove = (event: PointerEvent) => {
  if (!pointers.has(event.pointerId)) {
    return
  }
  pointers.set(event.pointerId, { x: event.clientX, y: event.clientY })
  if (pointerCount() >= 2) {
    const [first, second] = [...pointers.values()]
    if (!first || !second) {
      return
    }
    const distance = Math.hypot(first.x - second.x, first.y - second.y)
    if (lastPinchDistance > 0 && distance > 0) {
      setScale(scale.value * (distance / lastPinchDistance))
    }
    lastPinchDistance = distance
    return
  }
  applyTransform({
    scale: scale.value,
    ...clampAvatarCropOffset(
      dragStart.offsetX + event.clientX - dragStart.x,
      dragStart.offsetY + event.clientY - dragStart.y,
      imageWidth.value,
      imageHeight.value,
      scale.value,
      boxSize.value,
    ),
  })
}

const onWheel = (event: WheelEvent) => {
  if (isCropping.value || imageWidth.value <= 0) {
    return
  }
  const direction = event.deltaY > 0 ? -1 : 1
  setScale(scale.value * (1 + direction * 0.08))
}

const onPointerUp = (event: PointerEvent) => {
  pointers.delete(event.pointerId)
  if (viewportRef.value?.hasPointerCapture(event.pointerId)) {
    viewportRef.value.releasePointerCapture(event.pointerId)
  }
  const remaining = [...pointers.values()][0]
  if (remaining) {
    dragStart = {
      x: remaining.x,
      y: remaining.y,
      offsetX: offsetX.value,
      offsetY: offsetY.value,
    }
  }
  lastPinchDistance = 0
}

watch(
  () => [props.open, props.file] as const,
  ([open, file]) => {
    revokeObjectUrl()
    pointers.clear()
    lastPinchDistance = 0
    imageWidth.value = 0
    imageHeight.value = 0
    if (!open || !file) {
      return
    }
    objectUrl.value = URL.createObjectURL(file)
  },
  { immediate: true },
)

onBeforeUnmount(revokeObjectUrl)
</script>

<template>
  <AppModal
    :open="open"
    overlay-id="avatar-crop-dialog"
    panel-class="w-[min(400px,100%)]"
    @close="close"
  >
    <Button
      type="button"
      size="icon-sm"
      variant="ghost"
      class="absolute end-2 top-2"
      :title="t('reader.close', 'Close')"
      :disabled="isCropping"
      data-id="avatar-crop-close"
      @click="close"
    >
      <X class="size-4" />
    </Button>
    <h2 class="mb-3 pe-8 text-sm font-medium">
      {{ t('userCenter.cropAvatar', 'Crop avatar') }}
    </h2>
    <div
      ref="viewportRef"
      class="relative mx-auto aspect-square w-full max-w-[280px] touch-none overflow-hidden rounded-lg bg-black"
      data-id="avatar-crop-viewport"
      @pointerdown.prevent="onPointerDown"
      @pointermove.prevent="onPointerMove"
      @pointerup="onPointerUp"
      @pointercancel="onPointerUp"
      @wheel.prevent="onWheel"
    >
      <img
        v-if="objectUrl"
        ref="imageRef"
        class="absolute left-0 top-0 max-w-none select-none"
        :src="objectUrl"
        alt=""
        draggable="false"
        :style="{
          width: `${imageWidth * scale}px`,
          height: `${imageHeight * scale}px`,
          transform: `translate(${offsetX}px, ${offsetY}px)`,
        }"
        data-id="avatar-crop-image"
        @load="onImageLoad"
      >
      <div class="pointer-events-none absolute inset-0 rounded-full shadow-[0_0_0_999px_rgba(0,0,0,0.4)]" />
      <div class="pointer-events-none absolute inset-0 rounded-lg ring-1 ring-inset ring-white/50" />
    </div>
    <p class="mt-2 text-center text-xs text-muted-foreground">
      {{ t('userCenter.cropAvatarHint', 'Drag or zoom to adjust') }}
    </p>
    <input
      class="mt-3 w-full accent-primary"
      type="range"
      min="0"
      max="1"
      step="0.01"
      :value="zoomRatio"
      :disabled="isCropping || imageWidth <= 0"
      data-id="avatar-crop-zoom"
      @input="zoomRatio = Number(($event.target as HTMLInputElement).value)"
    >
    <div class="mt-5 flex justify-end gap-2">
      <Button
        type="button"
        size="sm"
        variant="ghost"
        :disabled="isCropping"
        data-id="avatar-crop-cancel"
        @click="close"
      >
        {{ t('bookshelf.cancel', 'Cancel') }}
      </Button>
      <Button
        type="button"
        size="sm"
        :disabled="isCropping || imageWidth <= 0"
        data-id="avatar-crop-confirm"
        @click="onConfirm"
      >
        <LoaderCircle
          v-if="isCropping"
          class="size-4 animate-spin"
        />
        {{ t('userCenter.cropAvatarConfirm', 'Done') }}
      </Button>
    </div>
  </AppModal>
</template>
