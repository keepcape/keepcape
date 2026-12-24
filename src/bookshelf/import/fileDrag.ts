import { formatCatalogExtensions } from '@/mediaTypes/formatCatalog'

const FILE_DRAG_TYPE = 'Files'

export const isExternalFileDrag = (event: DragEvent) => {
  const types = event.dataTransfer?.types
  if (!types) {
    return false
  }
  return Array.from(types).includes(FILE_DRAG_TYPE)
}

export const isAllowedDragExtension = (extension: string) => {
  const normalized = extension.toLowerCase()
  return formatCatalogExtensions().some((item) => item === normalized)
}
