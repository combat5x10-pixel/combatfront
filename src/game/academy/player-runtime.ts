import {lessonContract,type LessonEdition} from './lesson-contract'
import {battleDirectiveControl,recordBattleDirectiveActions} from './battle-directives'
import {enableTrainingLimits} from '../../core/mechanics/mechanic1/battle-limits'
import {ACADEMY_RULES,commanderName,validCommander,type AcademyState,type CommanderId,type LessonKind,type TrialMetric} from './domain'
import {championshipTable} from './championship'
import {preferredTournament,tournamentRulesCompatible,tournamentCheckpointRulesCompatible,previousPlainCombatRules} from './tournament-compatibility'
import {startAcademyScenario,advanceAcademyScenario,type AcademyScenarioCheckpoint} from './training'
import {startTournamentBout,tournamentBoutResult,checkpointIntegrity,validateTournamentCheckpoint,type TournamentBoutCheckpoint,type TournamentFixture,type TournamentBout,type TournamentParticipantId} from './benchmarks'
import {enemyDefaults,type EnemyTuning} from '../../core/enemy-ai'
import {updateGameState,deployTroops,fireArtillery,moveArtillery} from '../../core/mechanics/mechanic1/update'
import {updateBot,createBotCtx} from '../../core/mechanics/mechanic1/bot'
import {AI_SCHOOL_MATCH_RULES,aiControllerSeed,applyMatchLessons,commanderDoctrine} from '../../core/mechanics/mechanic1/ai-match-rules'
import type {LessonSnapshot} from '../../../shared/ai-lessons.mjs'
import {updateDuelBrigadier} from './duel-brigadier'
import {observeCommandTransfers,verifyCommandActions,commandExerciseControl} from './command-exercise'
import {observeSkill,observeSkillTransfers,skillAchievement} from './skill-evidence'
import {captureVisualFrame,captureVisualOrders,type AcademyVisualTrace} from './visual-trace'
import type {PlayerAction,Side} from '../../core/types'
export interface AcademyPlayerCommand {seq:number;tick:number;action:PlayerAction}
export interface AcademyPlayerResult {title:string;reason:string;at:number;checks?:Array<{label:string;met:boolean}>;metric?:TrialMetric;bout?:TournamentBout;visual?:AcademyVisualTrace}
export interface AcademyPlayerGame {
 edition?:LessonEdition;
 /** `ai-school:1` — the AI commander's controller carries doctrine markers and its lesson snapshot (school + personal). */
 aiRules?:string;
 id:string;rulesVersion:string;mode:'lesson'|'championship';kind?:LessonKind;opponent:TournamentParticipantId;opponentLabel:string;side:Side;at:number;seasonId?:string;fixtureIndex?:number;
 status:'active'|'done'|'abandoned';ackSeq:number;receipts:AcademyPlayerCommand[];
 runtime?:{scenario?:AcademyScenarioCheckpoint;battle?:TournamentBoutCheckpoint};result?:AcademyPlayerResult
}
export function strongestAcademyCommander(state:AcademyState):{id:CommanderId;label:string}{
 const compatible=state.tournaments?.filter(s=>tournamentRulesCompatible(s)&&s.matchRules==='objective-v1'&&s.difficulty==='exam')??[],preferred=preferredTournament(compatible)
 const seasons=[...(preferred?[preferred]:[]),...compatible.slice().reverse().filter(s=>s!==preferred)]
 for(const season of seasons){const row=championshipTable(season).standings.find(r=>validCommander(r.commander)&&r.played>0);if(row&&validCommander(row.commander))return {id:row.commander,label:`${commanderName(row.commander)} · ${season.status==='done'?'лидер чемпионата':'предварительный лидер'} · побед: ${row.wins}, боёв: ${row.played}`}}
 return {id:validCommander(state.selected)?state.selected:'enemy:4',label:'Сильнейший пока не установлен: нет завершённых матчей. Выбран доступный комбат.'}
}
/** `aiLessons` (ai-school:1): the AI commander's lesson snapshot; without it the historical controller. */
export function createPlayerLesson(id:string,kind:LessonKind,seed:number,opponent:CommanderId,policy:EnemyTuning,at:number,aiLessons?:LessonSnapshot):AcademyPlayerGame{
 const scenario=startAcademyScenario(enemyDefaults('exam'),seed,kind,false,policy,60,'battalion');scenario.game.mySide='red'
 if(aiLessons){scenario.opponent=applyMatchLessons(createBotCtx('exam',aiControllerSeed('academy-lesson',scenario.defenseRules??2,commanderDoctrine(opponent))),aiLessons,'academy-lesson');scenario.opponent.tuning={...policy}}
 return {...(aiLessons?{aiRules:AI_SCHOOL_MATCH_RULES}:{}),id,rulesVersion:ACADEMY_RULES,mode:'lesson',kind,opponent,opponentLabel:commanderName(opponent),side:'red',at,status:'active',ackSeq:0,receipts:[],runtime:{scenario}}
}
export function createPlayerChampionship(id:string,seasonId:string,fixture:TournamentFixture,policy:EnemyTuning,at:number,defenseRules:0|1|2=2,aiLessons?:LessonSnapshot):AcademyPlayerGame{
 if(fixture.blue!=='player'&&fixture.red!=='player')throw Error('Этот матч не принадлежит игроку')
 const side=fixture.blue==='player'?'blue':'red',opponent=fixture[side==='blue'?'red':'blue']
 const battle=startTournamentBout(fixture,{[opponent]:policy,player:enemyDefaults('exam')},'exam',defenseRules,aiLessons?{ai:{kind:'championship',lessons:{[opponent]:aiLessons}}}:{});battle.game.mySide=side;battle.integrity=checkpointIntegrity(battle)
 return {...(aiLessons?{aiRules:AI_SCHOOL_MATCH_RULES}:{}),id,rulesVersion:ACADEMY_RULES,mode:'championship',opponent,opponentLabel:commanderName(opponent),side,seasonId,fixtureIndex:fixture.index,at,status:'active',ackSeq:0,receipts:[],runtime:{battle}}
}
export function playerGameState(run:AcademyPlayerGame){const game=run.runtime?.scenario?.game??run.runtime?.battle?.game;if(!game)throw Error('Сохранённое поле отсутствует');return game}
export function validPlayerAction(action:unknown):action is PlayerAction{
 if(!action||typeof action!=='object')return false
 const {type,payload:p}=action as PlayerAction;if(!p||typeof p!=='object')return false
 const cell=(x:unknown,y:unknown)=>Number.isSafeInteger(x)&&Number.isSafeInteger(y)&&Number(x)>=0&&Number(x)<10&&Number(y)>=0&&Number(y)<20
 if(!cell(p.toX,p.toY))return false
 return type==='art_move'||type==='artillery'||type==='deploy'&&cell(p.fromX,p.fromY)&&[25,50,75,100].includes(Number(p.percentage))
}
export function applyAcademyPlayerAction(run:AcademyPlayerGame,action:PlayerAction):boolean{
 if(run.status!=='active'||!validPlayerAction(action))return false
 const game=playerGameState(run);if(game.phase!=='playing')return false
 const cp=run.runtime?.scenario,p=action.payload
 const stop=cp?.command?observeCommandTransfers(game,cp.command):()=>{}
 const stopSkill=cp?.skill?observeSkillTransfers(game,cp.skill):()=>{}
 const accepted=action.type==='deploy'?!!deployTroops(game,Number(p.fromX),Number(p.fromY),Number(p.toX),Number(p.toY),run.side,Number(p.percentage)):action.type==='artillery'?!!fireArtillery(game,run.side,Number(p.toX),Number(p.toY)):!!moveArtillery(game,run.side,Number(p.toX),Number(p.toY))
 stop();stopSkill();if(!accepted)return false
 if(cp){cp.actions++;if(action.type==='art_move')cp.gunMoves++;if(cp.command){commandExerciseControl(game,cp.command);verifyCommandActions(game,cp.command,[action])}if(cp.skill)observeSkill(game,cp.skill,[action],cp.kind,0)}
 if(run.runtime?.battle)run.runtime.battle.actions[run.side]++
 const visual=cp?.visual??run.runtime?.battle?.visual;if(visual)captureVisualOrders(visual,game,run.side,[action])
 return true
}
export function stepAcademyPlayer(run:AcademyPlayerGame):void{
 if(run.status!=='active')return
 if(!playerRulesCompatible(run))throw Error('Правила изменились. Сохранённая попытка требует прежней версии игры.')
 const cp=run.runtime?.scenario
 if(cp){
  const step=advanceAcademyScenario(cp,1,Infinity,{human:true,inPlace:true})
  if(step.result){const m=step.result,passed=!!m.task?.skill?.fulfilled&&m.gunHp>0
   const checks=cp.skill?skillAchievement(cp.kind,cp.skill,cp.game).checks:undefined;
   run.status='done';run.result={checks,title:passed?'Попытка зачтена':'Задание пока не выполнено',reason:`${checks?.filter(c=>!c.met).map(c=>c.label).join(' Не выполнено: ')||'Все измеряемые требования выполнены.'} Потери: ${Math.round(m.losses)}. Прочность вашего орудия: ${m.gunHp} из 9. ${m.task?.skill&&!m.task.skill.opportunity?'Не возникло всех условий для проверки.':''}`,at:0,metric:m,visual:m.visual}
  }
  return
 }
 const battle=run.runtime?.battle;if(!battle)throw Error('Матч отсутствует')
 const game=battle.game,enemy=run.side==='blue'?'red':'blue'
 enableTrainingLimits(game)
 updateGameState(game,.05)
 const orders=run.opponent==='brigadier-ai'?updateDuelBrigadier(game,battle.bots[enemy],enemy,(battle.brigadier??={})[enemy]??={}):updateBot(game,battle.bots[enemy],battleDirectiveControl(battle.liveOrders,battle.fixture[enemy],enemy,battle.policies[enemy],game.tick))
 recordBattleDirectiveActions(battle.liveOrders,battle.fixture[enemy],game.tick,orders)
 battle.actions[enemy]+=orders.length;battle.ticks=game.tick;if(battle.visual){captureVisualOrders(battle.visual,game,enemy,orders);captureVisualFrame(battle.visual,game)}
 // The integrity hash serialises the whole checkpoint. It describes the saved
 // state, so it is sealed once per verified slice (sealPlayerBattle) and at the
 // end of the bout, not on every 50 ms tick (5-10% of the tick cost).
 const bout=tournamentBoutResult(battle)
 if(bout){battle.integrity=checkpointIntegrity(battle);run.status='done';run.result={title:bout.endReason==='exhausted'?'Ничья · по 0,5 очка':bout.winner==='draw'?'Поражение обоих участников':bout.winner===run.side?'Вы победили':'Вы проиграли',reason:bout.endReason==='exhausted'?'У обеих сторон исчерпаны наземные силы и пополнения. Артиллерия сохранена.':bout.endReason==='captured'?'Матч завершён захватом артиллерии.':bout.endReason==='simultaneous'?'Оба орудия потеряны одновременно. Победное очко не присуждается.':'Матч завершён уничтожением артиллерии.',at:0,bout,visual:bout.visual}}
}
/** Only unchanged plain championship controllers can cross the exact release
 * bridge. Old lesson attempts still require the original training rules. */
