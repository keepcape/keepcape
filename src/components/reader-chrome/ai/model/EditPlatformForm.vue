<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { IEventEmitter } from '@foxycape/core/kernal'
import { LoaderCircle } from '@lucide/vue'
import { useModelProvider, type LlmModelProviderDeps, type LlmSetting } from '@/ai/llm'
import { Button } from '@/components/ui/button'
import { useLocale } from '@/i18n'

const props = defineProps<{
  platform?: LlmSetting | null
  modelDeps: LlmModelProviderDeps
  events: Pick<IEventEmitter, 'emit'>
}>()

const emit = defineEmits<{
  saved: [platform?: LlmSetting]
  cancel: []
}>()

const { t } = useLocale()
const isAdd = computed(() => !props.platform?.id || props.platform.id === '')
const platformName = ref('')
const baseUrl = ref('')
const apiKey = ref('')
const errorMessage = ref('')
const isSaving = ref(false)

watch(
  () => props.platform,
  (platform) => {
    platformName.value = platform?.platform ?? ''
    baseUrl.value = platform?.baseUrl ?? ''
    apiKey.value = platform?.apiKey ?? ''
    errorMessage.value = ''
  },
  { immediate: true },
)

const save = async () => {
  const name = platformName.value.trim()
  const url = baseUrl.value.trim()
  if (!name || !url) {
    errorMessage.value = t('reader.modelFormRequired', 'Provider name and Base URL are required')
    return
  }
  if (!/^https?:\/\//i.test(url)) {
    errorMessage.value = t('reader.invalidBaseUrl', 'Base URL must start with http:// or https://')
    return
  }
  isSaving.value = true
  try {
    const modelProvider = useModelProvider(props.modelDeps, props.events)
    if (isAdd.value) {
      const added = await modelProvider.addSetting({
        id: '',
        platform: name,
        baseUrl: url,
        apiKey: apiKey.value.trim() || undefined,
        models: [],
      })
      emit('saved', added)
      return
    }
    if (!props.platform) {
      return
    }
    await modelProvider.updateSetting({
      ...props.platform,
      platform: name,
      baseUrl: url,
      apiKey: apiKey.value.trim() || undefined,
    })
    emit('saved')
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : String(error)
  } finally {
    isSaving.value = false
  }
}
</script>

<template>
  <div class="flex flex-col gap-5">
    <label class="flex flex-col gap-2 text-sm">
      <span>{{ t('reader.aiProvider', 'Provider') }}</span>
      <input
        v-model="platformName"
        class="h-10 rounded-md border border-input bg-background px-3 text-sm"
        :placeholder="t('reader.examplePlaceholder', '例如：{value}', { value: 'Deepseek' })"
        :disabled="!!platform?.isOfficial"
      />
    </label>
    <label class="flex flex-col gap-2 text-sm">
      <span>Base URL</span>
      <input
        v-model="baseUrl"
        class="h-10 rounded-md border border-input bg-background px-3 text-sm"
        :placeholder="t('reader.examplePlaceholder', '例如：{value}', { value: 'https://api.deepseek.com/v1' })"
        :disabled="!!platform?.isOfficial"
      />
    </label>
    <label class="flex flex-col gap-2 text-sm">
      <span>API Key</span>
      <input
        v-model="apiKey"
        class="h-10 rounded-md border border-input bg-background px-3 text-sm"
        :placeholder="t('reader.examplePlaceholder', '例如：{value}', { value: 'sk-…' })"
      />
    </label>
    <p v-if="errorMessage" class="text-sm text-destructive">{{ errorMessage }}</p>
    <div class="flex justify-end gap-3 pt-1">
      <Button type="button" variant="ghost" @click="emit('cancel')">
        {{ t('reader.cancel', 'Cancel') }}
      </Button>
      <Button type="button" :disabled="isSaving" @click="save">
        <LoaderCircle
          v-if="isSaving"
          class="size-4 animate-spin"
        />
        {{ t('reader.confirm', 'Confirm') }}
      </Button>
    </div>
  </div>
</template>

