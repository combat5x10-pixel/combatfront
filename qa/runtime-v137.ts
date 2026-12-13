import {bootApp} from '../src/engine/app'
import {SceneManager} from '../src/engine/sceneManager'
import {BrigadeScene} from '../src/scenes/BrigadeScene'
import type {EnemyPlanner} from '../src/game/enemy/planner'
import type {BrigadeState} from '../src/game/brigade/model'
if(location.hostname!=='terminal.local'&&location.hostname!=='localhost')throw Error('Local QA only')
const scene=new BrigadeScene(),manager=new SceneManager(await bootApp()),samples:number[]=[]
const params=new URLSearchParams(location.search),side=params.get('side')==='red'?'red':'blue',seat=params.has('seat')?{side,sector:Number(params.get('seat'))}:{side,sector:-1}
manager.register('brigade',scene)
await manager.goTo('brigade',{offline:true,nickname:'Проверка',seat,config:{count:9,seed:731,difficulty:'exam',officers:'ai'}})
const fixture=scene as unknown as {state:BrigadeState;enemyPlanner:EnemyPlanner|null}
// Exercise all local AI/controllers. The fixture never requests a paid staff review.
fixture.enemyPlanner?.dispose()
const draws:number[]=[],huds:number[]=[],internals=scene as unknown as {draw():void;updateHud():void},draw=internals.draw.bind(scene),hud=internals.updateHud.bind(scene)
internals.draw=()=>{const t=performance.now();draw();draws.push(performance.now()-t);if(draws.length>900)draws.shift()}
internals.updateHud=()=>{const t=performance.now();hud();huds.push(performance.now()-t);if(huds.length>900)huds.shift()}
const update=scene.update.bind(scene)
scene.update=dt=>{const start=performance.now();update(dt);samples.push(performance.now()-start);if(samples.length>900)samples.shift()}
const p95=(v:number[])=>{const a=[...v].sort((x,y)=>x-y);return +(a[Math.floor(a.length*.95)]??0).toFixed(2)}
setInterval(()=>{document.querySelector('output')!.textContent=JSON.stringify({seconds:Math.round(fixture.state.time),samples:samples.length,updateP95:p95(samples),drawP95:p95(draws),hudP95:p95(huds),winner:fixture.state.winner})},1000)
