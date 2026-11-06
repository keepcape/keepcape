export type PickFilesWithInputOptions = {
  accept?: string
  multiple?: boolean
}

/**
 * File System Access API fallback for browsers without `showOpenFilePicker`
 * (Firefox). The returned `File` objects can be copied into OPFS afterwards.
 */
export const pickFilesWithInput = (options?: PickFilesWithInputOptions) =>
  new Promise<File[]>((resolve) => {
    const input = document.createElement('input')
    input.type = 'file'
    if (options?.accept) {
      input.accept = options.accept
    }
    input.multiple = Boolean(options?.multiple)
    input.className = 'sr-only'
    let isSettled = false
    const finish = (files: File[]) => {
      if (isSettled) {
        return
      }
      isSettled = true
      input.remove()
      resolve(files)
    }
    input.addEventListener('change', () => {
      finish(Array.from(input.files ?? []))
    })
    input.addEventListener('cancel', () => finish([]))
    document.body.appendChild(input)
    input.click()
  })
