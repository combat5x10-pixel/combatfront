import { mechanic1 } from '@core/mechanics/mechanic1'
import { updateGameState } from '@core/mechanics/mechanic1/update'
import { renderGameState } from '@core/mechanics/mechanic1/render'
import { hydrateGameSnapshot } from '@core/mechanics/mechanic1/snapshot'
import { MISSIONS, type MissionId } from './catalog'
import { setupScenario } from './scenarios'

/** Local campaign only. Online rules and snapshots retain their normal defaults. */
export const campaignMechanic = {
  ...mechanic1,
  topBarH: 156,
  engineSize: { w: 540, h: 1236 },
  worldToGrid: (wx: number, wy: number, cw: number, ch: number, side: Parameters<typeof mechanic1.worldToGrid>[4]) => mechanic1.worldToGrid(wx, wy - 48, cw, ch - 48, side),
  init: (...args: Parameters<typeof mechanic1.init>) => {
    const state = mechanic1.init(...args)
    state.redBases = []
    state.blueArt.hp = state.redArt.hp = 0
    state.blueArt.visible = state.redArt.visible = false
    state.troopPercent = 25
    return state
  },
  update: (state: Parameters<typeof updateGameState>[0], dt: number) => updateGameState(state, dt, { baseRegeneration: false, artilleryObjective: false }),
  render: (...[ctx, state, w, h, options]: Parameters<typeof mechanic1.render>) => renderGameState(ctx, state, w, h, { ...options, artillery: false }),
  getWinner: () => null,
  hydrateSnapshot: (state: Parameters<typeof hydrateGameSnapshot>[0], value: unknown, side: Parameters<typeof hydrateGameSnapshot>[2]) => hydrateGameSnapshot(state, value, side, true),
}

export function createCampaignMechanic(id:MissionId) {
  if(id==='01')return campaignMechanic
  const definition=MISSIONS[id]
  return {...campaignMechanic,
    init:(...args:Parameters<typeof mechanic1.init>)=>{const state=mechanic1.init(...args);setupScenario(state,id);return state},
    update:(state:Parameters<typeof updateGameState>[0],dt:number)=>{
      updateGameState(state,dt,{baseRegeneration:id==='08',artilleryObjective:false})
      if(!definition.redArt)state.redArt.visible=false
    },
    render:(...[ctx,state,w,h,options]:Parameters<typeof mechanic1.render>)=>renderGameState(ctx,state,w,h,{...options,artillery:definition.blueArt}),
  }
}
