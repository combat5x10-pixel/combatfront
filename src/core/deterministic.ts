/** Stable non-cryptographic 32-bit hash for match-state decisions. */
export function deterministicHash(seed: number, ...parts: Array<string | number>): number {
  let hash = seed >>> 0
  const text = parts.join('|')
  for (let index = 0; index < text.length; index++) {
    hash ^= text.charCodeAt(index)
    hash = Math.imul(hash, 0x01000193)
    hash ^= hash >>> 13
  }
  return hash >>> 0
}
