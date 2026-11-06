import { ref } from 'vue'

export const useReaderHost = () => {
  const hostEl = ref<HTMLElement | null>(null)
  return { hostEl }
}
