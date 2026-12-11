<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { Check, ChevronLeft, LoaderCircle, Plus, Trash2, X } from '@lucide/vue'
import { DefaultOfficialPlatformId, useModelProvider, type LlmModel, type LlmSetting } from '@/ai/llm'
import { getHostContext } from '@/hostContext'
import { Button } from '@/components/ui/button'
import { useHistoryLayer } from '@/composables'
import { useLocale } from '@/i18n'
import { THIN_SCROLLBAR_CLASS } from '@/styles/thinScrollbar'
import EditModelForm from './EditModelForm.vue'
import EditPlatformForm from './EditPlatformForm.vue'

const emit = defineEmits<{
  close: []
}>()

const { t } = useLocale()
const platforms = ref<LlmSetting[]>([])
const view = ref<'list' | 'platform' | 'model'>('list')
const editingPlatform = ref<LlmSetting | null>(null)
const pendingDelete = ref<LlmSetting | null>(null)
const isLoading = ref(false)
const isDeleting = ref(false)

const isOfficialPlatform = (platform: LlmSetting) =>
  platform.isOfficial || platform.id === DefaultOfficialPlatformId

const officialPlatform = computed(() => platforms.value.find(isOfficialPlatform) ?? null)

const officialModel = computed(() => officialPlatform.value?.models?.[0] ?? null)

const customPlatforms = computed(() => platforms.value.filter((platform) => !isOfficialPlatform(platform)))

const officialModelLabel = computed(() => t('reader.officialModel', 'Official model'))

const titleText = computed(() => {
  if (view.value === 'model') {
    return t('reader.addModelForProvider', '{name} · Add model', {
      name: editingPlatform.value?.platform || t('reader.addModel', 'Add model'),
    })
  }
  if (view.value === 'platform') {
    return editingPlatform.value
      ? t('reader.editProvider', 'Edit provider')
      : t('reader.addProvider', 'Add provider')
  }
  return t('reader.modelConfig', 'Model configuration')
})

const load = async (options?: { silent?: boolean }) => {
  const isSilent = options?.silent ?? platforms.value.length > 0
  if (!isSilent) {
    isLoading.value = true
  }
  try {
    const { account, storage, locale, events } = getHostContext()
    platforms.value = await useModelProvider({ kv: storage.kv, account, locale }, events).getSettings()
  } finally {
    isLoading.value = false
  }
}

const applyInUse = (platformId: string, modelName: string) => {
  for (const platform of platforms.value) {
    for (const item of platform.models ?? []) {
      item.isInUse = platform.id === platformId && item.name === modelName
    }
  }
}

const useModel = async (platform: LlmSetting, model: LlmModel) => {
  if (model.isInUse) {
    return
  }
  applyInUse(platform.id, model.name)
  const { account, storage, locale, events } = getHostContext()
  await useModelProvider({ kv: storage.kv, account, locale }, events).setInUseModel(platform.id, model.name)
  await load({ silent: true })
}

const askRemovePlatform = (platform: LlmSetting) => {
  if (platform.id === DefaultOfficialPlatformId || platform.isOfficial) {
    return
  }
  pendingDelete.value = platform
}

const cancelRemovePlatform = () => {
  pendingDelete.value = null
}

const confirmRemovePlatform = async () => {
  const platform = pendingDelete.value
  if (!platform || platform.id === DefaultOfficialPlatformId || platform.isOfficial) {
    pendingDelete.value = null
    return
  }
  isDeleting.value = true
  try {
    const { account, storage, locale, events } = getHostContext()
    await useModelProvider({ kv: storage.kv, account, locale }, events).removeSetting(platform.id)
    pendingDelete.value = null
    await load()
  } finally {
    isDeleting.value = false
  }
}

const removeModel = async (platform: LlmSetting, model: LlmModel) => {
  if (platform.isOfficial) {
    return
  }
  const { account, storage, locale, events } = getHostContext()
  await useModelProvider({ kv: storage.kv, account, locale }, events).removeModel(platform.id, model.name)
  await load()
}

const openAddPlatform = () => {
  editingPlatform.value = null
  view.value = 'platform'
}

const openEditPlatform = (platform: LlmSetting) => {
  if (platform.isOfficial || platform.id === DefaultOfficialPlatformId) {
    return
  }
  editingPlatform.value = platform
  view.value = 'platform'
}

const openAddModel = (platform: LlmSetting) => {
  editingPlatform.value = platform
  view.value = 'model'
}

const backToList = () => {
  view.value = 'list'
  editingPlatform.value = null
  pendingDelete.value = null
}

useHistoryLayer(
  () => view.value !== 'list',
  backToList,
)

const onSaved = async (platform?: LlmSetting) => {
  if (platform && !isOfficialPlatform(platform)) {
    editingPlatform.value = platform
    view.value = 'model'
    pendingDelete.value = null
    await load({ silent: true })
    return
  }
  backToList()
  await load()
}

onMounted(() => {
  void load()
})
</script>

