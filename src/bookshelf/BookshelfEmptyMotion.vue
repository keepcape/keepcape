<template>
  <div
    class="pointer-events-none absolute inset-0 z-0 overflow-hidden"
    aria-hidden="true"
    data-id="bookshelf-empty-motion"
  >
    <span class="bookshelf-empty-blob bookshelf-empty-blob-a" />
    <span class="bookshelf-empty-blob bookshelf-empty-blob-b" />
  </div>
</template>

<style scoped>
.bookshelf-empty-blob {
  position: absolute;
  width: 28rem;
  height: 28rem;
  border-radius: 9999px;
  background: radial-gradient(
    circle,
    color-mix(in oklch, var(--brand-primary) 8%, transparent),
    transparent 70%
  );
  filter: blur(28px);
}

.bookshelf-empty-blob-a {
  top: 8%;
  left: -6%;
  animation: bookshelf-empty-drift-a 24s ease-in-out infinite alternate;
}

.bookshelf-empty-blob-b {
  right: -8%;
  bottom: 2%;
  animation: bookshelf-empty-drift-b 28s ease-in-out infinite alternate;
}

@keyframes bookshelf-empty-drift-a {
  from {
    transform: translate3d(0, 0, 0);
  }
  to {
    transform: translate3d(12rem, 8rem, 0);
  }
}

@keyframes bookshelf-empty-drift-b {
  from {
    transform: translate3d(0, 0, 0);
  }
  to {
    transform: translate3d(-10rem, -7rem, 0);
  }
}

@media (prefers-reduced-motion: reduce) {
  .bookshelf-empty-blob-a,
  .bookshelf-empty-blob-b {
    animation: none;
  }
}
</style>
