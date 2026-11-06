<script setup lang="ts">
defineProps<{
  isExpanded: boolean
}>()
</script>

<template>
  <svg
    class="rtl:-scale-x-100"
    xmlns="http://www.w3.org/2000/svg"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="1.4"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    <rect
      width="20"
      height="20"
      x="2"
      y="2"
      rx="2.5"
    />
    <rect
      v-if="isExpanded"
      x="5.1"
      y="4.6"
      width="4.8"
      height="14.8"
      rx="0.95"
      fill="currentColor"
      stroke="none"
    />
    <rect
      v-else
      x="4.85"
      y="4.6"
      width="1.15"
      height="14.8"
      rx="0.55"
      fill="currentColor"
      stroke="none"
    />
  </svg>
</template>
