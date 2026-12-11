<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { Check, LoaderCircle, X } from '@lucide/vue'
import { useModelProvider, type LlmModel, type LlmSetting } from '@/ai/llm'
import { getHostContext } from '@/hostContext'
import { Button } from '@/components/ui/button'
import { useLocale } from '@/i18n'
import { THIN_SCROLLBAR_CLASS } from '@/styles/thinScrollbar'

type AddModelMode = 'manual' | 'fetch'

const asErrorMessage = (error: unknown): string => {
  if (typeof error === 'string' && error.trim()) {
    return error.trim()
  }
  if (error && typeof error === 'object') {
    const record = error as { message?: unknown; cause?: unknown; error?: unknown; status?: unknown }
    const nested =
      record.error && typeof record.error === 'object' && record.error !== null && 'message' in record.error
        ? String((record.error as { message?: unknown }).message ?? '').trim()
        : ''
    const message = typeof record.message === 'string' ? record.message.trim() : ''
    const cause =
      record.cause instanceof Error
        ? record.cause.message.trim()
        : typeof record.cause === 'string'
          ? record.cause.trim()
          : ''
    const parts = [message, nested, cause].filter((part, index, all) => part && all.indexOf(part) === index)
    if (parts.length) {
      const text = parts.join(' · ')
      const status = typeof record.status === 'number' ? String(record.status) : ''
      return status && !text.startsWith(status) ? `${status} ${text}` : text
    }
  }
  return String(error)
}

const props = defineProps<{
  platform: LlmSetting
}>()

const emit = defineEmits<{
  saved: []
}>()

const { t } = useLocale()
const mode = ref<AddModelMode>('fetch')
const name = ref('')
const title = ref('')
const keyword = ref('')
const remoteModels = ref<LlmModel[]>([])
const selectedNames = ref<string[]>([])
const errorMessage = ref('')
const listError = ref('')
const hideFetchButton = ref(false)
const isSaving = ref(false)
const isListing = ref(false)
const hasListed = ref(false)
const showFetchButton = computed(() => isListing.value || !hideFetchButton.value)

const existingNames = computed(() => {
  const names = new Set<string>()
  for (const model of props.platform.models ?? []) {
    names.add(model.name.toLowerCase())
  }
  return names
})

const isExisting = (modelName: string) => existingNames.value.has(modelName.toLowerCase())

const filteredRemoteModels = computed(() => {
  const query = keyword.value.trim().toLowerCase()
  if (!query) {
    return remoteModels.value
  }
  return remoteModels.value.filter((model) => {
    const display = (model.title || '').toLowerCase()
    return model.name.toLowerCase().includes(query) || display.includes(query)
  })
})

const selectableFiltered = computed(() =>
  filteredRemoteModels.value.filter((model) => !isExisting(model.name)),
)

const hasAllFilteredSelected = computed(
  () =>
    selectableFiltered.value.length > 0 &&
    selectableFiltered.value.every((model) => selectedNames.value.includes(model.name)),
)

const selectedCount = computed(() => selectedNames.value.length)
const RESULTS_EXPAND_MS = 320

const animateResultsHeight = (el: Element, expand: boolean, done: () => void) => {
  const element = el as HTMLElement
  const from = expand ? 0 : element.scrollHeight
  const to = expand ? element.scrollHeight : 0
  element.style.overflow = 'hidden'
  element.style.height = `${from}px`
  element.style.opacity = expand ? '0' : '1'
  element.getBoundingClientRect()
  element.style.transition = `height ${RESULTS_EXPAND_MS}ms ease-out, opacity 220ms ease-out`
  element.style.height = `${to}px`
  element.style.opacity = expand ? '1' : '0'
  const finish = () => {
    element.removeEventListener('transitionend', onEnd)
    window.clearTimeout(fallback)
    done()
  }
  const onEnd = (event: TransitionEvent) => {
    if (event.target === element && event.propertyName === 'height') {
      finish()
    }
  }
  const fallback = window.setTimeout(finish, RESULTS_EXPAND_MS + 80)
  element.addEventListener('transitionend', onEnd)
}

const onResultsEnter = (el: Element, done: () => void) => {
  animateResultsHeight(el, true, done)
}

const onResultsAfterEnter = (el: Element) => {
  const element = el as HTMLElement
  element.style.height = ''
  element.style.opacity = ''
  element.style.overflow = ''
  element.style.transition = ''
}

const onResultsLeave = (el: Element, done: () => void) => {
  animateResultsHeight(el, false, done)
}

const onResultsAfterLeave = (el: Element) => {
  const element = el as HTMLElement
  element.style.height = ''
  element.style.opacity = ''
  element.style.overflow = ''
  element.style.transition = ''
}

watch(
  () => props.platform.id,
  () => {
    name.value = ''
    title.value = ''
    keyword.value = ''
    remoteModels.value = []
    selectedNames.value = []
    errorMessage.value = ''
    listError.value = ''
    hideFetchButton.value = false
    hasListed.value = false
    mode.value = 'fetch'
    void listRemote()
  },
)

