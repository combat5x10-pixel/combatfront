import {getMapDefinition} from '../../core/maps/catalog'
import type {GameState} from '../../core/mechanics/mechanic1/game-types'
import type {PlayerAction,Side} from '../../core/types'
import type {MapId} from '../../core/maps/types'

/** Observation only. Never used to choose an action or grade a trial.
 * Frames are actual engine samples, not a reconstructed simulation. */
export type VisualUnit=[id:string,side:Side,kind:'base'|'unit'|'gun',x:number,y:number,value:number]
export interface VisualOutcome {winner:'blue'|'red'|'draw';reason:string;seconds:number}
export interface VisualFrame {tick:number;seconds:number;units:VisualUnit[];strength?:{blue:number;red:number};casualties?:{blue:number;red:number};paths?:Record<string,Array<[number,number]>>;guns?:Array<{side:Side;cause:string|null}>;shells?:Array<{id:string;side:Side;x:number;y:number;tx:number;ty:number}>}
export interface VisualOrder {tick:number;seconds:number;side:Side;type:string;from:[number,number];to:[number,number];percent?:number}
export interface AcademyVisualTrace {
 outcome?:VisualOutcome;sampleSeconds?:number
 terrain?:string;mapRevision?:number;rulesRevision?:number;intent?:{side:Side;from:[number,number];to:[number,number]};format:'academy-visual-v1';mapId:MapId;seed:number;fromSeconds:number;toSeconds:number
 frames:VisualFrame[];orders:VisualOrder[];lastFrameTick:number;complete:boolean
 /** Assigned atomically when chunks enter the account-owned archive. */
 ref?:string;chunks:number;frameCount:number;orderCount:number
}
const round=(n:number)=>Math.round(n*100)/100
export function createVisualTrace(game:GameState):AcademyVisualTrace{
 const terrain=getMapDefinition(game.match.mapId).cells.map(c=>{const l=c.layers;return !l.passable?'0':l.water!=='none'?'1':l.structures!=='none'?'2':l.vegetation==='forest'?'3':l.road!=='none'?'4':'5'}).join('')
 const trace:AcademyVisualTrace={sampleSeconds:.25,terrain,mapRevision:game.match.mapRevision,rulesRevision:game.match.rulesRevision,format:'academy-visual-v1',mapId:game.match.mapId,seed:game.match.seed,fromSeconds:round(game.time),toSeconds:round(game.time),frames:[],orders:[],lastFrameTick:-1,complete:false,chunks:0,frameCount:0,orderCount:0}
 captureVisualFrame(trace,game,true);return trace
}
export function captureVisualFrame(trace:AcademyVisualTrace,game:GameState,force=false):void{
 trace.toSeconds=round(game.time)
 if(!force&&(game.tick===trace.lastFrameTick||game.tick%Math.round((trace.sampleSeconds??1)*20)!==0))return
 const unit=(p:{id:string;side:Side;x:number;y:number;troops:number},kind:'base'|'unit'):VisualUnit=>[p.id,p.side,kind,round(p.x),round(p.y),round(p.troops)]
 const strength={blue:0,red:0}
 for(const p of [...game.blueBases,...game.redBases,...game.outposts,...game.columns.filter(p=>!p.arrived)])strength[p.side]+=Math.max(0,p.troops)
 const frame:VisualFrame={strength:{blue:Math.floor(strength.blue+1e-7),red:Math.floor(strength.red+1e-7)},casualties:{...game.stats.casualties},tick:game.tick,seconds:round(game.time),paths:Object.fromEntries(game.columns.filter(c=>!c.arrived).map(c=>[c.id,c.path.slice(0,c.pathIndex).map(p=>[p.col,p.row])])),guns:[game.blueArt,game.redArt].map(g=>({side:g.side,cause:g.neutralizedBy})),shells:game.projectiles.filter(p=>!p.arrived).map(p=>({id:p.id,side:p.side,x:round(p.x),y:round(p.y),tx:p.tx,ty:p.ty})),units:[
  ...game.blueBases.map(p=>unit(p,'base')),...game.redBases.map(p=>unit(p,'base')),
  ...game.outposts.filter(p=>p.troops>0).map(p=>unit(p,'unit')),
  ...game.columns.filter(p=>!p.arrived&&p.troops>0).map(p=>unit(p,'unit')),
  ...[game.blueArt,game.redArt].map((p):VisualUnit=>[p.id,p.side,'gun',round(p.x),round(p.y),round(p.hp)]),
 ]}
 if(trace.frames.at(-1)?.tick===game.tick)trace.frames[trace.frames.length-1]=frame
 else {trace.frames.push(frame);trace.frameCount++}
 trace.lastFrameTick=game.tick
 if(game.phase==='ended'&&game.winner&&game.endReason)trace.outcome={winner:game.winner,reason:game.endReason,seconds:round(game.time)}
}
export function captureVisualOrders(trace:AcademyVisualTrace,game:GameState,side:Side,actions:PlayerAction[]):void{
 for(const action of actions){
  const p=action.payload,gun=side==='blue'?game.blueArt:game.redArt
  const source=action.type==='upgrade'?game.outposts.find(u=>u.id===p.outpostId):undefined
  const from:[number,number]=[Number(p.fromX??source?.x??gun.x),Number(p.fromY??source?.y??gun.y)]
  const to:[number,number]=[Number(p.toX??source?.x??from[0]),Number(p.toY??source?.y??from[1])]
  if(![...from,...to].every(Number.isFinite))continue
  trace.orders.push({tick:game.tick,seconds:round(game.time),side,type:action.type,from:from.map(round) as [number,number],to:to.map(round) as [number,number],...(typeof p.percentage==='number'?{percent:p.percentage}:{})});trace.orderCount++
 }
}
export function finishVisualTrace(trace:AcademyVisualTrace,game:GameState):AcademyVisualTrace{captureVisualFrame(trace,game,true);trace.complete=true;return trace}
