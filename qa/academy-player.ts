if(location.hostname!=='terminal.local')throw Error('Local QA fixture only')
// terminal.local is HTTP; production HTTPS supplies randomUUID natively.
crypto.randomUUID??=()=> '10000000-1000-4000-8000-100000000000'.replace(/[018]/g,c=>(Number(c)^crypto.getRandomValues(new Uint8Array(1))[0]&15>>Number(c)/4).toString(16)) as `${string}-${string}-${string}-${string}-${string}`
import {bootApp} from '../src/engine/app'
import {SceneManager} from '../src/engine/sceneManager'
import {GameScene} from '../src/scenes/GameScene'
import {AcademyScene} from '../src/scenes/AcademyScene'
import {emptyAcademy,operationalAcademy,ACADEMY_RULES,COMMANDERS} from '../src/game/academy/domain'
import {createTournament,tournamentFixtures} from '../src/game/academy/benchmarks'
import {createPlayerLesson,createPlayerChampionship,playerGameState,applyAcademyPlayerAction,verifyPlayerSlice} from '../src/game/academy/player-runtime'
import {AcademyPlayerClient} from '../src/game/academy/player-client'
import {defaultTactic,validateTactic} from '../src/game/tactics/domain'
import {enemyDefaults} from '../src/core/enemy-ai'
document.getElementById('auth-gate')?.remove()
const app=await bootApp(),manager=new SceneManager(app),state=emptyAcademy(),academy=new AcademyScene(),game=new GameScene()
state.tournaments=[createTournament('exam',99,4)]
// Explicit local account/transport doubles. No authenticated data or network mutation.
let server:any
AcademyPlayerClient.prototype.issue=function(action){if(!applyAcademyPlayerAction(this.run,action))return false;this.pending.push({seq:this.confirmedSeq+this.pending.length+1,tick:this.game.tick,action:structuredClone(action)});this.persist();banner.textContent='QA · приказ принят: '+action.type;return true}
AcademyPlayerClient.prototype.sync=async function(){verifyPlayerSlice(server,structuredClone(this.pending),this.game.tick,Infinity);this.confirmedTick=playerGameState(server).tick;this.confirmedSeq=server.ackSeq;this.pending=this.pending.filter(c=>c.seq>this.confirmedSeq);this.result=server.result;this.persist()}
const plans=COMMANDERS.flatMap(c=>(['battalion','brigade'] as const).map(mode=>defaultTactic(c.id,mode)))
// Synthetic UI proof only: the general plan stays assigned, while this local
// map-specific version exercises the card/selector path without account data.
const vectorPlan=defaultTactic('friendly:7','battalion','flat-v1',2)
Object.assign(vectorPlan,{id:'qa-vector-flat-v2',version:2,name:'QA · контрбатарейная схема Вектора',intent:'Синтетическая проверка отображения схемы для Равнины; не результат обучения игрока.',source:'review',verification:{candidateId:'qa-vector-applied',accepted:true,at:2,rulesVersion:ACADEMY_RULES,scope:'battalion'}})
plans.push(vectorPlan)
const candidates:any[]=[
 {id:'qa-vector-applied',commander:'friendly:7',mode:'battalion',mapId:'flat-v1',status:'applied',baseVersion:1,appliedVersion:2,candidateName:vectorPlan.name,pairs:8,totalPairs:8,reason:'QA · синтетическое назначение для проверки интерфейса. Реальный бой и улучшение игроку не приписываются.',scope:'battalion',createdAt:1,updatedAt:2},
 {id:'qa-vector-testing',commander:'friendly:7',mode:'battalion',mapId:'valley-v1',status:'testing',baseVersion:1,candidateName:'QA · проверка Вектора в Долине',pairs:2,totalPairs:8,reason:'QA · незавершённая проверка, вычисления не запускаются.',scope:'battalion',createdAt:1,updatedAt:2},
 {id:'qa-vector-brigade',commander:'friendly:7',mode:'brigade',mapId:'any',status:'queued',baseVersion:1,candidateName:'QA · отдельная проверка района обороны',pairs:0,totalPairs:8,reason:'QA · ожидающее предложение в режиме Комбрига.',scope:'brigade_sector',createdAt:1,updatedAt:2},
 {id:'qa-enemy-testing',commander:'enemy:4',mode:'battalion',mapId:'any',status:'testing',baseVersion:1,candidateName:'QA · проверка другого комбата',pairs:1,totalPairs:8,reason:'QA · отдельная незавершённая проверка.',scope:'battalion',createdAt:1,updatedAt:2},
]
const fixtureTasks=[{taskId:'qa-task',commanderId:'enemy:4',sourceInstitution:'staff',sourceMode:'battalion',status:'testing',objective:'QA · проверить изменение схемы',requiredAction:'Сопоставить прежнюю и предложенную схему в одинаковых условиях.',successCriterion:'Подтвердить исполнение и отсутствие ухудшения контрольных показателей.',createdAt:1,updatedAt:2}]
state.playerTrainingEvidence=[{id:'qa-own',at:1,mode:'battalion',title:'QA · собственный бой',outcome:'defeat',difficulty:'exam',observations:[],facts:['Иллюстрация сохранённого наблюдения, не результат игрока.'],reportId:'qa-report',reportSource:'enemy-reports'}]
;(academy as any).loadDevelopment=async()=>{(academy as any).development={available:true,tasks:fixtureTasks.filter(t=>t.commanderId===(academy as any).commander),next:null};(academy as any).render()}
;(academy as any).refresh=async()=>{
 const scene=academy as any,operational=operationalAcademy(state);operational.tacticalPlans=plans
 const tacticalPending=[...new Set(candidates.filter(c=>['queued','testing','verified'].includes(c.status)).map(c=>c.commander+'/'+c.mode))].map(key=>{const [commander,mode]=key.split('/');return {commander,mode,count:candidates.filter(c=>c.commander===commander&&c.mode===mode&&['queued','testing','verified'].includes(c.status)).length}})
 scene.academy={state,operational,rulesVersion:ACADEMY_RULES,tacticalPending}
 scene.data={plans:plans.filter(p=>p.commander===scene.commander&&p.mode===scene.mode),history:[{actor:'QA · глава Академии',at:1,title:'Пример сохранённого разбора',text:'Это изолированные тестовые данные. Состояние игры не изменяется.'}],next:null,pending:[],candidates:candidates.filter(c=>c.commander===scene.commander&&c.mode===scene.mode)}
 scene.choose();scene.render();if(scene.tab==='dossier')await scene.loadDevelopment()
}
;(academy as any).submit=async(action:string,extra:any={})=>{
 const scene=academy as any
 try{if(action==='verify'){validateTactic(extra.plan);candidates.unshift({id:'qa-candidate',commander:scene.commander,mode:scene.mode,mapId:extra.plan.mapId,status:'testing',baseVersion:extra.expected,candidateName:extra.plan.name,pairs:2,totalPairs:8,reason:'QA · пример сохранённой незавершённой проверки. Симуляции не запускаются.',createdAt:1,updatedAt:2});scene.dirty=false;scene.editing=false;scene.tab='dossier';scene.status='QA · предложение отображено в результатах.'}
 else if(action==='save'){validateTactic(extra.plan);scene.status='QA · пример ручного назначения. Сервер не изменён.'}
 else scene.status='QA · действие показано локально, сеть отключена.'
 await scene.refresh()}catch(e){scene.status=(e as Error).message;scene.render()}
}
;(academy as any).openCandidateEvidence=async()=>{banner.textContent='QA · пример карточки; запись испытания не загружалась с сервера'}
;(academy as any).training=async()=>{banner.textContent='QA · учебный бой не запускается из этой проверки'}
document.addEventListener('click',e=>{if((e.target as HTMLElement).closest('[data-head-chat],[data-development-report],[data-report],[data-tournament]')){e.preventDefault();e.stopImmediatePropagation();banner.textContent='QA · переход к переписке/отчёту: сетевые запросы отключены'}},true)
;(academy as any).play=async(mode='championship',kind?:any)=>{
 const selected=kind??(academy as any).practiceKind
 const run=mode==='lesson'?createPlayerLesson('qa-lesson-'+Date.now(),selected,4,'enemy:4',enemyDefaults('exam'),Date.now()):createPlayerChampionship('qa-match-'+Date.now(),'qa',tournamentFixtures(99,4)[0],enemyDefaults('exam'),Date.now())
 server=structuredClone(run);await manager.goTo('game',{roomCode:run.id,side:run.side,offline:true,isHost:true,trainingDifficulty:'exam',config:playerGameState(run).match,academyPlayer:run})
}
manager.register('academy',academy);manager.register('game',game)
const banner=document.createElement('div');banner.textContent='QA · тестовые данные · локальная проверка';banner.style.cssText='position:fixed;top:0;right:0;z-index:99999;background:#283b32;color:#fff;font:10px system-ui;padding:2px;pointer-events:none';document.body.append(banner)
app.gameCanvas.addEventListener('pointerdown',e=>{banner.textContent=`QA · начало жеста ${Math.round(e.clientX)},${Math.round(e.clientY)}`})
await manager.goTo('academy',{commander:'friendly:7'})
