<script setup lang="ts">
import { ref, watch } from 'vue'
import { ChevronRight, Unlink } from '@lucide/vue'
import { PopoverContent, PopoverPortal, PopoverRoot, PopoverTrigger } from 'reka-ui'
import { Button } from '@/components/ui/button'
import { useLocale } from '@/i18n'

const props = withDefaults(
  defineProps<{
    title: string
    description: string
    note?: string
    /** Looks unavailable, but a click still selects the row. */
    unavailable?: boolean
    selected?: boolean
    showChevron?: boolean
    disabled?: boolean
    authorized?: boolean
    revoking?: boolean
    sourceId?: string
  }>(),
  {
    note: '',
    unavailable: false,
    selected: false,
    showChevron: true,
    disabled: false,
    authorized: false,
    revoking: false,
    sourceId: '',
  },
)

const emit = defineEmits<{
  select: []
  revoke: []
}>()

const { t } = useLocale()
const confirming = ref(false)

watch(
  () => props.authorized,
  (authorized) => {
    if (!authorized) {
      confirming.value = false
    }
  },
)

const onSelect = (event: MouseEvent) => {
  const target = event.target
  if (target instanceof Element && target.closest('[data-netdisk-revoke]')) {
    return
  }
  emit('select')
}

const onCancelRevoke = () => {
  confirming.value = false
}

const onConfirmRevoke = () => {
  emit('revoke')
}
</script>

<template>
  <div
    class="rounded-xl"
    :class="[
      unavailable ? 'cursor-not-allowed opacity-80' : selected ? 'bg-accent' : 'hover:bg-accent',
      disabled ? 'pointer-events-none opacity-80' : '',
    ]"
  >
    <div class="flex w-full items-start gap-1 px-3 py-3" @click="onSelect">
      <div class="flex min-w-0 flex-1 flex-col">
        <button
          class="flex min-w-0 items-start gap-3 text-start"
          type="button"
          :disabled="disabled"
        >
          <span
            class="flex size-10 shrink-0 items-center justify-center rounded-lg bg-muted text-sm font-medium text-muted-foreground"
          >
            <slot name="icon" />
          </span>
          <span class="min-w-0 flex-1">
            <span class="block truncate text-[0.9375rem] font-medium">{{ title }}</span>
            <span class="mt-0.5 line-clamp-2 text-[0.8125rem] leading-5 text-muted-foreground">{{
              description
            }}</span>
            <span
              v-if="note"
              class="mt-0.5 block text-xs leading-4 text-muted-foreground"
              data-id="bookshelf-import-platform-note"
            >
              {{ note }}
            </span>
          </span>
        </button>
        <div v-if="authorized" class="flex items-center gap-1 ps-[3.25rem]">
          <span
            class="shrink-0 rounded-full bg-muted px-1.5 py-0.5 text-xs text-muted-foreground"
            :data-id="sourceId ? `bookshelf-import-authorized-${sourceId}` : undefined"
          >
            {{ t('bookshelf.importCloudAuthorized', 'Authorized') }}
          </span>
          <PopoverRoot v-model:open="confirming">
            <PopoverTrigger as-child>
              <Button
                type="button"
                size="icon-sm"
                variant="ghost"
                class="shrink-0 text-muted-foreground hover:bg-background hover:text-foreground"
                data-netdisk-revoke=""
                :data-id="
                  sourceId ? `bookshelf-import-revoke-${sourceId}` : 'bookshelf-import-revoke'
                "
                :title="t('bookshelf.importCloudRevoke', 'Remove authorization')"
                :aria-label="t('bookshelf.importCloudRevoke', 'Remove authorization')"
                :disabled="disabled || revoking"
                @click.stop
              >
                <Unlink class="size-3.5" />
              </Button>
            </PopoverTrigger>
            <PopoverPortal>
              <PopoverContent
                side="bottom"
                align="end"
                :side-offset="6"
                class="z-[60] w-64 rounded-md border bg-popover p-3 text-popover-foreground shadow-md"
                data-netdisk-revoke=""
                :data-id="
                  sourceId
                    ? `bookshelf-import-revoke-confirm-${sourceId}`
                    : 'bookshelf-import-revoke-confirm'
                "
                @click.stop
              >
                <p class="text-xs leading-5 text-muted-foreground">
                  {{
                    t(
                      'bookshelf.importCloudRevokeHint',
                      'You will need to authorize again before browsing this drive.',
                    )
                  }}
                </p>
                <div class="mt-2 flex justify-end gap-2">
                  <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    :disabled="revoking"
                    @click="onCancelRevoke"
                  >
                    {{ t('bookshelf.cancel', 'Cancel') }}
                  </Button>
                  <Button
                    type="button"
                    size="xs"
                    variant="destructive"
                    :disabled="revoking"
                    :data-id="
                      sourceId
                        ? `bookshelf-import-revoke-submit-${sourceId}`
                        : 'bookshelf-import-revoke-submit'
                    "
                    @click="onConfirmRevoke"
                  >
                    {{ t('bookshelf.importCloudRevokeConfirm', 'Remove authorization') }}
                  </Button>
                </div>
              </PopoverContent>
            </PopoverPortal>
          </PopoverRoot>
        </div>
      </div>
      <button
        v-if="showChevron && !unavailable"
        class="mt-2.5 shrink-0 text-muted-foreground rtl:-scale-x-100"
        type="button"
        tabindex="-1"
        :disabled="disabled"
        :aria-hidden="true"
      >
        <ChevronRight class="size-4" />
      </button>
    </div>
  </div>
</template>
