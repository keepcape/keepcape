export type ShelfSwipeDirection = 'next' | 'prev'

/** The shelf owns this drag when it can still move to the next page. */
export const shelfClaimsNextSwipe = (
  swipeDirection: ShelfSwipeDirection | null | undefined,
  atEnd: boolean,
) => swipeDirection === 'next' && !atEnd

let claimingNext = false

export const markShelfSwipeClaim = (
  swipeDirection: ShelfSwipeDirection | null | undefined,
  atEnd: boolean,
) => {
  claimingNext = shelfClaimsNextSwipe(swipeDirection, atEnd)
}

export const clearShelfSwipeClaim = () => {
  claimingNext = false
}

export const isShelfClaimingNext = () => claimingNext
