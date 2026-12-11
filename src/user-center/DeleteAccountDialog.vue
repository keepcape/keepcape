<script setup lang="ts">
import { ref } from 'vue'
import { LoaderCircle, X } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { AppModal } from '@/components/ui/overlay'
import { getHostContext, hasHostContext } from '@/hostContext'
import { useLocale } from '@/i18n'
import { useHomeShellStore } from '@/stores'
import { getCurrentNotifier } from '../notifier/notifierActivator'

const { t } = useLocale()
const homeShell = useHomeShellStore()
const isSecondConfirm = ref(false)
const isDeleting = ref(false)

const close = () => {
  if (isDeleting.value) {
    return
  }
  isSecondConfirm.value = false
  homeShell.closeDeleteAccount()
}

const onConfirmDelete = async () => {
  if (isDeleting.value) {
    return
  }
  isDeleting.value = true
  try {
    if (!hasHostContext()) {
      isDeleting.value = false
      close()
      return
    }
    const result = await getHostContext().account.deleteUser()
    if (!result.success) {
      getCurrentNotifier().error(
        result.message ?? t('userCenter.deleteAccountFailed', 'Could not delete account'),
      )
      isDeleting.value = false
      return
    }
    await getHostContext().passport.logout()
  } catch {
    getCurrentNotifier().error(t('userCenter.deleteAccountFailed', 'Could not delete account'))
    isDeleting.value = false
  }
}
</script>

<template>
  <AppModal
    :open="homeShell.isDeleteAccountOpen"
    overlay-id="delete-account-dialog"
    @close="close"
  >
      <Button
        type="button"
        size="icon-sm"
        variant="ghost"
        class="absolute end-2 top-2"
        :disabled="isDeleting"
        :title="t('reader.close', 'Close')"
        @click="close"
      >
        <X class="size-4" />
      </Button>
      <template v-if="!isSecondConfirm">
        <h2 class="mb-2 pe-8 text-sm font-medium">
          {{ t('share_delete_account_confirm', 'Are you sure you want to delete your account?') }}
        </h2>
        <p class="text-sm text-muted-foreground">
          {{
            t(
              'share_delete_account_description',
              'Deleting your account will permanently remove all your data and cannot be undone. Are you sure?',
            )
          }}
        </p>
        <div class="mt-5 flex justify-end gap-2">
          <Button
            type="button"
            size="sm"
            variant="ghost"
            data-id="delete-account-cancel"
            @click="close"
          >
            {{ t('bookshelf.cancel', 'Cancel') }}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="destructive"
            data-id="delete-account-confirm"
            @click="isSecondConfirm = true"
          >
            {{ t('share_delete_account', 'Delete account') }}
          </Button>
        </div>
      </template>
      <div
        v-else
        data-id="delete-account-second-confirm"
      >
        <h2 class="mb-2 pe-8 text-sm font-medium">
          {{ t('share_delete_account_again', 'Are you sure you want to delete?') }}
        </h2>
        <div class="mt-5 flex justify-end gap-2">
          <Button
            type="button"
            size="sm"
            variant="ghost"
            :disabled="isDeleting"
            @click="isSecondConfirm = false"
          >
            {{ t('bookshelf.cancel', 'Cancel') }}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="destructive"
            data-id="delete-account-confirm-again"
            :disabled="isDeleting"
            @click="onConfirmDelete"
          >
            <LoaderCircle
              v-if="isDeleting"
              class="size-4 animate-spin"
            />
            {{ t('share_confirm_text', 'Confirm') }}
          </Button>
        </div>
      </div>
  </AppModal>
</template>
