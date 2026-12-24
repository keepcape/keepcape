<script setup lang="ts">
import { getHostContext, hasHostContext } from '@/hostContext'
import { Button } from '@/components/ui/button'
import { useAppWindowControls } from '@/composables/useAppWindowControls'
import { useWindowDrag } from '@/window/windowDrag'
import { useLocale } from '@/i18n'

const { t } = useLocale()
const { shouldShowButtons, isMaximized, minimize, toggleMaximized, close } = useAppWindowControls(
  hasHostContext()
    ? { appWindow: getHostContext().appWindow, device: getHostContext().device }
    : undefined,
)
const { noDragAttrs } = useWindowDrag()
</script>

<template>
  <div
    v-if="shouldShowButtons"
    class="flex h-full items-stretch"
    v-bind="noDragAttrs"
    data-id="app-window-controls"
  >
    <Button
      type="button"
      size="icon-sm"
      variant="ghost"
      class="h-full w-11 rounded-none"
      data-id="app-window-minimize"
      :title="t('window.minimize', 'Minimize')"
      @click="minimize"
    >
      <svg
        id="icon-window-minimize"
        class="size-3.5 fill-current"
        viewBox="0 0 1024 1024"
        aria-hidden="true"
      >
        <path d="M167.86185455 486.7979641h688.20387126c17.01861621 0 25.2020359 8.18341971 25.20203591 25.2020359 0 17.01861621-8.18341971 25.2020359-25.20203591 25.2020359H167.86185455C150.84323835 537.2020359 142.65981865 529.01861621 142.65981865 512c0-17.59797335 8.18341971-25.2020359 25.20203591-25.2020359z" />
      </svg>
    </Button>
    <Button
      type="button"
      size="icon-sm"
      variant="ghost"
      class="h-full w-11 rounded-none"
      data-id="app-window-toggle-maximized"
      :title="isMaximized ? t('window.restore', 'Restore') : t('window.maximize', 'Maximize')"
      @click="toggleMaximized"
    >
      <svg
        v-if="isMaximized"
        id="icon-window-recover"
        class="size-3.5 fill-current"
        viewBox="0 0 1024 1024"
        aria-hidden="true"
      >
        <path d="M836.23722744 141.21142578H354.28160382a46.31960392 46.31960392 0 0 0-46.31960392 46.31960393v92.63920784H187.76277256A46.31960392 46.31960392 0 0 0 141.44316864 326.48984146V836.00548458a46.31960392 46.31960392 0 0 0 46.31960392 46.31960392h509.51564312a46.31960392 46.31960392 0 0 0 46.31960392-46.31960392V715.11175287h92.63920784a46.31960392 46.31960392 0 0 0 46.31960392-46.31960392V187.53102971A46.31960392 46.31960392 0 0 0 836.23722744 141.21142578zM697.27841568 668.79214895V836.00548458H187.76277256V326.48984146h509.51564312z m137.10631728 0H743.5980196V326.48984146a46.31960392 46.31960392 0 0 0-46.31960392-46.31960391H354.28160382V187.53102971H836.23722744z" />
      </svg>
      <svg
        v-else
        id="icon-window-maximize"
        class="size-3.5 fill-current"
        viewBox="0 0 1024 1024"
        aria-hidden="true"
      >
        <path d="M819.63864517 204.36135483V819.05928803H204.36135483V204.36135483h615.27729034m3.47614289-57.35635758H200.30585479C170.75864029 147.00499725 147.00499725 170.75864029 147.00499725 200.30585479v622.80893327c0 29.54721451 23.75364304 53.30085755 53.30085755 53.30085755h622.80893326c29.54721451 0 53.30085755-23.75364304 53.30085754-53.30085755V200.88521194c0.57935715-30.12657166-23.17428589-53.8802147-53.30085754-53.88021469 0.57935715 0 0 0 0 0z" />
      </svg>
    </Button>
    <Button
      type="button"
      size="icon-sm"
      variant="ghost"
      class="h-full w-11 rounded-none hover:bg-[#e81123] hover:text-white"
      data-id="app-window-close"
      :title="t('window.close', 'Close')"
      @click="close"
    >
      <svg
        id="icon-window-close"
        class="size-3.5 fill-current"
        viewBox="0 0 1024 1024"
        aria-hidden="true"
      >
        <path d="M865.4952507 200.92417938l-42.41943008-42.41943008L512 469.58056992 200.92417938 158.5047493l-42.41943008 42.41943008L469.58056992 512 158.5047493 823.07582062l42.41943008 42.41943008 311.07582062-311.07582062 311.07582062 311.07582062 42.41943008-42.41943008-311.07582062-311.07582062z" />
      </svg>
    </Button>
  </div>
</template>
