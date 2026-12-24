<script setup lang="ts">
defineProps<{
  title?: string
  dividerClass?: string
}>()
</script>

<template>
  <section class="flex flex-col gap-1.5 mt-[2px]">
    <div v-if="title" class="px-3 text-xs text-muted-foreground">
      {{ title }}
    </div>
    <div
      class="flex flex-col divide-y overflow-hidden rounded-xl bg-card"
      :class="dividerClass ?? 'divide-border/80 shadow-[0_0_2px_rgb(0_0_0_/_0.08)]'"
    >
      <slot />
    </div>
  </section>
</template>
