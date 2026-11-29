<script setup lang="ts">
defineProps<{
  square?: boolean
}>()
</script>

<template>
  <div
    class="reader-compact-rail pointer-events-auto flex w-[var(--chrome-rail-float)] flex-col items-center rounded-full border bg-background"
    :class="square ? 'h-[var(--chrome-rail-float)] justify-center' : 'gap-2 px-1 py-3'"
    data-id="reader-compact-rail"
  >
    <slot />
  </div>
</template>

<style scoped>
.reader-compact-rail {
  box-shadow: 0 0 14px color-mix(in srgb, var(--foreground) 18%, transparent);
}

.reader-compact-rail :deep([data-slot='button']) {
  border-radius: 9999px;
}
</style>
