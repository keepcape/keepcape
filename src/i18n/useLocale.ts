import { computed, inject, onBeforeUnmount, provide, ref, type InjectionKey } from 'vue'
import type { ILocale } from '@foxycape/core/kernal'
import { resolveUiLanguage, type UiLanguagePorts } from './resolveUiLanguage'

export type LocalePorts = UiLanguagePorts & {
  locale: ILocale
}

export const localePortsKey: InjectionKey<LocalePorts> = Symbol('localePorts')

export const provideLocale = (ports: LocalePorts) => {
  provide(localePortsKey, ports)
}

export const useLocale = () => {
    //This is a hack to force the component to re-render when the locale changes.
    const revision = ref(0)
    const ports = inject(localePortsKey, undefined)
    if (!ports?.locale) {
        throw new Error('Locale is not provided')
    }
    const locale = ports.locale
    const off = locale.onLanguageChange(() => {
        revision.value += 1
    })
    onBeforeUnmount(off)

    const t = (key: string, defaultText: string, named?: object) => {
        void revision.value
        return locale.getText(key, defaultText, named)
    }

    const language = computed(() => {
        void revision.value
        return resolveUiLanguage(ports)
    })

    return { t, language }
}
