import { computed, onBeforeUnmount, ref } from 'vue'
import type { ILocale } from '@foxycape/core/kernal'
import { applyNamed } from '@foxycape/core/kernal/i18n/applyNamed'
import { getHostContext, hasHostContext } from '@/hostContext'
import { resolveUiLanguage } from './resolveUiLanguage'

const getLocale = (): ILocale | undefined => {
    if (!hasHostContext()) {
        return undefined
    }
    return getHostContext().locale
}

export const useLocale = () => {
    //This is a hack to force the component to re-render when the locale changes.
    const revision = ref(0)
    const locale = getLocale()
    if (locale) {
        const off = locale.onLanguageChange(() => {
            revision.value += 1
        })
        onBeforeUnmount(off)
    }

    const t = (key: string, defaultText: string, named?: object) => {
        void revision.value
        const current = getLocale()
        if (!current) {
            return applyNamed(defaultText, named)
        }
        return current.getText(key, defaultText, named)
    }

    const language = computed(() => {
        void revision.value
        return resolveUiLanguage()
    })

    return { t, language }
}
