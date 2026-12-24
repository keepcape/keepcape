<script setup lang="ts">
import { computed } from 'vue'
import { shareCardPalette } from '@/services/share/card/shareCardThemes'
import type { ShareCardTheme, ShareResultKind } from '@/services/share/card/types'

const props = defineProps<{
  sourceText: string
  bookTitle?: string
  resultKind?: ShareResultKind | null
  resultText?: string
  comment?: string
  imageUrl?: string
  theme: ShareCardTheme
  showQr?: boolean
  qrDataUrl?: string
  fontFamily: string
}>()

const palette = computed(() => shareCardPalette(props.theme))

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
          <p class="share-source-text">
            {{ sourceText }}
          </p>
        </section>
        <section class="share-result" :style="{ background: palette.resultSurface }">
          <p class="share-result-text">
            {{ resultText }}
          </p>
        </section>
      </template>
      <section v-else-if="sourceText.trim()" class="share-quote">
        <p class="share-quote-text">
          {{ sourceText }}
        </p>
      </section>

      <img
        v-if="imageUrl"
        class="share-image"
        :src="imageUrl"
        alt=""
      >

      <section v-if="comment?.trim()" class="share-comment">
        <span class="share-comment-mark" :style="{ background: palette.muted }" />
        <p class="share-comment-text">
          {{ comment }}
        </p>
      </section>

      <p v-if="bookTitle?.trim()" class="share-book line-clamp-3"
        :style="{ color: palette.muted, borderColor: palette.rule }">
        {{ bookTitle }}
      </p>
    </div>

    <footer class="share-footer" :style="{ borderColor: palette.rule }">
      <div class="share-brand">
        <span class="share-brand-mark">K</span>
        <span class="share-brand-name" :style="{ color: palette.muted }">Keepcape</span>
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
  width: 100%;
  min-height: calc(100cqw * 4 / 3);
  flex-direction: column;
  padding: 29px 27px 24px;
}

.share-card-body {
  display: flex;
  min-height: 0;
  flex: 1;
  flex-direction: column;
  gap: 16px;
}

.share-source,
.share-result,
.share-comment {
  margin: 0;
}

.share-source {
  border-inline-start: 3px solid;
  padding: 3px 0 3px 9px;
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
  font-size: 11px;
  line-height: 1.55;
  opacity: 0.72;
}

.share-result {
  border-radius: 9px;
  padding: 12px 13px 13px;
}

.share-result-text {
  font-size: 17px;
  font-weight: 560;
  line-height: 1.45;
}

.share-quote {
  margin: 0;
}

.share-image {
  display: block;
  width: auto;
  height: auto;
  max-width: 100%;
  max-height: 500px;
  flex: none;
  align-self: flex-start;
  min-width: 0;
  object-fit: contain;
}

.share-quote-text {
  font-size: 17px;
  font-weight: 560;
  line-height: 1.45;
}

.share-comment {
  display: flex;
  flex-direction: column;
  gap: 7px;
}

.share-comment-mark {
  display: block;
  width: 24px;
  height: 1px;
  border-radius: 1px;
}

.share-comment-text {
  font-size: 13px;
  font-style: italic;
  line-height: 1.45;
}

.share-book {
  margin: 0;
  margin-top: auto;
  overflow-wrap: anywhere;
  white-space: normal;
  border-top: 1px solid;
  padding-top: 9px;
  font-size: 10px;
  line-height: 1.4;
}

.share-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-top: 9px;
  border-top: 1px solid;
  padding-top: 5px;
}

.share-brand {
  display: flex;
  min-width: 0;
  align-items: center;
  gap: 4px;
  padding-bottom: 1px;
}

.share-brand-mark {
  display: inline-flex;
  width: 13px;
  height: 13px;
  flex: none;
  align-items: center;
  justify-content: center;
  border-radius: 4px;
  background: #14ae5c;
  color: #fff;
  font-size: 7px;
  font-weight: 650;
  line-height: 1;
}

.share-brand-name {
  font-size: 12px;
  font-weight: 400;
  letter-spacing: 0.01em;
  line-height: 1;
}

.share-qr {
  display: flex;
  width: 37px;
  height: 37px;
  flex: none;
  align-items: center;
  justify-content: center;
  margin-inline-end: -9px;
  border-radius: 4px;
  background: #f4efe6;
  padding: 2px;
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
