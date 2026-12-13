if(location.hostname!=='terminal.local')throw Error('Local QA only')
import {bootApp} from '../src/engine/app'
import {SceneManager} from '../src/engine/sceneManager'
import {AcademyScene} from '../src/scenes/AcademyScene'
import {defaultTactic,validateTactic} from '../src/game/tactics/domain'
import {emptyAcademy,operationalAcademy,ACADEMY_RULES,type TrialMetric,type Verification} from '../src/game/academy/domain'
import {enemyDefaults} from '../src/core/enemy-ai'
import {startVerification} from '../src/game/academy/training'
import {createTournament} from '../src/game/academy/benchmarks'
if(!crypto.randomUUID)crypto.randomUUID=()=>('00000000-0000-4000-8000-'+Math.random().toString(16).slice(2).padEnd(12,'0').slice(0,12)) as `${string}-${string}-${string}-${string}-${string}`
document.getElementById('auth-gate')?.remove()
const app=await bootApp(),manager=new SceneManager(app),scene:any=new AcademyScene(),state=emptyAcademy(),history:any[]=[],plans:any[]=[]
state.tournaments=[createTournament('exam',99,4)]
// Synthetic local fixture for mobile QA only. Never written to an account or
// represented as the result of a real commander or championship battle.
const qaAt=Date.UTC(2026,9,30,10),qaCommander='enemy:4' as const
const qaMetric=(score:number,gunLost=0):TrialMetric=>({score,losses:12,gunHp:gunLost?0:9,actions:5,errors:0,won:gunLost?0:1,defeats:gunLost?1:0,gunLost,scenarios:1})
const qaProof:Verification={rulesVersion:ACADEMY_RULES,suiteVersion:4,pairs:20,training:{before:qaMetric(90),after:qaMetric(70,1)},holdout:{before:qaMetric(90),after:qaMetric(70,1)},improvement:-20,accepted:false,reason:'QA · Пробный вариант оставил орудие без прикрытия. Он не принят; назначенное поведение сохранено.',durationMs:0,seeds:[101],target:{kind:'flank',label:'Защита тыла · демонстрация',unit:'баллы'}}
const qaPending=startVerification(enemyDefaults('exam'),{...enemyDefaults('exam'),rearDefense:100},'exam','flank',101)
qaPending.rows=[{holdout:false,before:qaMetric(90),after:qaMetric(92)}]
state.lessons=[
 {id:'qa-pending-task',kind:'flank',summary:'QA · Иллюстрация внутренней отработки',source:{type:'chat',id:'qa-only',commander:qaCommander,mode:'brigade'},evidenceIds:[],at:qaAt,status:'candidate',rulesVersion:ACADEMY_RULES,verifiedBy:[],assignment:{issuer:'staff',objective:'Перехватить обходящую группу',requiredAction:'При обнаружении прорыва вернуть ближайший отряд и прикрыть путь к орудию, сохраняя заслон на фронте.',successCriterion:'В одинаковых контрольных атаках сократить время врага в тылу без роста поражений и потерь орудия.',assignedAt:qaAt}},
 {id:'qa-rejected-task',kind:'flank',summary:'QA · Иллюстрация отклонённого варианта',source:{type:'chat',id:'qa-only',commander:qaCommander},evidenceIds:[],at:qaAt-60000,status:'rejected',rulesVersion:ACADEMY_RULES,verifiedBy:[],assignment:{issuer:'academy',objective:'Сохранить прикрытие при атаке',requiredAction:'Оставить достаточный заслон на подходах к орудию.',successCriterion:'Потери орудия не должны расти.',assignedAt:qaAt-60000}},
]
state.jobs=[
 {id:'qa-pending-job',commander:qaCommander,difficulty:'exam',lessonId:'qa-pending-task',state:'pending',at:qaAt,leaseUntil:0,checkpoint:qaPending},
 {id:'qa-rejected-job',commander:qaCommander,difficulty:'exam',lessonId:'qa-rejected-task',state:'done',at:qaAt-60000,finishedAt:qaAt-30000,leaseUntil:0,checkpoint:{...structuredClone(qaPending),result:qaProof}},
]
history.push({commander:qaCommander,mode:'battalion',at:qaAt,actor:'Локальная демонстрация · QA',text:'Показаны вымышленные задания для проверки интерфейса. Это не результаты игрока и не подтверждение улучшения комбата.'})
scene.refresh=async()=>{scene.data={plans:plans.filter(p=>p.commander===scene.commander&&p.mode===scene.mode),history:history.filter(h=>h.commander===scene.commander&&h.mode===scene.mode),next:null,pending:[]};scene.academy={state,operational:operationalAcademy(state),rulesVersion:ACADEMY_RULES};scene.choose();scene.render()}
scene.submit=async(action:string,extra:any)=>{if(action==='save'){const p=validateTactic(extra.plan);p.version++;p.id=crypto.randomUUID();p.createdAt=Date.now();plans.splice(0,plans.length,...plans.filter(q=>!(q.commander===p.commander&&q.mode===p.mode&&q.mapId===p.mapId)),structuredClone(p));history.unshift({commander:p.commander,mode:p.mode,at:Date.now(),actor:scene.mode==='brigade'?'Глава Генштаба':'Глава Академии',text:'Назначена редакция '+p.version,plan:structuredClone(p)});scene.status='QA: редакция сохранена локально'}else if(action==='chat'){history.unshift({commander:scene.commander,mode:scene.mode,at:Date.now(),actor:'Глава Академии · QA',text:'Разберём смену направления после остановки продвижения.',proposal:defaultTactic(scene.commander,scene.mode)})}await scene.refresh()}
manager.register('academy',scene)
await manager.goTo('academy')
