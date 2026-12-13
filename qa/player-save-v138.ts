import {bootApp} from '../src/engine/app'
import {SceneManager} from '../src/engine/sceneManager'
import {GameScene} from '../src/scenes/GameScene'
import {auth} from '../src/firebase/config'
import {createPlayerChampionship,playerGameState,verifyPlayerSlice,stepAcademyPlayer} from '../src/game/academy/player-runtime'
import {tournamentFixtures} from '../src/game/academy/benchmarks'
import {enemyDefaults} from '../src/core/enemy-ai'
if(location.hostname!=='terminal.local')throw Error('Local QA only')
// Local synthetic battle. The real client and scene use an explicit fake API;
// no live account, production request or player result is touched.
;(auth as any).currentUser={uid:'qa-save',getIdToken:async()=>'local-test'}
let available=false,calls=0
const run=createPlayerChampionship('qa-'+Date.now(),'qa',tournamentFixtures(1592478308,4)[77],enemyDefaults('exam'),0),server=structuredClone(run)
for(let i=0;i<600;i++)stepAcademyPlayer(run)
globalThis.fetch=async(path:any,init:any)=>{
 if(!String(path).endsWith('/api/brigade/academy'))throw Error('External requests disabled in QA')
 const body=JSON.parse(init.body);if(body.action!=='player-step')throw Error('Unexpected QA request')
 calls++
 if(!available)return Response.json({error:'Профиль Академии достиг предела активных материалов.'},{status:413})
 verifyPlayerSlice(server,body.commands,body.tick,Infinity)
 return Response.json({tick:playerGameState(server).tick,ackSeq:server.ackSeq,status:server.status,result:server.result})
}
document.getElementById('auth-gate')?.remove()
const scene=new GameScene(),manager=new SceneManager(await bootApp())
manager.register('game',scene)
await manager.goTo('game',{roomCode:run.id,side:run.side,offline:true,isHost:true,trainingDifficulty:'exam',config:playerGameState(run).match,academyPlayer:run})
const client=(scene as any).academyPlay;client.confirmedTick=0
const panel=document.createElement('aside');panel.style.cssText='position:fixed;bottom:0;left:0;z-index:999999;background:#10282c;color:white;font:11px monospace;padding:3px'
const button=document.createElement('button');button.textContent='Восстановить сохранение (QA)';button.onclick=()=>{available=true}
const output=document.createElement('output');panel.append(button,output);document.body.append(panel)
setInterval(()=>{output.textContent=JSON.stringify({requests:calls,tick:client.game.tick,confirmedTick:client.confirmedTick,pending:client.pending.length,error:client.error,available})},200)
