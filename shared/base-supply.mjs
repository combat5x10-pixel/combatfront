// Shared wire/storage validation. The simulation remains in base-supply.ts.
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const keys = (value, allowed) => Object.keys(value).every(key => allowed.includes(key));
const bounded = (value, low, high) => typeof value === 'number' && Number.isFinite(value) && value >= low && value <= high;
export function validBaseSupplyMemory(value, blueBases, redBases, time) {
  if (!object(value) || !keys(value, ['revision', 'sides']) || value.revision !== 1 || !bounded(time, 0, 86400)) return false;
  if (value.sides === undefined) return true; // Firebase omits empty maps.
  if (!object(value.sides) || !keys(value.sides, ['blue', 'red'])) return false;
  for (const side of ['blue', 'red']) {
    const memory = value.sides[side];
    if (memory === undefined) continue;
    if (!object(memory) || !keys(memory, ['at', 'credit']) || !bounded(memory.at, 0, time)) return false;
    if (memory.credit === undefined) continue;
    if (!object(memory.credit) || Object.keys(memory.credit).length > 4) return false;
    const bases = side === 'blue' ? blueBases : redBases;
    if (!Array.isArray(bases)) return false;
    const ids = new Set(bases.map(base => base?.id));
    if (Object.entries(memory.credit).some(([id, amount]) => !ids.has(id) || !bounded(amount, 0, 1))) return false;
  }
  return true;
}
