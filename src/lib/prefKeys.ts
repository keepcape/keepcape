export const migratePrefKey = (from: string, to: string) => {
  if (typeof localStorage === 'undefined') {
    return to
  }
  try {
    if (localStorage.getItem(to) == null) {
      const previous = localStorage.getItem(from)
      if (previous != null) {
        localStorage.setItem(to, previous)
        localStorage.removeItem(from)
      }
    }
  } catch {
    // ignore quota / private mode
  }
  return to
}