const switchMode = (next: AddModelMode) => {
  if (mode.value === next) {
    return
  }
  mode.value = next
  errorMessage.value = ''
  if (next === 'fetch') {
    hideFetchButton.value = false
    listError.value = ''
  }
}

const isTimeoutError = (error: unknown) => {
  const name = error && typeof error === 'object' && 'name' in error ? String(error.name) : ''
  return name.includes('Timeout') || /timed?\s*out/i.test(asErrorMessage(error))
}

const listRemote = async () => {
  isListing.value = true
  hideFetchButton.value = false
  errorMessage.value = ''
  listError.value = ''
  try {
    const { account, storage, locale, events } = getHostContext()
    remoteModels.value = await useModelProvider({ kv: storage.kv, account, locale }, events).listModels(
      props.platform.baseUrl,
      props.platform.apiKey ?? '',
    )
    selectedNames.value = selectedNames.value.filter((modelName) =>
      remoteModels.value.some((model) => model.name === modelName && !isExisting(modelName)),
    )
    hasListed.value = true
  } catch (error) {
    hasListed.value = false
    remoteModels.value = []
    selectedNames.value = []
    hideFetchButton.value = true
    listError.value = isTimeoutError(error)
      ? t('reader.fetchModelsTimeout', 'Timed out after 8 seconds')
      : asErrorMessage(error)
  } finally {
    isListing.value = false
  }
}

onMounted(() => {
  void listRemote()
})

const isRemoteSelected = (modelName: string) => selectedNames.value.includes(modelName)

const toggleRemote = (model: LlmModel) => {
  if (isExisting(model.name)) {
    return
  }
  if (isRemoteSelected(model.name)) {
    selectedNames.value = selectedNames.value.filter((item) => item !== model.name)
    return
  }
  selectedNames.value = [...selectedNames.value, model.name]
}

const toggleSelectFiltered = () => {
  const names = selectableFiltered.value.map((model) => model.name)
  if (hasAllFilteredSelected.value) {
    selectedNames.value = selectedNames.value.filter((item) => !names.includes(item))
    return
  }
  selectedNames.value = [...new Set([...selectedNames.value, ...names])]
}

const saveManual = async () => {
  const modelName = name.value.trim()
  if (!modelName) {
    errorMessage.value = t('reader.modelNameRequired', 'Model name is required')
    return
  }
  isSaving.value = true
  errorMessage.value = ''
  try {
    const { account, storage, locale, events } = getHostContext()
    await useModelProvider({ kv: storage.kv, account, locale }, events).addModel(props.platform.id, {
      name: modelName,
      title: title.value.trim() || modelName,
    })
    emit('saved')
  } catch (error) {
    errorMessage.value = asErrorMessage(error)
  } finally {
    isSaving.value = false
  }
}

const saveSelected = async () => {
  if (!selectedCount.value) {
    errorMessage.value = t('reader.selectModelsRequired', 'Select at least one model')
    return
  }
  isSaving.value = true
  errorMessage.value = ''
  try {
    const { account, storage, locale, events } = getHostContext()
    const modelProvider = useModelProvider({ kv: storage.kv, account, locale }, events)
    const adding = remoteModels.value.filter((model) => selectedNames.value.includes(model.name))
    for (const model of adding) {
      await modelProvider.addModel(props.platform.id, {
        name: model.name,
        title: model.title || model.name,
      })
    }
    emit('saved')
  } catch (error) {
    errorMessage.value = asErrorMessage(error)
  } finally {
    isSaving.value = false
  }
}
</script>

