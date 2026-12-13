import test from 'node:test'
import assert from 'node:assert/strict'
import {ACADEMY_RULES,emptyAcademy,proposeLesson,commanderName,currentBehavior,operationalAcademy,academyTuning,tuningFingerprint,type Verification,type TrialMetric,type AcademyState,type BehaviorVersion} from '../src/game/academy/domain'
import {startVerification} from '../src/game/academy/training'
import {enemyDefaults,ENEMY_FIELDS} from '../src/core/enemy-ai'
import {academyProgressOverview,academyLessonSummary,lessonProgress,championshipMatchSummary} from '../src/game/academy/progress'
import {championshipTable} from '../src/game/academy/championship'
import {createTournament,tournamentFixtures} from '../src/game/academy/benchmarks'
import {academyChampionshipMarkup} from '../src/ui/academyChampionship'
import {LegacyAcademyScene as AcademyScene} from '../src/scenes/LegacyAcademyScene'
import {getMapDefinition} from '../src/core/maps/catalog'

const metric=(score:number,scenarios=8):TrialMetric=>({score,losses:10,gunHp:9,actions:2,errors:0,won:0,defeats:0,gunLost:0,scenarios})
const verification=(accepted=true,rulesVersion=ACADEMY_RULES):Verification=>({defenseRules:2,rulesVersion,suiteVersion:2,pairs:20,training:{before:metric(55,12),after:metric(65,12)},holdout:{before:metric(50),after:metric(60)},improvement:20,accepted,reason:accepted?'Проверка пройдена':'Улучшение не подтверждено',durationMs:1,seeds:[]})
const lesson=(state:AcademyState)=>proposeLesson(state,{id:'raw-lesson-id',kind:'rear',summary:'Сохранять резерв у артиллерии',source:{type:'battle',id:'br-PRIVATE-CODE',commander:'enemy:4'},evidenceIds:[],at:1800000000000})
const version=(lessonId:string,proof=verification(),index=1):BehaviorVersion=>({version:index,lessonIds:[lessonId],rulesVersion:proof.rulesVersion,baseline:'baseline',patch:{rearDefense:50},verification:proof,at:1800000000000})
const job=(lessonId:string)=>({id:'private-job',commander:'enemy:4' as const,difficulty:'exam' as const,lessonId,state:'running' as const,at:1,leaseUntil:1,checkpoint:startVerification({...enemyDefaults('exam'),rearDefense:80},{...enemyDefaults('exam'),rearDefense:100},'exam','rear',17)})

test('progress distinguishes simulations and obsolete proofs from confirmed current behavior',()=>{
 const state=emptyAcademy(),l=lesson(state)
 state.simulations=479;state.cycles=9;state.commanders['enemy:4'].versions.exam=[version(l.id,verification(true,'old-rules'))]
 const pending=job(l.id);pending.checkpoint.rows=Array.from({length:3},()=>({holdout:false,before:metric(50,1),after:metric(60,1)}));state.jobs=[pending]
 const overview=academyProgressOverview(state)
 assert.equal(overview.confirmed,0);assert.equal(overview.trainedCommanders,0);assert.equal(overview.pending,1);assert.equal(overview.pairs,3);assert.equal(overview.historical,1)
 const page=new AcademyScene() as any,html=page.overviewMarkup(state)
 assert.match(html,/Подтверждённых улучшений на нынешних правилах пока нет/);assert.match(html,/3 из 22 пар/);assert.match(html,/data-progress-lesson=/);assert.match(html,/data-choose-commander/)
 assert.doesNotMatch(html,/479.*усво|9.*усво/)
})

