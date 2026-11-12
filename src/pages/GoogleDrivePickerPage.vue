<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { openGoogleDrivePicker } from '@/bookshelf/google-drive/googleDrive'
import {
  googleDriveCallbackLocation,
  googleDriveOnePickAppReturn,
  isGoogleDriveOnePickRedirect,
  readGoogleDrivePickerHash,
} from '@/bookshelf/google-drive/googleDriveCallback'
import { getHostContext, hasHostContext } from '@/hostContext'

const isUnavailable = ref(false)

const returnSelection = (state: string, files: { id?: string; name?: string; sizeBytes?: number | string }[]) => {
  globalThis.location.assign(googleDriveCallbackLocation(state, files))
}

onMounted(async () => {
  const search = globalThis.location.search ?? ''
  if (isGoogleDriveOnePickRedirect(search)) {
    globalThis.location.replace(googleDriveOnePickAppReturn(search))
    return
  }
  const { token, state } = readGoogleDrivePickerHash()
  const path = `${globalThis.location.pathname}${globalThis.location.search}`
  globalThis.history.replaceState(null, '', path)
  if (!token || !state || !hasHostContext()) {
    isUnavailable.value = true
    return
  }
  const google = getHostContext().appConfig.oauth?.google
  const apiKey = google?.apiKey?.trim() ?? ''
  const appId = google?.appId?.trim() ?? ''
  if (!apiKey || !appId) {
    isUnavailable.value = true
    return
  }
  try {
    const docs = await openGoogleDrivePicker(token, apiKey, appId)
    returnSelection(state, docs)
  } catch {
    isUnavailable.value = true
  }
})
</script>

<template>
  <div class="flex h-full items-center justify-center px-6 text-center text-sm">
    <p v-if="isUnavailable">Could not open Google Drive.</p>
  </div>
</template>
