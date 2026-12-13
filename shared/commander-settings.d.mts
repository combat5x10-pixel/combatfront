import type {EnemyTuning,EnemyNumericField,EnemyField} from '../src/core/enemy-ai'
export const doctrineFields:Record<EnemyNumericField|'attackPercent',EnemyField&{values?:number[]}>
export function validDoctrineValue(field:string,value:unknown):boolean
export function validDoctrine(value:unknown):boolean
export function applyDoctrineTuning(base:EnemyTuning,doctrine?:Partial<EnemyTuning>):EnemyTuning
export function formatDoctrineValue(field:string,value:number):string
export function explicitEnemyFields(level:import('../src/core/enemy-ai').EnemyLevel|undefined,difficulty:import('../src/core/training').TrainingDifficulty):{staff:Array<EnemyNumericField>;officers:Record<string,Array<EnemyNumericField>>}

export function directArtilleryEarlyMove(text:string):0|1|null
