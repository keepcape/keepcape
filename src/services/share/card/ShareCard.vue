<script setup lang="ts">
import { computed } from 'vue'
import type { ShareCardTheme, ShareResultKind } from './types'

const props = defineProps<{
  sourceText: string
  bookTitle?: string
  resultKind?: ShareResultKind | null
  resultText?: string
  comment?: string
  theme: ShareCardTheme
  showQr?: boolean
  qrDataUrl?: string
  fontFamily: string
}>()

const palette = computed(() => {
  if (props.theme === 'dark') {
    return {
      background: '#161311',
      ink: '#f6f1e8',
      muted: '#a8a29e',
      accent: '#5eead4',
      rule: 'rgba(246, 241, 232, 0.16)',
      resultSurface: '#221e1b',
    }
  }
  return {
    background: '#f3eee4',
    ink: '#1c1917',
    muted: '#78716c',
    accent: '#0f766e',
    rule: 'rgba(28, 25, 23, 0.12)',
    resultSurface: '#fbf8f2',
  }
})

const hasResult = computed(() => Boolean(props.resultKind && props.resultText?.trim()))

const cardStyle = computed(() => ({
  background: palette.value.background,
  color: palette.value.ink,
  fontFamily: props.fontFamily,
}))
</script>

<template>
  <article class="share-card" :style="cardStyle">
    <div class="share-card-body">
      <template v-if="hasResult">
        <section class="share-source" :style="{ borderColor: palette.rule }">
          <p class="share-source-text text-[length:calc(var(--spacing)*8.5)]">
            {{ sourceText }}
          </p>
        </section>
        <section class="share-result" :style="{ background: palette.resultSurface }">
          <p class="share-result-text text-[length:calc(var(--spacing)*13)]">
            {{ resultText }}
          </p>
        </section>
      </template>
      <section v-else class="share-quote">
        <span class="share-mark text-[length:calc(var(--spacing)*35)]" :style="{ color: palette.accent }"
          aria-hidden="true">“</span>
        <p class="share-quote-text text-[length:calc(var(--spacing)*16)]">
          {{ sourceText }}
        </p>
      </section>

      <section v-if="comment?.trim()" class="share-comment">
        <p class="share-comment-text text-[length:calc(var(--spacing)*10)]">
          {{ comment }}
        </p>
      </section>

      <p v-if="bookTitle?.trim()" class="share-book line-clamp-3 text-3xl"
        :style="{ color: palette.muted, borderColor: palette.rule }">
        {{ bookTitle }}
      </p>
    </div>

    <footer class="share-footer" :style="{ borderColor: palette.rule }">
      <div class="share-brand">
        <span class="share-brand-mark text-[length:calc(var(--spacing)*5.5)]">K</span>
        <span class="share-brand-name  text-3xl" :style="{ color: palette.muted }">Keepcape</span>
      </div>
      <div class="share-qr" :class="{ 'share-qr-hidden': !showQr }">
        <img v-if="qrDataUrl" :src="qrDataUrl" alt="">
      </div>
    </footer>
  </article>
</template>

<style scoped>
.share-card {
  box-sizing: border-box;
  display: flex;
  width: 1080px;
  min-height: 1440px;
  flex-direction: column;
  padding: 88px 80px 40px;
}

.share-card-body {
  display: flex;
  min-height: 0;
  flex: 1;
  flex-direction: column;
  gap: 48px;
}

.share-source,
.share-result,
.share-comment {
  margin: 0;
}

.share-source {
  border-inline-start: 8px solid;
  padding: 8px 0 8px 28px;
}

.share-source-text,
.share-result-text,
.share-quote-text,
.share-comment-text {
  margin: 0;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.share-source-text {
  line-height: 1.55;
  opacity: 0.72;
}

.share-result {
  border-radius: 28px;
  padding: 36px 40px 40px;
}

.share-result-text {
  font-weight: 560;
  line-height: 1.45;
}

.share-quote {
  margin: 0;
}

.share-mark {
  display: block;
  margin: 0 0 0px -5rem;
  font-weight: 650;
  line-height: 0.5;
  text-align: left;
  font-family: sans-serif !important;
}

.share-quote-text {
  font-weight: 560;
  line-height: 1.4;
}

.share-comment-text {
  font-style: italic;
  line-height: 1.45;
}

.share-book {
  margin: 0;
  margin-top: auto;
  overflow-wrap: anywhere;
  white-space: normal;
  border-top: 1px solid;
  padding-top: 28px;
  line-height: 1.4;
}

.share-footer {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 24px;
  margin-top: 28px;
  border-top: 1px solid;
  padding-top: 16px;
}

.share-brand {
  display: flex;
  min-width: 0;
  align-items: center;
  gap: 12px;
  padding-bottom: 4px;
}

.share-brand-mark {
  display: inline-flex;
  width: 40px;
  height: 40px;
  flex: none;
  align-items: center;
  justify-content: center;
  border-radius: 12px;
  background: #14ae5c;
  color: #fff;
  font-weight: 650;
  line-height: 1;
}

.share-brand-name {
  font-weight: 400;
  letter-spacing: 0.01em;
  line-height: 1;
}

.share-qr {
  display: flex;
  width: 112px;
  height: 112px;
  flex: none;
  align-items: center;
  justify-content: center;
  margin-inline-end: -28px;
  margin-bottom: -8px;
  border-radius: 12px;
  background: #f4efe6;
  padding: 6px;
}

.share-qr-hidden {
  visibility: hidden;
}

.share-qr img {
  display: block;
  width: 100%;
  height: 100%;
}
</style>