test('overview follows the scheduler focus instead of the oldest partial trial and ignores completed focus',()=>{
 const state=emptyAcademy(),l=lesson(state),older={...job(l.id),id:'older-partial',commander:'friendly:0' as const,state:'pending' as const},focused={...job(l.id),id:'focused-proof',state:'pending' as const}
 older.checkpoint.rows=Array.from({length:6},()=>({holdout:false,before:metric(50,1),after:metric(60,1)}))
 focused.checkpoint.rows=[{holdout:false,before:metric(50,1),after:metric(60,1)}]
 state.jobs=[older,focused]
 state.scheduling={sequence:2,lastServed:{'friendly:0':1,'enemy:4':2},focus:{jobId:focused.id,slices:3}}
 let overview=academyProgressOverview(state,'exam',100)
 assert.equal(overview.currentJob,focused)
 assert.equal(overview.pairs,1)
 assert.equal(overview.pending,2)
 state.jobs[1].state='done'
 overview=academyProgressOverview(state,'exam',100)
 assert.equal(overview.currentJob,older)
 assert.equal(overview.pairs,6)
 assert.equal(overview.pending,1)
})

test('overview shows a live claim before queued work and follows scheduling once that lease expires',()=>{
 const state=emptyAcademy(),l=lesson(state),running={...job(l.id),id:'claimed-proof',leaseUntil:500},queued={...job(l.id),id:'next-proof',commander:'friendly:0' as const,state:'pending' as const}
 state.jobs=[queued,running]
 state.scheduling={sequence:2,lastServed:{'friendly:0':1,'enemy:4':2},focus:{jobId:queued.id,slices:2}}
 assert.equal(academyProgressOverview(state,'exam',100).currentJob,running,'a future lease belongs to the active worker')
 assert.equal(academyProgressOverview(state,'exam',500).currentJob,running,'the server regards the exact lease deadline as occupied')
 assert.equal(academyProgressOverview(state,'exam',501).currentJob,queued,'expired running state cannot mask the scheduler focus')
 state.jobs[0].state='done'
 assert.equal(academyProgressOverview(state,'exam',501).currentJob,running,'the expired claim can be resumed when it is the remaining work')
})

test('overview follows prepaid work at the daily ceiling and retains the waiting focus when all work pauses',()=>{
 const state=emptyAcademy(),l=lesson(state),focused={...job(l.id),id:'waiting-focus',state:'pending' as const},prepaid={...job(l.id),id:'prepaid-proof',commander:'friendly:0' as const,state:'pending' as const}
 state.jobs=[focused,prepaid]
 state.scheduling={sequence:2,lastServed:{'friendly:0':1,'enemy:4':2},focus:{jobId:focused.id,slices:2}}
 state.computeBudget={day:0,used:320}
 prepaid.checkpoint.workCredits=1
 assert.equal(academyProgressOverview(state,'exam',100).currentJob,prepaid,'available prepaid work takes precedence over unfunded focus')
 prepaid.checkpoint.workCredits=0
 assert.equal(academyProgressOverview(state,'exam',100).currentJob,focused,'a paused queue still has a useful next-task display')
 assert.equal(academyProgressOverview(state,'exam',86400100).currentJob,focused,'the next day restores the scheduler focus')
})

test('revalidated lesson shows its current own proof after an older rules version',()=>{
 const state=emptyAcademy(),l=lesson(state),before=version(l.id,verification(true,'old-rules')),current=version(l.id,verification(),2)
 state.commanders['enemy:4'].versions.exam=[before,current]
 const progress=lessonProgress(state,l,'enemy:4','exam')
 assert.equal(progress.state,'confirmed');assert.equal(progress.verification,current.verification);assert.equal(progress.verification?.holdout.after.score,60)
 assert.equal(lessonProgress(state,l,'enemy:4','basic').state,'candidate','confirmation is never copied to another difficulty')
 assert.equal(lessonProgress(state,l,'friendly:0','exam').state,'candidate','shared candidates still need own proof')
 const page=new AcademyScene() as any,html=page.lessonMarkup(l,state)
 assert.match(html,/50 → 60/);assert.match(html,/Независимая проверка · 8 задач/);assert.match(html,/Потери орудия/);assert.match(html,/не процент побед/);assert.ok(html.indexOf('Потери орудия')<html.indexOf('Как рассчитан'));assert.doesNotMatch(html,/br-PRIVATE-CODE/)
})