<template>
  <div class="flex flex-col gap-5">
    <div class="grid grid-cols-2 gap-1 rounded-lg bg-muted p-1">
      <button
        type="button"
        class="rounded-md px-3 py-2 text-sm font-medium transition-colors"
        :class="mode === 'fetch' ? 'bg-background shadow-sm' : 'text-muted-foreground hover:text-foreground'"
        @click="switchMode('fetch')"
      >
        {{ t('reader.fetchModels', 'Fetch models') }}
      </button>
      <button
        type="button"
        class="rounded-md px-3 py-2 text-sm font-medium transition-colors"
        :class="mode === 'manual' ? 'bg-background shadow-sm' : 'text-muted-foreground hover:text-foreground'"
        @click="switchMode('manual')"
      >
        {{ t('reader.addModelManually', 'Add manually') }}
      </button>
    </div>

    <template v-if="mode === 'manual'">
      <label class="flex flex-col gap-2 text-sm">
        <span>{{ t('reader.modelName', 'Model name') }}</span>
        <input
          v-model="name"
          class="h-10 rounded-md border border-input bg-background px-3 text-sm"
          :placeholder="'deepseek-chat'"
        />
      </label>
      <label class="flex flex-col gap-2 text-sm">
        <span>{{ t('reader.modelTitle', 'Display name') }}</span>
        <input
          v-model="title"
          class="h-10 rounded-md border border-input bg-background px-3 text-sm"
          :placeholder="'DeepSeek Chat'"
        />
      </label>
    </template>

    <template v-else>
      <p class="text-sm leading-6 text-muted-foreground">
        {{ t('reader.fetchModelsHint', 'Fetch available models from this provider, then select one or more to add.') }}
      </p>
      <div class="flex flex-col">
      <div v-if="showFetchButton || remoteModels.length" class="flex items-center gap-2">
        <div v-if="remoteModels.length" class="relative min-w-0 flex-1">
          <input
            v-model="keyword"
            class="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
            :class="keyword ? 'pe-9' : ''"
            :placeholder="t('reader.filterModels', 'Filter models')"
          />
          <button
            v-if="keyword"
            type="button"
            class="absolute inset-y-0 end-0 flex w-9 cursor-pointer items-center justify-center text-muted-foreground hover:text-foreground"
            :title="t('reader.close', 'Close')"
            :aria-label="t('reader.close', 'Close')"
            @click="keyword = ''"
          >
            <X class="size-3.5" />
          </button>
        </div>
        <Button
          type="button"
          variant="outline"
          :class="remoteModels.length ? 'shrink-0' : 'w-full'"
          :disabled="isListing"
          @click="listRemote"
        >
          <LoaderCircle v-if="isListing" class="size-4 animate-spin" />
          {{
            isListing
              ? t('reader.fetchingModels', 'Fetching models…')
              : hasListed
                ? t('reader.fetchModelsAgain', 'Fetch again')
                : t('reader.fetchModels', 'Fetch models')
          }}
        </Button>
      </div>
      <div v-if="listError && !isListing" class="flex flex-col gap-3 pt-0">
        <p class="text-sm leading-6 text-destructive">{{ listError }}</p>
        <Button type="button" variant="outline" class="w-full" @click="switchMode('manual')">
          {{ t('reader.addModelManuallyAction', 'Add model manually') }}
        </Button>
      </div>
      <Transition
        :css="false"
        @enter="onResultsEnter"
        @after-enter="onResultsAfterEnter"
        @leave="onResultsLeave"
        @after-leave="onResultsAfterLeave"
      >
        <div v-if="hasListed" class="flex flex-col gap-4 pt-5">
          <div v-if="remoteModels.length" class="flex items-center justify-between gap-3">
            <button
              type="button"
              class="text-sm text-muted-foreground hover:text-foreground disabled:opacity-50"
              :disabled="!selectableFiltered.length"
              @click="toggleSelectFiltered"
            >
              {{
                hasAllFilteredSelected
                  ? t('reader.clearSelectedModels', 'Clear selection')
                  : t('reader.selectAllModels', 'Select all')
              }}
            </button>
            <span class="text-sm text-muted-foreground">
              {{ t('reader.selectedModelCount', '{count} selected', { count: selectedCount }) }}
            </span>
          </div>
          <div
            v-if="filteredRemoteModels.length"
            :class="[THIN_SCROLLBAR_CLASS, 'max-h-64 overflow-auto rounded-lg border']"
          >
            <button
              v-for="model in filteredRemoteModels"
              :key="model.name"
              type="button"
              class="flex w-full items-center gap-3 px-3 py-2.5 text-start text-sm hover:bg-accent disabled:cursor-default disabled:opacity-60"
              :class="isRemoteSelected(model.name) ? 'bg-accent' : ''"
              :disabled="isExisting(model.name)"
              @click="toggleRemote(model)"
            >
              <span
                class="flex size-4 shrink-0 items-center justify-center rounded border"
                :class="
                  isRemoteSelected(model.name)
                    ? 'border-primary bg-primary text-primary-foreground'
                    : 'border-input bg-background'
                "
              >
                <Check v-if="isRemoteSelected(model.name)" class="size-3" :stroke-width="3" />
              </span>
              <span class="min-w-0 flex-1 truncate">{{ model.title || model.name }}</span>
              <span v-if="isExisting(model.name)" class="shrink-0 text-xs text-muted-foreground">
                {{ t('reader.modelAlreadyAdded', 'Added') }}
              </span>
            </button>
          </div>
          <p
            v-else
            class="rounded-lg border border-dashed px-3 py-6 text-center text-sm text-muted-foreground"
          >
            {{
              remoteModels.length
                ? t('reader.searchModelsEmpty', 'No matching models')
                : t('reader.fetchModelsEmpty', 'No models to add')
            }}
          </p>
        </div>
      </Transition>
      </div>
    </template>

    <p v-if="errorMessage" class="text-sm text-destructive">{{ errorMessage }}</p>
    <div v-if="mode === 'manual' || !listError" class="flex justify-end pt-1">
      <Button
        v-if="mode === 'manual'"
        type="button"
        :disabled="isSaving"
        @click="saveManual"
      >
        <LoaderCircle
          v-if="isSaving"
          class="size-4 animate-spin"
        />
        {{ t('reader.confirm', 'Confirm') }}
      </Button>
      <Button
        v-else
        type="button"
        :disabled="isSaving || !selectedCount"
        @click="saveSelected"
      >
        <LoaderCircle
          v-if="isSaving"
          class="size-4 animate-spin"
        />
        {{ t('reader.addSelectedModelsCount', 'Add selected ({count})', { count: selectedCount }) }}
      </Button>
    </div>
  </div>
</template>
