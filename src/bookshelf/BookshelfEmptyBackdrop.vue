<script setup lang="ts">
import emptyBg from '@/assets/images/bookshelf-empty.jpg?url'

const props = withDefaults(
  defineProps<{
    animated?: boolean
  }>(),
  { animated: true },
)
</script>

<template>
  <div
    class="pointer-events-none absolute inset-0 z-0 overflow-hidden"
    aria-hidden="true"
    data-id="bookshelf-empty-backdrop"
  >
    <div class="bookshelf-empty-spin">
      <img
        class="bookshelf-empty-photo"
        :class="{ 'is-static': !props.animated }"
        :src="emptyBg"
        alt=""
      >
    </div>
    <div class="bookshelf-empty-glass absolute inset-0" />
  </div>
</template>

<style scoped>
.bookshelf-empty-spin {
  position: absolute;
  top: 50%;
  left: 50%;
  width: 150vmax;
  height: 150vmax;
  transform: translate(-50%, -50%);
}

.bookshelf-empty-photo {
  display: block;
  width: 100%;
  height: 100%;
  max-width: none;
  max-height: none;
  object-fit: cover;
  transform-origin: center;
  animation: bookshelf-empty-spin 90s linear infinite;
}

@keyframes bookshelf-empty-spin {
  to {
    transform: rotate(360deg);
  }
}

.bookshelf-empty-photo.is-static {
  animation: none;
}

@media (prefers-reduced-motion: reduce) {
  .bookshelf-empty-photo {
    animation: none;
  }
}

.bookshelf-empty-glass {
  background: color-mix(in oklch, var(--background) 85%, transparent);
  -webkit-backdrop-filter: blur(128px);
  backdrop-filter: blur(128px);
}
</style>
