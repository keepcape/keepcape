<script setup lang="ts">
defineProps<{
  title?: string
  dividerClass?: string
}>()
</script>

<template>
  <section class="flex flex-col gap-1.5">
    <div
      v-if="title"
      class="px-3 text-xs text-muted-foreground"
    >
      {{ title }}
    </div>
    <div
      class="divide-y overflow-hidden rounded-md bg-card"
      :class="dividerClass ?? 'divide-border/60 shadow-[0_0_2px_rgb(0_0_0_/_0.08)]'"
    >
      <slot />
    </div>
  </section>
</template>
