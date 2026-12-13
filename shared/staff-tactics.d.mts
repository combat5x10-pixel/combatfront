export const STAFF_TACTICS_REVISION:number;
export const STAFF_SELECTOR_TIMEOUT_MS:number;
export const STAFF_REQUEST_TIMEOUT_MS:number;
export function validStaffCandidate(c:unknown):boolean;
export function staffTacticPlan(situation:{seconds:number;sectors:any[]},preferred?:Record<number,import('../src/core/enemy-ai').EnemyAdvice>):{mainEffort:number;plans:import('../src/core/enemy-ai').EnemyAdvice[];observedAt:number;ambiguous:boolean;libraryRevision:number};
