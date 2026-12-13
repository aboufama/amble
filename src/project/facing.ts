/** Art has a single forward axis (+X). Heading is a world angle, independent of
 * whether motion, aim or the script controls the picture. Absent = legacy. */
export const facings = ['horizontal', 'travel', 'aim', 'none'] as const;
export type Facing = typeof facings[number];
export const facingSchema = {
  type: 'string', enum: facings,
  description: 'horizontal mirrors left/right, travel turns the nose with motion, aim uses script angle, none for undirected art.',
} as const;
export function facingOf(value: unknown): Facing | undefined {
  return facings.find(f => f === value);
}
