export const shouldNotifyImageLoadError = (
  index: number,
  currentIndex: number | undefined,
  openingIndex: number | undefined,
) => {
  if (typeof currentIndex === 'number' && currentIndex >= 0) {
    return index === currentIndex
  }
  return typeof openingIndex === 'number' && index === openingIndex
}
