<template>
  <div
    class="reader-compact-rail pointer-events-auto flex w-[var(--chrome-rail-float)] flex-col items-center gap-2 rounded-full bg-background px-1 py-3 border"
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
