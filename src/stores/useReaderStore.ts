import type { Reader } from '@foxycape/core/kernal'
import { defineStore } from 'pinia'
import { ref, shallowRef } from 'vue'

export const useReaderStore = defineStore('reader', () => {
  const reader = shallowRef<Reader | null>(null)
  const isReady = ref(false)

  const setReader = (next: Reader | null) => {
    reader.value = next
    isReady.value = next != null
  }

  return { reader, isReady, setReader }
})