export function playerRulesCompatible(run:AcademyPlayerGame):boolean{
 const battle=run.runtime?.battle
 return run.rulesVersion===ACADEMY_RULES||run.mode==='championship'&&previousPlainCombatRules(run.rulesVersion)&&!!battle&&battle.rulesVersion===run.rulesVersion&&tournamentCheckpointRulesCompatible(battle)
}
/** Engine ticks one server request may verify. Date.now() does not advance
 * during pure computation in the hosted Worker, so the wall-clock budget alone
 * never shortens a slice there; this count is the real per-request CPU bound.
 * A shorter slice returns a smaller confirmed tick and the client asks again
 * at once (AcademyPlayerClient catch-up), so a lagging match drains in bounded
 * steps instead of retrying one ever-larger request. */
export const PLAYER_STEP_MAX_TICKS=200
/** Stamp the checkpoint hash of the state about to be saved. */
export function sealPlayerBattle(run:AcademyPlayerGame):void{const battle=run.runtime?.battle;if(battle)battle.integrity=checkpointIntegrity(battle)}
/** Only commands and a target tick cross the trust boundary. No claimed winner,
 * client snapshot, AI profile or map is accepted. Retries are idempotent. */
export function verifyPlayerSlice(run:AcademyPlayerGame,commands:AcademyPlayerCommand[],targetTick:number,budgetMs=1000,maxTicks=600):void{
 if(run.status==='active'&&run.rulesVersion!==ACADEMY_RULES){if(!playerRulesCompatible(run))throw Error('Правила изменились. Сохранённая попытка требует прежней версии игры.');validateTournamentCheckpoint(run.runtime!.battle!)}
 if(!Array.isArray(commands)||commands.length>256||!Number.isSafeInteger(targetTick)||targetTick<0)throw Error('Неверный журнал приказов')
 const copy=commands.map(c=>structuredClone(c)),pending:AcademyPlayerCommand[]=[]
 for(const c of copy){
  if(!Number.isSafeInteger(c.seq)||c.seq<1||!Number.isSafeInteger(c.tick)||c.tick<0||!validPlayerAction(c.action))throw Error('Неверный приказ')
  if(c.seq<=run.ackSeq){const saved=run.receipts.find(x=>x.seq===c.seq);if(!saved||JSON.stringify(saved)!==JSON.stringify(c))throw Error('Подтверждённый приказ изменён');continue}
  if(c.seq!==run.ackSeq+pending.length+1||c.tick>targetTick||pending.length&&c.tick<pending[pending.length-1].tick)throw Error('Нарушена последовательность приказов')
  pending.push(c)
 }
 if(run.status!=='active'){if(pending.length)throw Error('Матч уже завершён');return}
 const game=playerGameState(run),deadline=Date.now()+Math.max(1,budgetMs),until=Math.min(targetTick,game.tick+Math.max(1,Math.min(600,Math.floor(maxTicks))))
 if(pending.some(c=>c.tick<game.tick))throw Error('Приказ поступил после подтверждённого хода')
 while(run.status==='active'&&game.tick<=until){
  while(pending[0]?.tick===game.tick){const c=pending.shift()!;if(!applyAcademyPlayerAction(run,c.action))throw Error('Движок не подтвердил приказ');run.ackSeq=c.seq;run.receipts.push(c);run.receipts=run.receipts.slice(-512)}
  if(game.tick===until||Date.now()>=deadline)break
  stepAcademyPlayer(run)
 }
 sealPlayerBattle(run)
}
export function playerObjective(run:AcademyPlayerGame):string{
 if(run.mode==='championship')return `Матч чемпионата против ${run.opponentLabel}. Победите, захватив или уничтожив артиллерию соперника. 100 бойцов на старте и до 300 пополнений каждой стороне за весь бой. Время не ограничено. Выход сохраняет бой; чемпионат ждёт его завершения.`
 const cp=run.runtime?.scenario,s=lessonContract(run.kind??'',run.edition)
 const command=cp?.command
 const order=command?.kind===43?`Приказ: выделить не более ${command.cap} бойцов из исходных подразделений.`:command?.kind===44?'Приказ: удерживать жёлтый рубеж, не продвигаться за него в сторону противника.':command?.kind===45?(command.changed?'Новый приказ: отойти к своему тылу.':'Приказ: начать продвижение. Следите за сменой приказа через 8 секунд.'):command?.kind===46?'Приказ: не трогать войска первой базы — они выделены для передачи.':''
 return `${s?.title??'Учебная задача'}. ${s.purpose} ${s.instructions} ${order} Цель: ${cp?.skill?String.fromCharCode(65+cp.skill.target.x)+(cp.skill.target.y+1):'см. поле'}. Критерий: ${s.criterion} ${s.definitions} ${s.common} ${cp?.objectiveBattle?'До настоящего исхода боя.':'Учебное окно — 60 игровых секунд.'}`
}

export function playerLessonChecks(run:AcademyPlayerGame){const cp=run.runtime?.scenario;return cp?.skill?skillAchievement(cp.kind,cp.skill,cp.game).checks:run.result?.checks??[]}
