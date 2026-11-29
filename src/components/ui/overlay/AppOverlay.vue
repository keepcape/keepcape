<script setup lang="ts">
import { computed, type StyleValue } from 'vue'
import { resolveOverlayRoot } from '@/composables'
import { cn } from '@/lib/utils'

defineOptions({ inheritAttrs: false })

const props = withDefaults(
  defineProps<{
    open?: boolean
    inline?: boolean
    padded?: boolean
    overlayClass?: string
    backdropClass?: string
    backdropStyle?: StyleValue
    contentClass?: string
    overlayId?: string
    closeOnBackdrop?: boolean
    animated?: boolean
  }>(),
  {
    open: true,
    inline: false,
    padded: true,
    overlayClass: 'z-50',
    backdropClass: 'bg-black/40',
    closeOnBackdrop: true,
    animated: false,
  },
)

const emit = defineEmits<{
  close: []
}>()

const target = computed(() => resolveOverlayRoot())

const rootClass = computed(() =>
  cn(props.inline ? 'absolute inset-0' : 'fixed inset-0', props.overlayClass),
)
const paddedClass =
  'pt-[calc(var(--safe-gutter)+var(--safe-t))] pr-[calc(var(--safe-gutter)+var(--safe-r))] pb-[calc(var(--safe-gutter)+var(--safe-b))] pl-[calc(var(--safe-gutter)+var(--safe-l))]'

const onBackdrop = () => {
  if (!props.closeOnBackdrop) {
    return
  }
  emit('close')
}
</script>

<template>
  <Teleport
    v-if="!inline"
    :to="target"
  >
    <Transition
      :css="animated"
      name="pop-overlay"
    >
      <div
        v-if="open"
        :class="rootClass"
        :data-id="overlayId"
        v-bind="$attrs"
      >
        <div
          class="absolute inset-0"
          :class="backdropClass"
          :style="backdropStyle"
          @click="onBackdrop"
        />
        <div
          class="relative z-10 flex h-full min-h-0 min-w-full"
          :class="[padded ? paddedClass : '', contentClass]"
          @click.self="onBackdrop"
        >
          <slot />
        </div>
      </div>
    </Transition>
  </Teleport>
  <Transition
    v-else
    :css="animated"
    name="pop-overlay"
  >
    <div
      v-if="open"
      :class="rootClass"
      :data-id="overlayId"
      v-bind="$attrs"
    >
      <div
        class="absolute inset-0"
        :class="backdropClass"
        :style="backdropStyle"
        @click="onBackdrop"
      />
      <div
        class="relative z-10 flex h-full min-h-0 min-w-full"
        :class="[padded ? paddedClass : '', contentClass]"
        @click.self="onBackdrop"
      >
        <slot />
      </div>
    </div>
  </Transition>
</template>
