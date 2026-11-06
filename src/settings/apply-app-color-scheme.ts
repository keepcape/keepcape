export type ApplyAppColorSchemeOptions = {
  isDark: boolean
  zoomFactor: number
}

export const applyAppColorScheme = (root: HTMLElement, options: ApplyAppColorSchemeOptions) => {
  root.classList.toggle('dark', options.isDark)
  root.style.colorScheme = options.isDark ? 'dark' : 'light'
  root.style.setProperty('--app-zoom', String(options.zoomFactor))
  delete root.dataset.theme
}