test('later rejected attempts cannot replace the displayed accepted evidence',()=>{
 const state=emptyAcademy(),l=lesson(state),proof=verification(),later=verification(false)
 later.holdout.after.score=30
 state.commanders['enemy:4'].versions.exam=[version(l.id,proof)]
 state.jobs=[{...job(l.id),state:'done',checkpoint:{...job(l.id).checkpoint,result:later}}]
 assert.equal(lessonProgress(state,l,'enemy:4','exam').verification,proof)
 state.jobs[0].difficulty='basic'
 assert.equal(lessonProgress(state,l,'enemy:4','basic').state,'rejected')
 assert.equal(lessonProgress(state,l,'enemy:4','exam').state,'confirmed')
})

test('lesson filter separates candidate, active, rejected, historical and confirmed evidence',()=>{
 const state=emptyAcademy(),l=lesson(state),page=new AcademyScene() as any
 const active=job(l.id);state.jobs=[active]
 let html=page.learningMarkup(state)
 assert.match(html,/На проверке · 1/);assert.match(html,/Подтверждены · 0/);assert.match(html,/Прошлые правила · 0/)
 page.lessonFilter='confirmed';html=page.learningMarkup(state)
 assert.match(html,/Уроков в этом состоянии нет/);assert.doesNotMatch(html,/<article class="ac-lesson">/)
 state.jobs=[];l.rulesVersion='old-rules'
 assert.equal(lessonProgress(state,l,'enemy:4','exam').state,'historical')
 state.jobs=[{...active,state:'failed',error:'Испытание остановлено'}]
 assert.equal(lessonProgress(state,l,'enemy:4','exam').state,'interrupted')
})

test('match summary preserves real combat result and does not invent tactical causes',()=>{
 const run=createTournament('exam',99)
 run.results=[{fixture:tournamentFixtures(99)[0],seconds:306,winner:'red',matchRules:'objective-v1',endReason:'captured',blue:{...metric(90,1),defeats:1,gunLost:1,gunHp:0},red:{...metric(20,1),won:1},completedAt:1800000000000}];run.completed=1
 const match=championshipTable(run).matches[0],summary=championshipMatchSummary(match)
 assert.equal(summary.title,`${commanderName(match.bout.fixture.red)} победил`)
 assert.match(summary.reason,/артиллерия соперника захвачена/);assert.match(summary.observation,/Потери:/)
 const html=academyChampionshipMarkup(run,{busy:false,running:true,limit:20})
 assert.ok(html.indexOf('Последние результаты')<html.indexOf('Таблица всех 18'))
 assert.match(html,new RegExp(getMapDefinition(match.bout.fixture.mapId).name));assert.doesNotMatch(html,/Elo/);assert.match(html,/Свои потери/);assert.match(html,/data-match-lessons=/)
 assert.doesNotMatch(html,/data-tournament|% побед|атака с фланга|90 из 100/,'opening results never restarts an active season, invents a manoeuvre or substitutes score for the objective')
 run.results[0].winner=null;run.results[0].blue.score=20
 assert.equal(championshipTable(run).matches.length,0,'unfinished modern battles cannot award wins or draws from scores')
 delete run.matchRules;run.horizonSeconds=60
 delete run.results[0].matchRules;delete run.results[0].endReason;run.results[0].seconds=60
 const draw=championshipMatchSummary(championshipTable(run).matches[0]);assert.equal(draw.title,'Историческое учебное упражнение');assert.match(draw.reason,/Бой не был завершён/)
 run.results[0].blue.score=50
 const assessed=championshipMatchSummary(championshipTable(run).matches[0]);assert.match(assessed.reason,/оценки не доказывают победу/);assert.match(assessed.observation,/отдельно от чемпионата/)
})


