import { computed, ref, watch, type WatchSource } from 'vue'

export const useAnnotationSelection = (visibleIds: WatchSource<string[]>) => {
  const selecting = ref(false)
  const selectedIds = ref<string[]>([])
  const currentIds = ref<string[]>([])

  watch(visibleIds, (ids) => {
    currentIds.value = ids
    const visible = new Set(ids)
    selectedIds.value = selectedIds.value.filter((id) => visible.has(id))
  }, { immediate: true })

  const selectedCount = computed(() => selectedIds.value.length)

  const allSelected = computed(() =>
    currentIds.value.length > 0
    && currentIds.value.every((id) => selectedIds.value.includes(id)),
  )

  const isSelected = (id: string) => selectedIds.value.includes(id)

  const start = () => {
    selecting.value = true
  }

  const cancel = () => {
    selecting.value = false
    selectedIds.value = []
  }

  const toggle = (id: string) => {
    if (selectedIds.value.includes(id)) {
      selectedIds.value = selectedIds.value.filter((item) => item !== id)
      return
    }
    selectedIds.value = [...selectedIds.value, id]
  }

  const selectAll = (ids: string[]) => {
    if (ids.length > 0 && ids.every((id) => selectedIds.value.includes(id))) {
      selectedIds.value = []
      return
    }
    selectedIds.value = [...ids]
  }

  const stopWhenInactive = (active: WatchSource<boolean | undefined>) => {
    watch(active, (value) => {
      if (value === false) {
        cancel()
      }
    })
  }

  return {
    selecting,
    selectedIds,
    selectedCount,
    allSelected,
    isSelected,
    start,
    cancel,
    toggle,
    selectAll,
    stopWhenInactive,
  }
}
