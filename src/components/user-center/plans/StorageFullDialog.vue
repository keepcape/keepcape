<script setup lang="ts">
import { computed } from 'vue'
import { X } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { useLocale } from '@/i18n'
import { getHostContext, hasHostContext } from '@/hostContext'
import { useCurrentUser } from '@/components/user/useCurrentUser'
import { resolveStorageFullAction, resolveUserPlanTier } from '@/user-center/plans/planTypes'

const emit = defineEmits<{
  close: []
  join: []
  upgrade: []
}>()

const { t } = useLocale()
const currentUser = useCurrentUser(() =>
  hasHostContext() ? getHostContext().services.userSession : undefined,
)
const tier = computed(() => resolveUserPlanTier(currentUser.value))
const action = computed(() => resolveStorageFullAction(tier.value))
</script>

<template>
  <div
    class="relative flex w-[min(360px,94vw)] flex-col overflow-hidden rounded-xl border border-border bg-popover text-popover-foreground shadow-lg"
    data-id="storage-full-dialog"
    :data-action="action"
    @pointerdown.stop
  >
    <header class="flex h-11 shrink-0 items-center gap-1 border-b px-3">
      <div class="min-w-0 flex-1 truncate px-2 text-sm font-medium">
        {{ t('userCenter.storageFullTitle', 'Cloud storage is full') }}
      </div>
      <Button type="button" size="icon-sm" variant="ghost" @click="emit('close')">
        <X class="size-4" />
      </Button>
    </header>
    <div class="flex flex-col gap-4 px-5 py-4">
      <p class="text-sm text-muted-foreground">
        {{
          t(
            'userCenter.storageFullChoice',
            'Official storage is full. New covers and book files cannot upload.',
          )
        }}
      </p>
      <p class="text-xs leading-5 text-muted-foreground">
        {{
          t(
            'userCenter.syncStorageFreeHint',
            'To free space, mark a book as “Don’t sync this document” on the shelf. The cloud file is removed; the local file, notes, and highlights stay.',
          )
        }}
      </p>
      <div class="flex flex-col gap-2">
        <Button
          v-if="action === 'join'"
          type="button"
          class="h-11 w-full"
          data-id="storage-full-join"
          @click="emit('join')"
        >
          {{ t('userCenter.storageFullJoinBasic', 'Get Basic') }}
        </Button>
        <Button
          v-else-if="action === 'upgrade'"
          type="button"
          class="h-11 w-full"
          data-id="storage-full-upgrade"
          @click="emit('upgrade')"
        >
          {{ t('userCenter.storageFullUpgradePro', 'Get Pro') }}
        </Button>
        <Button
          type="button"
          :variant="action === 'freeSpace' ? 'default' : 'outline'"
          class="h-11 w-full"
          data-id="storage-full-close"
          @click="emit('close')"
        >
          {{ t('userCenter.storageFullDismiss', 'Close') }}
        </Button>
      </div>
    </div>
  </div>
</template>
