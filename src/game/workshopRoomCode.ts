/** Separate namespace from Firebase four-character rooms and brigade B-codes. */
export function isWorkshopRoomCode(value:unknown):value is string {
  return typeof value === 'string' && /^S[A-HJ-KM-NP-Z2-9]{5}$/.test(value)
}
