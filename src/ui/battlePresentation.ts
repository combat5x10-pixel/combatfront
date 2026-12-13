import type {GameState,Side} from '../core/mechanics/mechanic1/game-types'

/** One fixed step of history. Never use these points for visibility or orders. */
export class BattlePresentation {
  private prior = new Map<string,{x:number;y:number}>()
  private painted = new Map<string,{x:number;y:number}>()
  private game?: GameState
  private side?: Side

  reset():void {
    this.prior.clear()
    this.painted.clear()
    this.game=undefined
  }

  beforeStep(game:GameState,side:Side):void {
    this.game=game
    this.side=side
    this.prior.clear()
    for(const c of game.columns) {
      if(c.side===side && !c.arrived && c.troops>0)this.prior.set(c.id,{x:c.x,y:c.y})
    }
  }

  positions(game:GameState,side:Side,fraction:number) {
    if(game!==this.game || game.winner || side!==this.side || fraction>=1 || !this.prior.size)return
    const t=Math.max(0,fraction)
    this.painted.clear()
    for(const c of game.columns) {
      if(c.side!==side || c.arrived || c.troops<=0)continue
      const old=this.prior.get(c.id)
      if(!old)continue
      const dx=c.x-old.x,dy=c.y-old.y
      // Snap discontinuities rather than drawing a route across unrelated cells.
      if((dx===0 && dy===0) || dx*dx+dy*dy>.25)continue
      this.painted.set(c.id,{x:old.x+dx*t,y:old.y+dy*t})
    }
    return this.painted
  }
}

/** Limit native gesture suppression to the map. Chats and dialogs are siblings. */
export function protectBattleCanvas(canvas:HTMLCanvasElement,signal:AbortSignal):void {
  const prevent=(event:Event)=>event.preventDefault()
  for(const name of ['selectstart','dragstart','contextmenu','pointerdown']){
    canvas.addEventListener(name,prevent,{signal,passive:false})
  }
}
