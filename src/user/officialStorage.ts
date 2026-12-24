export const isOfficialStorageFull = (user?: {
  currentFileLength?: number
  maxFileLength?: number
}) => {
  if (!user) {
    return false
  }
  const used = Number(user.currentFileLength)
  const max = Number(user.maxFileLength)
  if (!Number.isFinite(used) || !Number.isFinite(max) || max <= 0) {
    return false
  }
  return used >= max
}
