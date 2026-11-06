<template>
  <div
    class="reader-compact-rail pointer-events-auto flex w-[var(--chrome-rail-float)] flex-col items-center gap-1 rounded-full border bg-background px-1 py-3 shadow-md"
    data-id="reader-compact-rail"
  >
    <slot />
  </div>
</template>

<style scoped>
.reader-compact-rail :deep([data-slot='button']) {
  border-radius: 9999px;
}
</style>
