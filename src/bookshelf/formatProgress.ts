export const formatProgress = (progress?: number) => {
  if (typeof progress !== 'number' || !Number.isFinite(progress) || progress === 0) {
    return '0%'
  }
  if (progress >= 1) {
    return '100%'
  }
  return `${(progress * 100).toFixed(2)}%`
}
