<script setup lang="ts">
defineProps<{
  active?: boolean
}>()
</script>

<template>
  <span
    v-if="active"
    class="pointer-events-none absolute inset-[3px] [transform:translateZ(0)]"
    aria-hidden="true"
  >
    <span class="inline-flex size-full animate-spin">
      <svg
        class="size-full"
        viewBox="0 0 32 32"
        fill="none"
      >
        <circle
          cx="16"
          cy="16"
          r="14"
          pathLength="100"
          stroke="currentColor"
          stroke-width="1"
          stroke-linecap="round"
          stroke-dasharray="75 25"
        />
      </svg>
    </span>
  </span>
</template>
