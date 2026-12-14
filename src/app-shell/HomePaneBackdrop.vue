<script setup lang="ts">
import emptyBg from '@/assets/images/bookshelf-empty.jpg?url'
</script>

<template>
  <div
    class="pointer-events-none absolute inset-0 z-0 overflow-hidden"
    aria-hidden="true"
    data-id="home-pane-backdrop"
  >
    <!-- <div class="home-pane-backdrop-frame">
      <img
        class="home-pane-backdrop-photo"
        :src="emptyBg"
        alt=""
      >
    </div> -->
    <div class="home-pane-backdrop-glass absolute inset-0" />
  </div>
</template>

<style scoped>
.home-pane-backdrop-frame {
  position: absolute;
  top: 50%;
  left: 50%;
  width: 150vmax;
  height: 150vmax;
  transform: translate(-50%, -50%);
}

.home-pane-backdrop-photo {
  display: block;
  width: 100%;
  height: 100%;
  max-width: none;
  max-height: none;
  object-fit: cover;
  filter: blur(128px);
}

.home-pane-backdrop-glass {
  background: color-mix(in oklch, var(--background) 95%, transparent);
}
</style>