<template>
  <div
    class="relative flex max-h-[min(84vh,680px)] w-[min(500px,94vw)] flex-col overflow-hidden rounded-xl border border-border bg-popover text-popover-foreground shadow-lg"
    data-ai-type
    @pointerdown.stop
  >
    <header class="flex h-11 shrink-0 items-center gap-1 border-b px-3">
      <Button
        v-if="view !== 'list'"
        type="button"
        size="icon-sm"
        variant="ghost"
        :title="t('reader.back', 'Back')"
        @click="backToList"
      >
        <ChevronLeft class="size-4 rtl:-scale-x-100" />
      </Button>
      <div class="min-w-0 flex-1 truncate px-2 text-sm font-medium">
        {{ titleText }}
      </div>
      <Button type="button" size="icon-sm" variant="ghost" @click="emit('close')">
        <X class="size-4" />
      </Button>
    </header>

    <div class="flex min-h-0 flex-1 flex-col">
      <div :class="[THIN_SCROLLBAR_CLASS, 'min-h-0 flex-1 overflow-y-auto p-5']">
        <EditPlatformForm
          v-if="view === 'platform'"
          :platform="editingPlatform"
          @saved="onSaved"
          @cancel="backToList"
        />
        <EditModelForm
          v-else-if="view === 'model' && editingPlatform"
          :platform="editingPlatform"
          @saved="onSaved"
        />
        <div v-else class="flex flex-col">
          <p v-if="isLoading && !platforms.length" class="text-sm text-muted-foreground">{{ t('reader.loading', 'Loading…') }}</p>
          <div v-else class="flex flex-col">
            <button
              v-if="officialPlatform && officialModel"
              type="button"
              class="flex w-full items-center gap-3 rounded-lg px-2 py-3 text-start text-sm font-medium hover:bg-accent"
              :class="officialModel.isInUse ? 'bg-accent' : ''"
              @click="useModel(officialPlatform, officialModel)"
            >
              <span class="min-w-0 flex-1 truncate">{{ officialModelLabel }}</span>
              <Check
                class="size-4 shrink-0 text-primary"
                :class="officialModel.isInUse ? '' : 'invisible'"
                :stroke-width="2.5"
              />
            </button>
            <div
              v-if="officialPlatform && officialModel && customPlatforms.length"
              class="my-3 h-px bg-border"
            />
            <template v-for="(platform, index) in customPlatforms" :key="platform.id">
              <div v-if="index > 0" class="my-3 h-px bg-border" />
              <section>
              <div class="flex items-center gap-3 px-2 pe-0">
                <button
                  type="button"
                  class="min-w-0 max-w-full shrink cursor-pointer truncate text-start text-sm font-medium hover:underline"
                  @click="openEditPlatform(platform)"
                >
                  {{ platform.platform }}
                </button>
                <div class="ms-auto flex shrink-0 items-center gap-1">
                  <Button
                    type="button"
                    size="icon-sm"
                    variant="ghost"
                    class="text-muted-foreground hover:text-foreground"
                    :title="t('reader.addModel', 'Add model')"
                    @click="openAddModel(platform)"
                  >
                    <Plus class="size-4" />
                  </Button>
                  <Button
                    type="button"
                    size="icon-sm"
                    variant="ghost"
                    class="text-muted-foreground hover:text-foreground"
                    :title="t('reader.deleteProvider', 'Delete provider')"
                    @click="askRemovePlatform(platform)"
                  >
                    <Trash2 class="size-4" />
                  </Button>
                </div>
              </div>
              <div class="mt-1.5 flex flex-col gap-1">
                <button
                  v-for="model in platform.models ?? []"
                  :key="model.name"
                  type="button"
                  class="flex w-full items-center gap-3 rounded-lg px-2 pe-2 py-2.5 text-start text-sm hover:bg-accent"
                  :class="model.isInUse ? 'bg-accent' : ''"
                  @click="useModel(platform, model)"
                >
                  <span class="min-w-0 flex-1 truncate">{{ model.title || model.name }}</span>
                  <Check
                    class="size-4 shrink-0 text-primary"
                    :class="model.isInUse ? '' : 'invisible'"
                    :stroke-width="2.5"
                  />
                  <span
                    class="cursor-pointer text-muted-foreground hover:text-foreground"
                    :title="t('reader.deleteModel', 'Delete model')"
                    @click.stop="removeModel(platform, model)"
                  >
                    <Trash2 class="size-3.5" />
                  </span>
                </button>
              </div>
            </section>
            </template>
          </div>
        </div>
      </div>
      <div v-if="view === 'list'" class="shrink-0 px-5 py-4">
        <Button type="button" variant="outline" class="h-10 w-full" @click="openAddPlatform">
          <Plus class="size-4" />
          {{ t('reader.addProvider', 'Add provider') }}
        </Button>
      </div>
    </div>

    <div
      v-if="pendingDelete"
      class="absolute inset-0 z-10 flex items-center justify-center bg-popover/80 p-6 backdrop-blur-[2px]"
      @pointerdown.stop
      @click.self="cancelRemovePlatform"
    >
      <div class="w-full max-w-sm rounded-xl border bg-popover p-5 shadow-lg">
        <p class="text-sm font-medium leading-6">
          {{
            t('reader.deleteProviderConfirm', 'Delete provider “{name}”?', {
              name: pendingDelete.platform,
            })
          }}
        </p>
        <p class="mt-2 text-sm leading-6 text-muted-foreground">
          {{ t('reader.deleteProviderConfirmHint', 'Models under this provider will also be removed.') }}
        </p>
        <div class="mt-5 flex justify-end gap-3">
          <Button type="button" variant="ghost" :disabled="isDeleting" @click="cancelRemovePlatform">
            {{ t('reader.cancel', 'Cancel') }}
          </Button>
          <Button
            type="button"
            variant="destructive"
            :disabled="isDeleting"
            @click="confirmRemovePlatform"
          >
            <LoaderCircle
              v-if="isDeleting"
              class="size-4 animate-spin"
            />
            {{ t('reader.delete', 'Delete') }}
          </Button>
        </div>
      </div>
    </div>
  </div>
</template>
