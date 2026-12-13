export const FREE_MISSIONS = ['01','02','03','04','05','06','07','08','09','10'] as const
export const FREE_MAPS = ['flat-v1','valley-v1','ravines-v1','mining-v1','floodplain-v1'] as const
// Retired from the lobby, but still used by saved seasons and Academy exercises.
// Retirement must not turn an existing free battlefield into a Premium map.
export const LEGACY_FREE_MAPS = ['highlands-v1'] as const
export function freeMission(id: string): boolean { return (FREE_MISSIONS as readonly string[]).includes(id) || /^c(0[1-9]|10)$/.test(id) }
export function freeMap(id: string): boolean { return (FREE_MAPS as readonly string[]).includes(id) || (LEGACY_FREE_MAPS as readonly string[]).includes(id) }
