import { computed, ref, watch, type WatchSource } from 'vue'

export const useAnnotationSelection = (
  visibleIds: WatchSource<string[]>,
  allIds: WatchSource<string[]>,
) => {
  const selecting = ref(false)
  const selectedIds = ref<string[]>([])
  const currentIds = ref<string[]>([])

  watch(visibleIds, (ids) => {
    currentIds.value = ids
  }, { immediate: true })

  watch(allIds, (ids) => {
    const alive = new Set(ids)
    selectedIds.value = selectedIds.value.filter((id) => alive.has(id))
  })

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
    const visible = new Set(ids)
    if (ids.length > 0 && ids.every((id) => selectedIds.value.includes(id))) {
      selectedIds.value = selectedIds.value.filter((id) => !visible.has(id))
      return
    }
    const merged = new Set(selectedIds.value)
    for (const id of ids) {
      merged.add(id)
    }
    selectedIds.value = [...merged]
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
