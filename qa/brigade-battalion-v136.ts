import {BrigadeScene} from '../src/scenes/BrigadeScene'
import {updateGameState} from '../src/core/mechanics/mechanic1/update'
import type {BrigadeState} from '../src/game/brigade/model'
if(location.hostname!=='terminal.local'&&location.hostname!=='localhost')throw Error('Local QA only')
const side=new URLSearchParams(location.search).get('side')==='red'?'red':'blue',scene=new BrigadeScene(),sector=6
await scene.mount({app:{showDom(){},app:{ticker:{start(){},stop(){}}}},manager:{goTo(){location.reload()}},stage:{}} as any,{offline:true,nickname:'QA',seat:{side,sector},config:{count:9,seed:42,difficulty:'basic',officers:'people'}})
const fixture=scene as unknown as {state:BrigadeState;noticeUntil:number;message(s:string):void;updateHud():void;draw():void},s=fixture.state,g=s.sectors[sector].game
const enemy=side==='blue'?'red':'blue',x=enemy==='red'?.97:.57,y=(sector+.5)/9
s.reserve[enemy].fill(0);s.convoys=[{id:++s.sequence,side:enemy,from:sector,to:sector,amount:120,kind:'reinforce',elapsed:0,duration:1,route:[{x,y},{x,y}]}]
if(new URLSearchParams(location.search).get('notice')!=='off'){fixture.message('Приказ комбрига: прикрыть артиллерию и удержать район обороны.');fixture.noticeUntil=Number.POSITIVE_INFINITY}fixture.updateHud()
const output=document.createElement('output');output.id='qa-artillery-state';document.body.append(output)
setInterval(()=>{updateGameState(g,.05,{baseRegeneration:false});fixture.updateHud();fixture.draw();const gun=side==='blue'?g.blueArt:g.redArt;output.textContent=JSON.stringify({side,sector,x:gun.x,y:gun.y,targetX:gun.targetX,targetY:gun.targetY,moving:gun.moving,projectiles:g.projectiles.length});},50)
