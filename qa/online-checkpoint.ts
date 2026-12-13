import {createFirebaseMatchConfig} from '../src/firebase/terrainConfig'
import {initGameState} from '../src/core/mechanics/mechanic1/init'
import {deployTroops,updateGameState} from '../src/core/mechanics/mechanic1/update'
import {createGameSnapshot,hydrateGameSnapshot} from '../src/core/mechanics/mechanic1/snapshot'
import {renderGameState} from '../src/core/mechanics/mechanic1/render'
import {checkpointFirebasePayload} from '../src/firebase/checkpointPayload'
import {parseGameCheckpoint} from '../src/firebase/syncValidation'
import {beginBattleGesture,moveBattleGesture,battleCellCenter} from '../src/core/battleGesture'
import {drawBattleGesture} from '../src/ui/battleGesture'
import type {Side} from '../src/core/types'
if(location.hostname!=='terminal.local')throw Error('Local QA only')
const a=document.querySelector<HTMLCanvasElement>('#host-field')!,b=document.querySelector<HTMLCanvasElement>('#guest-field')!,status=document.querySelector('output')!
let side:Side='blue',host=initGameState(side),guest=initGameState('red'),highlight=false,received=0
function reset(){const match=createFirebaseMatchConfig('flat-v1',side,true,17);host=initGameState(side,{match});guest=initGameState(side==='blue'?'red':'blue',{match});received=0}
reset()
function order(who:Side){const base=(who==='blue'?host.blueBases:host.redBases)[0];deployTroops(host,base.x,base.y,1,base.y,who,50)}
document.querySelector('#host')!.addEventListener('click',()=>order(side))
document.querySelector('#guest')!.addEventListener('click',()=>order(guest.mySide))
document.querySelector('#swap')!.addEventListener('click',()=>{side=side==='blue'?'red':'blue';reset()})
document.querySelector('#drag')!.addEventListener('click',()=>highlight=!highlight)
setInterval(()=>{
 updateGameState(host,.05)
 if(host.tick%4===0){const payload=checkpointFirebasePayload({tick:host.tick,lastMoveKey:null,lastSideSeq:{blue:0,red:0},updatedAt:Date.now(),state:createGameSnapshot(host)},true);const parsed=parseGameCheckpoint(payload);if(!parsed||!hydrateGameSnapshot(guest,parsed.state,guest.mySide))throw Error('Checkpoint rejected');received++}
 for(const [canvas,state]of [[a,host],[b,guest]]as const){const ctx=canvas.getContext('2d')!;ctx.clearRect(0,0,300,600);renderGameState(ctx,state,300,600);if(highlight){const v={x:0,y:0,width:300,height:600,side:state.mySide},base=(state.mySide==='blue'?state.blueBases:state.redBases)[1],g=beginBattleGesture(state,1,battleCellCenter({col:base.x,row:base.y},v),v);if(g){moveBattleGesture(g,battleCellCenter({col:3,row:10},v),v);drawBattleGesture(ctx,g,v,state)}}}
 status.textContent=`Создатель: ${side}; получено обновлений: ${received}; подразделений создатель/участник: ${host.outposts.length}/${guest.outposts.length}; движущихся групп: ${host.columns.length}/${guest.columns.length}; лупа удалена.`
},50)
