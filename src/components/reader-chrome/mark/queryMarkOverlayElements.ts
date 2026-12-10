import { MARK_HIGHLIGHT_ID_ATTR } from '@/services/mark/MarkConstants'

export const queryMarkOverlayElements = (
  roots: Array<Element | null | undefined>,
  markId: string,
): Element[] => {
  if (!markId) {
    return []
  }
  const nodes: Element[] = []
  for (const root of roots) {
    if (!root) {
      continue
    }
    nodes.push(
      ...Array.from(root.querySelectorAll(`[${MARK_HIGHLIGHT_ID_ATTR}="${CSS.escape(markId)}"]`)),
    )
  }
  return nodes
}

/** Prefer the overlay under the click; otherwise the nearest segment within `slop`. */
export const pickMarkOverlayAtPoint = (
  els: Element[],
  clientX?: number,
  clientY?: number,
  slop = 8,
): Element | null => {
  if (els.length === 0 || clientX == null || clientY == null) {
    return null
  }
  let hit: Element | null = null
  let nearest: Element | null = null
  let nearestDist = Infinity
  for (const el of els) {
    const box = el.getBoundingClientRect()
    if (
      clientX >= box.left &&
      clientX <= box.right &&
      clientY >= box.top &&
      clientY <= box.bottom
    ) {
      hit = el
      continue
    }
    const dx =
      clientX < box.left ? box.left - clientX : clientX > box.right ? clientX - box.right : 0
    const dy =
      clientY < box.top ? box.top - clientY : clientY > box.bottom ? clientY - box.bottom : 0
    const dist = Math.hypot(dx, dy)
    if (dist < nearestDist) {
      nearestDist = dist
      nearest = el
    }
  }
  if (hit) {
    return hit
  }
  return nearest && nearestDist <= slop ? nearest : null
}
