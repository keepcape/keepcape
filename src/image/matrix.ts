import type { SimpleMatrix } from '@foxycape/core/kernal'

/** Axis-aligned flip-only CTM (mirror), excluding 90° rotations. */
export const getFlipOnlyMatrix = (
  matrix?: SimpleMatrix,
): SimpleMatrix | undefined => {
  if (!matrix) return undefined
  if (
    Math.abs(matrix.b) !== 0 ||
    Math.abs(matrix.c) !== 0 ||
    Math.abs(Math.abs(matrix.a) - 1) > 1e-6 ||
    Math.abs(Math.abs(matrix.d) - 1) > 1e-6
  ) {
    return undefined
  }
  if (matrix.a === 1 && matrix.d === 1) {
    return undefined
  }
  return matrix
}
