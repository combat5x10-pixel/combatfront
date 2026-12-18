import {readTacticalPlans} from './tactics'
import {tacticTuning} from '../src/game/tactics/domain'
import {ACADEMY_RULES,ACADEMY_DIFFICULTY,academyTuning,currentBehavior,operationalAcademy,validCommander,type AcademyState} from '../src/game/academy/domain'
import {recordPlayerBout} from './commander-rating'
import {ALL_LESSON_KINDS} from '../src/game/academy/curriculum'
import {tournamentFixtures,playerFixture,rebuildStandings,validBout} from '../src/game/academy/benchmarks'
import {createPlayerLesson,createPlayerChampionship,strongestAcademyCommander,verifyPlayerSlice,playerGameState,playerRulesCompatible,PLAYER_STEP_MAX_TICKS,type AcademyPlayerGame} from '../src/game/academy/player-runtime'
import {tournamentRulesCompatible} from '../src/game/academy/tournament-compatibility'
import {enemyDefaults,type EnemyTuning} from '../src/core/enemy-ai'
import {nextChampionshipAt} from '../src/game/academy/championship'
function fail(status:number,message:string):never{throw Object.assign(new Error(message),{status})}
/** Re-applying a verified slice costs a read and a write, not a simulation. */
export const PLAYER_STEP_SAVE_ATTEMPTS=8
type Dependencies={read:(db:any,uid:string)=>Promise<AcademyState>;save:(db:any,uid:string,state:AcademyState,now:number)=>Promise<void>;base:(db:any,uid:string)=>Promise<any>;completed:(state:AcademyState,season:any,bout:any,now:number)=>void;lessons?:(db:any,uid:string)=>Promise<((id:string)=>import('../shared/ai-lessons.mjs').LessonSnapshot)|undefined>;archived?:(db:any,uid:string,id:string)=>Promise<AcademyPlayerGame|undefined>}
async function archivedPlayerGame(db:any,uid:string,id:string):Promise<AcademyPlayerGame|undefined>{
 const row=await db.prepare("SELECT payload FROM academy_history WHERE uid=? AND kind='player-game' AND id=?").bind(uid,id).first()
 if(!row)return undefined
 const run=JSON.parse(row.payload) as AcademyPlayerGame
 return run.id===id&&run.status!=='active'?run:undefined
}
function playerReceipt(saved:AcademyPlayerGame){
 return {id:saved.id,status:saved.status,tick:saved.runtime?playerGameState(saved).tick:Math.round((saved.result?.bout?.seconds??saved.result?.metric?.task?.seconds??0)*20),ackSeq:saved.ackSeq,result:saved.result}
}
export async function handleAcademyPlayer({db,uid,body,now}:any,deps:Dependencies){
 if(body.institution!=='academy')fail(400,'Занятия игрока проводит Академия')
 // A save conflict usually comes from background Academy work (pump, cron,
 // report hooks) writing other fields of the same account. The verified slice
 // is a pure function of the saved run and the request, so it is computed once
 // and re-applied to the re-read account while that run is unchanged; only a
 // different saved run (another player-step won) is verified again.
 let verified:{before:string;after:AcademyPlayerGame}|undefined
 const attempts=body.action==='player-step'?PLAYER_STEP_SAVE_ATTEMPTS:3
 for(let attempt=0;attempt<attempts;attempt++){
  const state=await deps.read(db,uid);state.playerGames??=[]
  let run:AcademyPlayerGame|undefined,finishedBout:import('../src/game/academy/benchmarks').TournamentBout|undefined
  if(body.action==='player-start'){
   if(!['lesson','championship'].includes(body.mode))fail(400,'Выберите урок или матч')
   run=state.playerGames.find(r=>r.mode===body.mode&&r.status==='active')
   if(!run){
    const base=await deps.base(db,uid),op=operationalAcademy(state),plans=await readTacticalPlans(db,uid)
    op.tacticalPlans=plans;op.protectedFields=base.locked;op.trainingBaselines=base.values
    const policy=(id:string):EnemyTuning=>tacticTuning(validCommander(id)?academyTuning(base.values[id].exam,op,id,'exam'):base.brigadier??enemyDefaults('exam'),plans,id as any,'battalion')
    const id=crypto.randomUUID()
    if(body.mode==='lesson'){
     if(!ALL_LESSON_KINDS.includes(body.kind))fail(400,'Выберите урок')
     if(body.opponent!==undefined&&body.opponent!=='strongest'&&!validCommander(body.opponent))fail(400,'Выберите соперника')
     state.playerOpponent=body.opponent??state.playerOpponent??'strongest'
     const opponent=state.playerOpponent==='strongest'?strongestAcademyCommander(state).id:state.playerOpponent!
     run=createPlayerLesson(id,body.kind,(now+state.playerGames.length*97)>>>0,opponent,policy(opponent),now,(await deps.lessons?.(db,uid))?.(opponent));run.edition=state.lessonEditions?.[body.kind]?structuredClone(state.lessonEditions[body.kind]):undefined
    }else{
     const season=state.tournaments?.find(t=>t.suiteVersion===4&&['queued','running'].includes(t.status))
     if(!season)fail(409,'Активный чемпионат на 20 участников ещё не создан')
     const fixture=tournamentFixtures(season!.seedOffset,4,season!.calendarVersion)[season!.completed]
     if(!playerFixture(fixture))fail(409,'Сейчас очередь другого матча')
     if((season!.nextMatchAt??0)>now)fail(409,'Перерыв между матчами ещё не закончился')
     const opponent=fixture.blue==='player'?fixture.red:fixture.blue
     // ai-school:1 — an Academy commander plays with its lessons (school + personal).
     const lessonsOf=validCommander(opponent)?await deps.lessons?.(db,uid):undefined
     run=createPlayerChampionship(id,season!.id,fixture,policy(opponent),now,season!.defenseRules??0,lessonsOf?.(opponent));season!.playerSessionId=id;season!.status='running'
    }
    state.playerGames.push(run!)
   }
  }else if(body.action==='player-resume'){
   // Read-only: the confirmed run for a client that lost agreement with the
   // server. Never creates a match and never changes the account.
   if(typeof body.id!=='string')fail(400,'Неверный идентификатор матча')
   const saved=state.playerGames.find(r=>r.id===body.id)??await (deps.archived??archivedPlayerGame)(db,uid,body.id)
   if(!saved)fail(404,'Сохранённая попытка не найдена в вашем аккаунте')
   return {game:saved}
  }else{
   run=state.playerGames.find(r=>r.id===body.id)
   if(!run&&typeof body.id==='string'&&['player-step','player-abandon'].includes(body.action)){
    const archived=await (deps.archived??archivedPlayerGame)(db,uid,body.id)
    // A retry after atomic archiving only returns the original receipt. Never
    // replay commands, award points again or add the game back to live state.
    if(archived){if(body.action==='player-abandon'&&archived.mode!=='lesson')fail(400,'Матч чемпионата остаётся доступен для продолжения');return playerReceipt(archived)}
   }
   if(!run)fail(404,'Сохранённая попытка не найдена в вашем аккаунте')
   if(body.action==='player-abandon'){
    if(run!.mode!=='lesson')fail(400,'Матч чемпионата остаётся доступен для продолжения')
    if(run!.status==='active'){run!.status='abandoned';run!.result={title:'Попытка завершена без зачёта',reason:'Вы завершили упражнение до выполнения условий.',at:now,visual:run!.runtime?.scenario?.visual};delete run!.runtime}
   }else if(body.action==='player-step'){
    if(!playerRulesCompatible(run!))fail(409,'Эта попытка сохранена на прежних правилах')
    if(run!.rulesVersion!==ACADEMY_RULES){const season=state.tournaments?.find(t=>t.id===run!.seasonId);if(!season||!tournamentRulesCompatible(season)||!['queued','running'].includes(season.status)||season.playerSessionId!==run!.id||season.completed!==run!.fixtureIndex)fail(409,'Чемпионат изменился; сохранённый матч не продолжен')}
    const before=JSON.stringify(run)
    if(verified?.before===before){run=structuredClone(verified.after);state.playerGames[state.playerGames.findIndex(r=>r.id===run!.id)]=run}
    else{
     try{verifyPlayerSlice(run!,body.commands,body.tick,900,PLAYER_STEP_MAX_TICKS)}catch(e){fail(400,(e as Error).message)}
     verified={before,after:structuredClone(run!)}
    }
    if(run!.status==='done'&&run!.runtime){
     run!.result!.at=now
     if(run!.mode==='championship'){
      const season=state.tournaments?.find(t=>t.id===run!.seasonId),bout=run!.result!.bout
      if(!season||season.suiteVersion!==4||!['queued','running'].includes(season.status)||season.playerSessionId!==run!.id||season.completed!==run!.fixtureIndex||!bout||!validBout(bout,tournamentFixtures(season.seedOffset,4,season.calendarVersion)[season.completed]))fail(409,'Чемпионат изменился; повторный результат не начислен')
      bout!.completedAt=now;season!.results.push(bout!);season!.completed++;season!.lastMatchAt=now;season!.nextMatchAt=nextChampionshipAt(now);delete season!.playerSessionId;rebuildStandings(season!)
      if(season!.completed===season!.total)season!.status='done'
      deps.completed(state,season,bout,now);finishedBout=bout
     }
     delete run!.runtime
    }
   }else fail(400,'Неизвестное действие игрока')
  }
  try{await deps.save(db,uid,state,now)}catch(e){if((e as any)?.status===409&&attempt<attempts-1)continue;throw e}
  // League Elo: a real championship battle moves only the player's rating.
  if(finishedBout){const opponent=finishedBout.fixture.blue==='player'?finishedBout.fixture.red:finishedBout.fixture.blue;await recordPlayerBout(db,uid,finishedBout,validCommander(opponent)?currentBehavior(state.commanders[opponent].versions[ACADEMY_DIFFICULTY])?.version??0:0,now)}
  // save() replaces the account with its atomically archived representation.
  const saved=state.playerGames!.find(r=>r.id===run!.id)??await (deps.archived??archivedPlayerGame)(db,uid,run!.id)
  if(!saved)fail(503,'Не удалось прочитать подтверждение сохранения. Повторите запрос.')
  return body.action==='player-start'?{game:saved}:playerReceipt(saved!)
 }
 return undefined
}
