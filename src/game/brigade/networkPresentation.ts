import {frontContacts} from './contacts'
import type {GameState} from '../../core/mechanics/mechanic1/game-types'
import type {BrigadeState} from './model'

/** Display-only interpolation of friendly moving units. Enemy observations,
 * combat, visibility, commands and persistence always use the canonical state.
 * Artillery keeps its canonical position so tap-to-fire / relocation hit targets
 * cannot silently drift away from the displayed gun. */
export class BrigadePresentation {
 private previous:BrigadeState|null=null
 private next:BrigadeState|null=null
 private arrived=0
 private duration=1200
 private convoyStarts=new Map<number,number>()
 reset():void{this.previous=null;this.next=null;this.arrived=0;this.convoyStarts.clear()}
 accept(state:BrigadeState,now=performance.now()):void{
  if(this.next&&state.tick>this.next.tick&&state.config.seed===this.next.config.seed){
   // A new snapshot can interrupt an unfinished transition. Sample its
   // current positions before replacing the endpoints. No history chain.
   this.previous=this.project(this.next,undefined,now)
   this.duration=Math.max(100,Math.min(1500,now-this.arrived))
  }else this.previous=null
  this.convoyStarts.clear()
  if(this.previous){const old=new Map(this.previous.convoys.map(c=>[c.id,c]));for(const c of state.convoys){const prior=old.get(c.id);if(prior&&prior.side===c.side&&prior.duration===c.duration&&JSON.stringify(prior.route)===JSON.stringify(c.route))this.convoyStarts.set(c.id,prior.elapsed)}}
  this.next=state;this.arrived=now
 }
 view(canonical:BrigadeState,side:'blue'|'red',now=performance.now(),sectorIndex?:number):BrigadeState{
  return this.project(canonical,side,now,sectorIndex)
 }
 private project(canonical:BrigadeState,side:'blue'|'red'|undefined,now:number,sectorIndex?:number):BrigadeState{
  if(canonical!==this.next||!this.previous||canonical.winner)return canonical
  const t=Math.max(0,Math.min(1,(now-this.arrived)/this.duration));if(t>=1)return canonical
  const previous=this.previous
  const interpolate=<T extends {x:number;y:number}>(current:T,old:T|undefined):T=>old?{...current,x:old.x+(current.x-old.x)*t,y:old.y+(current.y-old.y)*t}:current
  return {...canonical,convoys:sectorIndex!==undefined?canonical.convoys:canonical.convoys.map(c=>{const elapsed=this.convoyStarts.get(c.id);return (!side||c.side===side)&&!c.paused&&elapsed!==undefined?{...c,elapsed:elapsed+(c.elapsed-elapsed)*t}:c}),sectors:canonical.sectors.map((sector,i)=>{
   if(sectorIndex!==undefined && i!==sectorIndex)return sector
   const game=sector.game,old=previous.sectors[i]?.game;if(!old)return sector
   const columns=new Map(old.columns.map(c=>[c.id,c]))
   return {...sector,game:{...game,columns:game.columns.map(c=>(!side||c.side===side)&&columns.get(c.id)?.side===c.side?interpolate(c,columns.get(c.id)):c)}}
  })}
 }
}

/** Decide visibility from the canonical state before projecting friendly dots. */
export function presentedFrontContacts(canonical:GameState,display:GameState,side:'blue'|'red'){
 if(canonical===display)return frontContacts(canonical,side)
 const positions=new Map(display.columns.filter(c=>c.side===side).map(c=>[c.id,c]))
 return frontContacts(canonical,side).map(contact=>{const p=contact.friendly?positions.get(contact.id):undefined;return p?{...contact,x:p.x,y:p.y}:contact})
}
