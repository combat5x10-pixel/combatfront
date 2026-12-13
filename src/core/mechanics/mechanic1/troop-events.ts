import type { GameState } from './game-types'
/** Local accounting side channel; recording subscribers persist their own events. */
export type TroopEvent = {type:'transfer';fromId:string;toId:string;troops:number;sourceBefore:number}
  | {type:'loss';id:string;before:number;after:number}
const listeners = new WeakMap<GameState,(event:TroopEvent)=>void>()
const subscribers = new WeakMap<GameState,Set<(event:TroopEvent)=>void>>()
export function observeTroops(state:GameState, listener:(event:TroopEvent)=>void):void {listeners.set(state,listener)}
/** Independent recording observers must not replace logistics cohort accounting. */
export function subscribeTroopEvents(state:GameState, listener:(event:TroopEvent)=>void):()=>void {
 const set=subscribers.get(state)??new Set<(event:TroopEvent)=>void>();set.add(listener);subscribers.set(state,set)
 return ()=>{set.delete(listener)}
}
export function emitTroopEvent(state:GameState,event:TroopEvent):void {listeners.get(state)?.(event);for(const listener of subscribers.get(state)??[])listener(event)}
