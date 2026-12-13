import type {BrigadeConfig,BrigadeState} from './model'
import {packBrigadeFrames,unpackBrigadeFrames,type PackedBrigadeFrames} from './replay-wire'

type ConfigReference={roomConfig:1}
type Recording=NonNullable<BrigadeState['recording']>
export type BrigadeWireSnapshot=Omit<BrigadeState,'config'|'recording'>&{
 config:BrigadeConfig|ConfigReference
 recording?:Omit<Recording,'config'|'frames'>&{config:BrigadeConfig|ConfigReference;frames:Recording['frames']|PackedBrigadeFrames}
}

// The room freezes both commanders' plans at start. Reuse that stored config
// instead of copying the same training evidence into every live checkpoint.
export function compactBrigadeSnapshot(snapshot:BrigadeState,roomConfig=snapshot.config,packReplay=false):BrigadeWireSnapshot{
 const serialized=JSON.stringify(roomConfig)
 const reference=(config:BrigadeConfig):BrigadeConfig|ConfigReference=>
  config===roomConfig||JSON.stringify(config)===serialized?{roomConfig:1}:config
 return {...snapshot,config:reference(snapshot.config),
  ...(snapshot.recording?{recording:{...snapshot.recording,config:reference(snapshot.recording.config),...(packReplay?{frames:packBrigadeFrames(snapshot.recording.frames)}:{})}}:{})}
}

/** Old complete snapshots and new references both expand into the same state. */
export function restoreBrigadeSnapshot(snapshot:any,roomConfig:BrigadeConfig):BrigadeState|null{
 if(!snapshot||typeof snapshot!=='object'||Array.isArray(snapshot))return null
 const restore=(config:any)=>config?.roomConfig===1&&Object.keys(config).length===1?structuredClone(roomConfig):config
 const frames=snapshot.recording?unpackBrigadeFrames(snapshot.recording.frames):undefined
 if(snapshot.recording&&!frames)return null
 return {...snapshot,config:restore(snapshot.config),
  ...(snapshot.recording?{recording:{...snapshot.recording,frames,config:restore(snapshot.recording.config)}}:{})}
}
