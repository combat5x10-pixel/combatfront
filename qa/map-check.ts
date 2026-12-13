import {bootApp} from '../src/engine/app'
import {SceneManager} from '../src/engine/sceneManager'
import {BrigadeScene} from '../src/scenes/BrigadeScene'
import {EnemyPlanner} from '../src/game/enemy/planner'
if(location.hostname!=='terminal.local')throw Error('Local QA only')
EnemyPlanner.prototype.brigade=function(){}
document.getElementById('auth-gate')?.remove()
const app=await bootApp(),manager=new SceneManager(app),scene=new BrigadeScene()
manager.register('brigade',scene)
await manager.goTo('brigade',{offline:true,nickname:'QA',config:{count:9,seed:105,difficulty:'exam',officers:'ai',worldLayout:2}})
const status=document.createElement('output');status.style.cssText='position:fixed;bottom:0;left:0;z-index:99999;background:black;color:white;font:12px sans-serif;pointer-events:none';document.body.append(status)
let timings:number[]=[];const update=scene.update.bind(scene);scene.update=dt=>{const start=performance.now();try{update(dt)}finally{timings.push(performance.now()-start);if(timings.length>100)timings.shift()}}
let errors:string[]=[];window.addEventListener('error',e=>errors.push(e.message))
setInterval(()=>{const s=scene as any,c=s.canvas,r=c?.getBoundingClientRect();status.textContent=JSON.stringify({time:s.state?.time.toFixed(1),view:s.view,css:r&&[Math.round(r.width),Math.round(r.height)],buffer:c&&[c.width,c.height],ms:Math.round(Math.max(0,...timings)),errors})},500)

window.addEventListener('message',async event=>{
 if(event.origin!==location.origin||event.data!=='qa-transitions')return
 const s=scene as any,failures:string[]=[]
 for(let i=0;i<36;i++){
  s.openView(i%2?'front':'sector',Math.floor(i/2)%9)
  await new Promise(requestAnimationFrame)
  const r=s.canvas.getBoundingClientRect(),dpr=Math.min(devicePixelRatio||1,1.5)
  if(Math.abs(s.canvas.width-r.width*dpr)>1||Math.abs(s.canvas.height-r.height*dpr)>1)failures.push('bitmap '+i)
  if(s.pointers.size||s.press||s.pinch)failures.push('gesture '+i)
  if(s.view==='sector'&&Math.abs(r.height/r.width-2)>.01)failures.push('ratio '+i)
 }
 errors.push(...failures);const result=document.createElement('p');result.style.cssText='position:fixed;top:60px;left:0;z-index:99999;background:#102a1c;color:white;font:14px sans-serif';result.textContent='36 переходов: '+(failures.length?JSON.stringify(failures):'успешно');document.body.append(result)
})
