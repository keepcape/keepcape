import toolbarIconsSvg from './toolbar-icons.svg?raw'

const SPRITE_ID = 'keepcape-mark-toolbar-icons'

export const injectToolbarIcons = (doc: Document = document): void => {
  if (doc.getElementById(SPRITE_ID)) {
    return
  }
  const holder = doc.createElement('div')
  holder.id = SPRITE_ID
  holder.setAttribute('aria-hidden', 'true')
  holder.style.position = 'absolute'
  holder.style.width = '0'
  holder.style.height = '0'
  holder.style.overflow = 'hidden'
  holder.innerHTML = toolbarIconsSvg
  doc.body.appendChild(holder)
}
