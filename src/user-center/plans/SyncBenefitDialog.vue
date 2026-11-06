<script setup lang="ts">
import { X } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { AppModal } from '@/components/ui/overlay'
import { useLocale } from '@/i18n'
import { SMALL_SCROLLBAR_CLASS } from '@/styles/thinScrollbar'

defineProps<{
  open: boolean
}>()

const emit = defineEmits<{
  close: []
}>()

const { t } = useLocale()
</script>

<template>
  <AppModal
    :open="open"
    overlay-id="user-center-plans-sync-detail"
    panel-class="flex max-h-full w-[min(440px,100%)] flex-col"
    @close="emit('close')"
  >
        <Button
          type="button"
          size="icon-sm"
          variant="ghost"
          class="absolute end-2 top-2"
          data-id="user-center-plans-sync-detail-close"
          @click="emit('close')"
        >
          <X class="size-4" />
        </Button>
        <h3 class="mb-2 shrink-0 pe-8 text-sm font-medium">
          {{ t('userCenter.plansSyncDetailTitle', 'Multi-device data sync') }}
        </h3>
        <div
          class="min-h-0 flex-1 overflow-y-auto text-xs leading-5 text-muted-foreground"
          :class="SMALL_SCROLLBAR_CLASS"
        >
          <p data-id="user-center-plans-sync-detail-lead">
            {{
              t(
                'userCenter.plansSyncDetailLead',
                'Membership unlocks cloud sync. Switch phones, computers, or tablets and pick up exactly where you left off—no reshuffling.',
              )
            }}
          </p>
          <ul class="mt-3 flex list-disc flex-col gap-1.5 ps-4">
            <li>
              {{
                t(
                  'userCenter.plansSyncDetailReading',
                  'Reading session: highlights, notes, and reading progress',
                )
              }}
            </li>
            <li>
              {{
                t(
                  'userCenter.plansSyncDetailUnderstanding',
                  'Translations and understanding: translations, full-text translation, and paragraph insights',
                )
              }}
            </li>
            <li>
              {{
                t(
                  'userCenter.plansSyncDetailAi',
                  'Questions you’ve asked stay here',
                )
              }}
            </li>
            <li>
              {{
                t(
                  'userCenter.plansSyncDetailLibrary',
                  'Library: book files, covers, and folders',
                )
              }}
            </li>
          </ul>
          <p class="mt-3">
            {{
              t(
                'userCenter.plansSyncDetailFoot',
                'You can choose whether each book syncs. Turning off cloud sync for a book keeps the local file, notes, and highlights.',
              )
            }}
          </p>
        </div>
  </AppModal>
</template>