test('current version cannot relabel an obsolete verification as an applied improvement',()=>{
 const state=emptyAcademy(),l=lesson(state),base=enemyDefaults('basic'),proof=verification(true,'old-rules'),v=version(l.id,proof)
 v.rulesVersion=ACADEMY_RULES;v.baseline=tuningFingerprint(base);v.patch={rearDefense:100};state.commanders['enemy:4'].versions.basic=[v]
 assert.equal(currentBehavior([v]),undefined);assert.equal(academyProgressOverview(state).confirmed,0)
 assert.deepEqual(academyTuning(base,operationalAcademy(state),'enemy:4','basic'),base)
 v.verification=verification()
 assert.equal(currentBehavior([v]),v);assert.equal(academyProgressOverview(state).confirmed,0,'a lower-level proof does not count as maximum preparation');assert.equal(academyProgressOverview(state,'basic').confirmed,1)
 assert.equal(academyTuning(base,operationalAcademy(state),'enemy:4','basic').rearDefense,100)
})


test('confirmed lesson keeps applied changes and current proof while a different candidate is pending',()=>{
 const state=emptyAcademy(),l=lesson(state),base=enemyDefaults('exam'),old=version(l.id,verification(true,'old-rules'))
 old.rulesVersion=ACADEMY_RULES;old.verification.holdout.after.score=99
 const accepted=version(l.id,verification(),2);accepted.patch={rearDefense:100}
 state.commanders['enemy:4'].versions.exam=[old,accepted]
 const acceptedJob={...job(l.id),state:'done' as const,checkpoint:{...job(l.id).checkpoint,result:accepted.verification}}
 const pending={...job(l.id),id:'next-candidate',checkpoint:startVerification(base,{...base,rearDefense:0,aggression:100},'exam','rear',18)}
 state.jobs=[acceptedJob,pending]
 let progress=lessonProgress(state,l,'enemy:4','exam')
 assert.equal(progress.state,'confirmed');assert.equal(progress.active,pending)
 assert.equal(progress.verification,accepted.verification,'the first current-stamped version still has obsolete evidence')
 assert.deepEqual(progress.changes,[`${ENEMY_FIELDS.rearDefense.label}: повышен приоритет`],'pending candidate changes cannot describe the applied lesson')
 const page=new AcademyScene() as any,html=page.lessonMarkup(l,state)
 assert.match(html,/50 → 60/);assert.doesNotMatch(html,/50 → 99|снижен приоритет/)
 state.jobs=[{...pending,state:'done',checkpoint:{...pending.checkpoint,result:verification(false)}}]
 progress=lessonProgress(state,l,'enemy:4','exam')
 assert.equal(progress.verification,accepted.verification);assert.deepEqual(progress.changes,[],'without the accepted checkpoint do not substitute rejected changes')
})


test('historical automatic battle lessons hide report codes while player advice remains intact',()=>{
 const state=emptyAcademy(),l=lesson(state),page=new AcademyScene() as any
 l.summary=`Материал Генштаба по бою ${l.source.id}: проверить rear. Гипотеза требует собственных испытаний.`
 let html=page.lessonMarkup(l,state)
 assert.doesNotMatch(html,/br-PRIVATE-CODE|проверить rear/);assert.match(html,/Материал Генштаба для/);assert.match(html,/Защита тыла и артиллерии/)
 l.summary=`Проверить защиту тыла после боя ${l.source.id}. Причина ещё не доказана.`
 html=page.lessonMarkup(l,state);assert.doesNotMatch(html,/br-PRIVATE-CODE/);assert.match(html,/После разбора боя предложен приём/)
 l.summary='Мой совет: сверить отчёт br-PRIVATE-CODE и проверить rear';l.source.type='chat'
 assert.equal(academyLessonSummary(l),l.summary,'player words are not silently rewritten')
 l.summary=`Материал Генштаба по бою ${l.source.id}: проверить rear. Гипотеза требует собственных испытаний.`
 assert.equal(academyLessonSummary(l),l.summary,'even matching template text from a player remains theirs')
})
