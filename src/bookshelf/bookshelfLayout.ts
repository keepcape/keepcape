export const IMPORT_LABEL_MIN_WIDTH = 640
export const NARROW_TOOLBAR_MAX_WIDTH = 560

export const FOLDER_TREE_BREAKPOINT = 768
export const FOLDER_TREE_WIDTH = 200
export const FOLDER_TREE_MIN_WIDTH = 160
export const FOLDER_TREE_MAX_WIDTH = 400
export const FOLDER_TREE_MAX_WIDTH_RATIO = 0.4

export const RESOURCE_DETAIL_WIDTH = 360
export const RESOURCE_DETAIL_MIN_WIDTH = 280
export const RESOURCE_DETAIL_MAX_WIDTH = 560
export const RESOURCE_DETAIL_MAX_WIDTH_RATIO = 0.45
export const RESOURCE_DETAIL_BREAKPOINT = 900

export const clampFolderTreeWidth = (width: number, pageWidth = 0) => {
  const pageMax = pageWidth > 0 ? pageWidth * FOLDER_TREE_MAX_WIDTH_RATIO : FOLDER_TREE_MAX_WIDTH
  const max = Math.max(FOLDER_TREE_MIN_WIDTH, Math.min(FOLDER_TREE_MAX_WIDTH, pageMax))
  if (!Number.isFinite(width)) {
    return FOLDER_TREE_WIDTH
  }
  return Math.min(max, Math.max(FOLDER_TREE_MIN_WIDTH, width))
}

export const clampResourceDetailWidth = (width: number, pageWidth = 0) => {
  const pageMax = pageWidth > 0 ? pageWidth * RESOURCE_DETAIL_MAX_WIDTH_RATIO : RESOURCE_DETAIL_MAX_WIDTH
  const max = Math.max(RESOURCE_DETAIL_MIN_WIDTH, Math.min(RESOURCE_DETAIL_MAX_WIDTH, pageMax))
  if (!Number.isFinite(width)) {
    return RESOURCE_DETAIL_WIDTH
  }
  return Math.min(max, Math.max(RESOURCE_DETAIL_MIN_WIDTH, width))
}
