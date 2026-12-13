import {comparisonContext,type BattleComparisonContext} from './comparison'
import {battleHasHumanIntervention,battleInterventionSummary} from './battle-intervention'
import {extendLessons,legacyLesson} from './curriculum'
import {ACADEMY_RULES, COMMANDERS, commanderName,tuningFingerprint, currentBehavior, validCommander, type AcademyState, type CommanderId, type LessonKind} from './domain'
import {championshipTable} from './championship'
import {preferredTournament,tournamentRulesCompatible} from './tournament-compatibility'
import type {AcademyTournament,TournamentBout} from './benchmarks'
import {ENEMY_FIELDS,type EnemyNumericField,type EnemyTuning} from '../../core/enemy-ai'
import type {TrainingDifficulty} from '../../core/training'
import {normalizeBehaviorProvenance} from '../../../shared/academy-provenance.mjs'
import type {BehaviorProvenance,CareerSkillCheck} from './provenance'

const KINDS:LessonKind[]=['rear','flank','concentration','recon']
const TITLES:Record<LessonKind,string>=extendLessons({rear:'сохранение артиллерии',flank:'прикрытие флангов',concentration:'сосредоточение сил',recon:'разведка и продвижение'},s=>s.title)
export interface CommanderCareerEvent {comparisonContext?:BattleComparisonContext;
 behaviorProvenance?:BehaviorProvenance;skillChecks?:CareerSkillCheck[];humanIntervention?:{orders:number;commanders:Array<CommanderId|'brigadier-ai'>};
 id:string;commander:CommanderId;at:number;kind:'tournament'|'battle';mode:'tournament'|'battalion'|'brigade';
 title:string;outcome:'victory'|'defeat'|'draw'|'unknown';difficulty:string;rulesVersion?:string;
 opponent?:CommanderId;seconds?:number;losses?:number;errors?:number;endReason?:string;
 observations:LessonKind[];reportId?:string;reportSource?:'reports'|'enemy-reports';description:string
}
export interface PlayerTrainingEvidence {comparisonContext?:BattleComparisonContext;losses?:number;
 id:string;at:number;mode:'battalion'|'brigade';title:string;outcome:'victory'|'defeat'|'draw'|'unknown';
 difficulty:string;observations:LessonKind[];facts:string[];opponent?:CommanderId;reportId:string;reportSource:'reports'|'enemy-reports'
}
export interface CommanderCareerTotals {playerMeetings:{battles:number;playerWins:number;commanderWins:number;draws:number};played:number;wins:number;losses:number;draws:number;unknown:number;tournament:number;battalion:number;brigade:number;lossesOfTroops:number;victorySeconds:number;timedWins:number;errors:number;mistakes:Partial<Record<LessonKind,number>>}
export const emptyCareerTotals=():CommanderCareerTotals=>({playerMeetings:{battles:0,playerWins:0,commanderWins:0,draws:0},played:0,wins:0,losses:0,draws:0,unknown:0,tournament:0,battalion:0,brigade:0,lossesOfTroops:0,victorySeconds:0,timedWins:0,errors:0,mistakes:{}})
const outcome=(value:unknown):CommanderCareerEvent['outcome']=>['victory','defeat','draw'].includes(String(value))?value as CommanderCareerEvent['outcome']:'unknown'
const finite=(n:unknown):n is number=>typeof n==='number'&&Number.isFinite(n)&&n>=0
const text=(value:unknown,max=240)=>typeof value==='string'?value.slice(0,max):''
function addTotals(t:CommanderCareerTotals,e:CommanderCareerEvent){
 if(e.mode==='battalion'){t.playerMeetings.battles++;if(e.outcome==='victory')t.playerMeetings.commanderWins++;else if(e.outcome==='defeat')t.playerMeetings.playerWins++;else if(e.outcome==='draw')t.playerMeetings.draws++}
 t.played++;t[e.mode]++;if(e.outcome==='victory')t.wins++;else if(e.outcome==='defeat')t.losses++;else if(e.outcome==='draw')t.draws++;else t.unknown++
 t.lossesOfTroops+=e.losses??0;t.errors+=e.errors??0
 if(e.outcome==='victory'&&finite(e.seconds)){t.victorySeconds+=e.seconds;t.timedWins++}
 for(const k of e.observations)t.mistakes[k]=(t.mistakes[k]??0)+1
}
function tournamentEvents(run:AcademyTournament,bout:TournamentBout):CommanderCareerEvent[]{
 if(!bout||!bout.fixture||bout.fixture.blue===bout.fixture.red||!finite(bout.seconds)||!bout.blue||!bout.red||bout.matchRules!=='objective-v1'||!['captured','destroyed','simultaneous','exhausted'].includes(bout.endReason??'')||!['blue','red','draw'].includes(bout.winner??''))return []
 return (['blue','red'] as const).flatMap((side):CommanderCareerEvent[]=>{
  const commander=bout.fixture[side];if(!validCommander(commander))return []
  const humanIntervention=battleHasHumanIntervention(bout)?battleInterventionSummary(bout):undefined
  const own=bout[side],other=bout[side==='blue'?'red':'blue'],opponent=bout.fixture[side==='blue'?'red':'blue'],result=bout.winner==='draw'?'draw':bout.winner===side?'victory':'defeat'
  const observations:LessonKind[]=[]
  if(own.gunLost)observations.push(bout.endReason==='captured'?'flank':'rear')
  if(own.losses>other.losses+10)observations.push('concentration')
  return [{id:`championship:${run.id}:${bout.fixture.index}:${side}`,commander,at:bout.completedAt??0,kind:'tournament',mode:'tournament',title:`Матч ${bout.fixture.index+1} · ${commanderName(bout.fixture.blue)} — ${commanderName(bout.fixture.red)}`,outcome:result,difficulty:run.difficulty,rulesVersion:bout.rulesVersion??run.rulesVersion,...(validCommander(opponent)?{opponent}:{}),seconds:bout.seconds,losses:own.losses,errors:own.errors,endReason:bout.endReason,observations,...(humanIntervention?{humanIntervention}:{}),description:(bout.endReason==='exhausted'?'Ничья: наземные силы и пополнения исчерпаны у обеих сторон; артиллерия сохранена.':bout.endReason==='simultaneous'?'Оба орудия потеряны одновременно.':`${result==='victory'?'Орудие соперника':'Своё орудие'} ${bout.endReason==='captured'?'захвачено':'уничтожено'}. Потери подразделений: ${Math.round(own.losses)}.`)+(humanIntervention?' В ходе матча применялись указания игрока. Исход сохранён, но не подтверждает самостоятельное освоение тактики.':'')}]
 })
}
/** Called at the same CAS as the real result. Duplicate callbacks are harmless. */
export function recordTournamentCareer(state:AcademyState,run:AcademyTournament,bout:TournamentBout):boolean{
 const events=tournamentEvents(run,bout);if(!events.length)return false
 state.careerEvents??=[];let changed=false
 for(const event of events)if(!state.careerEvents.some(e=>e.id===event.id)){state.careerEvents.push(event);changed=true}
 return changed
}
/** Existing results are originals, not new matches. This durable backfill is
 * idempotent and does not invent which historical runtime policy they used. */
export function bootstrapCareerHistory(state:AcademyState):boolean{
 let changed=false
 for(const run of state.tournaments??[]){
  const results=run.results??[],seen=state.careerBackfill?.[run.id]??0
  if(seen>=results.length)continue
  for(const bout of results.slice(seen))changed=recordTournamentCareer(state,run,bout)||changed
  state.careerBackfill??={};state.careerBackfill[run.id]=results.length;changed=true
 }
 return changed
}
/** Reads explicit saved identities only. The player's battalion is never silently
 * attributed to a friendly AI commander; brigade outcomes are labelled collective. */
export function recordBattleCareer(state:AcademyState,episode:any,battle?:{title:string;finishedAt?:number;mode?:string}):boolean{
 if(!episode?.id||!['battalion','brigade'].includes(episode.mode))return false
 const mode=episode.mode as 'battalion'|'brigade',reportSource=mode==='brigade'?'reports':'enemy-reports',title=text(battle?.title)||`${mode==='brigade'?'Бой бригады':'Учебный бой'}`,at=finite(episode.finishedAt)?episode.finishedAt:0
 state.careerEvents??=[];state.playerTrainingEvidence??=[];let changed=false
 for(const commander of COMMANDERS){
  const p=episode.sides?.[commander.faction]?.[commander.officer];if(!p?.known)continue
  const id=`battle:${mode}:${episode.id}:${commander.id}`;if(state.careerEvents.some(e=>e.id===id))continue
  const observations=KINDS.filter(k=>finite(p.pressure?.[k])&&p.pressure[k]>0)
  const proof=normalizeBehaviorProvenance(p.behaviorProvenance)
  const skillChecks:CareerSkillCheck[]=(Array.isArray(p.skillChecks)?p.skillChecks:[]).filter((c:any)=>KINDS.includes(c.kind)&&c.eligible===true&&typeof c.recurrence==='boolean'&&Array.isArray(c.evidenceIds)&&c.evidenceIds.length>0).map((c:any)=>({kind:c.kind,eligible:true,recurrence:c.recurrence,evidenceIds:c.evidenceIds.filter((id:any)=>typeof id==='string').slice(0,12),reason:text(c.reason,420)}))
  const fact=(p.lessons??[]).find((l:any)=>typeof l.fact==='string'&&l.fact.trim())?.fact
  state.careerEvents.push({comparisonContext:comparisonContext(episode.comparisonContexts?.commanders?.[commander.id]),id,commander:commander.id,at,kind:'battle',mode,title,outcome:outcome(p.outcome),difficulty:String(episode.difficulty??'unknown'),rulesVersion:proof?.rulesVersion??episode.rulesVersion,...(proof?.commander===commander.id?{behaviorProvenance:proof}:{}),...(skillChecks.length?{skillChecks}:{}),...(finite(episode.seconds)?{seconds:episode.seconds}:{}),...(finite(p.losses)?{losses:p.losses}:{}),observations,reportId:episode.id,reportSource,description:`${mode==='brigade'?'Исход всей бригады; личная причина требует разбора. ':''}${text(fact)||'Запись завершённого боя; отдельный манёвр не установлен.'}`});changed=true
 }
 const player=episode.sides?.friendly?.staff,id=`player:${mode}:${episode.id}`
 if(player?.known&&!state.playerTrainingEvidence.some(e=>e.id===id)){
  const opponent=mode==='battalion'?COMMANDERS.find(c=>episode.sides?.[c.faction]?.[c.officer]?.known)?.id:undefined
  state.playerTrainingEvidence.push({comparisonContext:comparisonContext(episode.comparisonContexts?.player),...(finite(player.losses)?{losses:player.losses}:{}),id,at,mode,title,outcome:outcome(player.outcome),difficulty:String(episode.difficulty??'unknown'),observations:KINDS.filter(k=>finite(player.pressure?.[k])&&player.pressure[k]>0),facts:(player.lessons??[]).map((l:any)=>text(l.fact)).filter(Boolean).slice(0,2),opponent,reportId:episode.id,reportSource});changed=true
 }
 return changed
}

/** A passing exercise and a version stamp are necessary but not sufficient:
 * a later real battle must contain an explicit opportunity for this skill. */
export function lessonFieldEvidence(state:AcademyState,commander:CommanderId,lessonId:string){
 const lesson=state.lessons.find(l=>l.id===lessonId),version=currentBehavior(state.commanders[commander]?.versions.exam)
 const empty={observed:false,observations:0,recurrences:0}
 if(!lesson||!version?.lessonIds.includes(lessonId))return {...empty,reasonCode:'version_not_used',reason:'Нет действующего проверенного изменения для этого урока.'}
 const expected={...fingerprintValues(version.baseline),...version.patch} as EnemyTuning,fingerprint=tuningFingerprint(expected)
 const later=(state.careerEvents??[]).filter(e=>e.commander===commander&&e.kind==='battle'&&e.at>version.at&&(!lesson.source.mode||e.mode===lesson.source.mode))
 if(!later.length)return {...empty,reasonCode:'no_qualifying_match',reason:'После назначения ещё нет подходящего завершённого боя.'}
 const events=later.filter(e=>e.behaviorProvenance?.version===version.version&&e.behaviorProvenance.rulesVersion===version.rulesVersion&&e.behaviorProvenance.baselineFingerprint===version.baseline&&e.behaviorProvenance.policyFingerprint===fingerprint&&(version.tacticalFingerprint===undefined||e.behaviorProvenance.tacticalFingerprint===version.tacticalFingerprint)&&!e.behaviorProvenance.projected&&!e.behaviorProvenance.mixed&&e.behaviorProvenance.lessonIds.includes(lessonId)&&(!lesson.source.mode||e.mode===lesson.source.mode))
 const checks=events.flatMap(e=>(e.skillChecks??[]).filter(c=>c.kind===lesson.kind&&c.eligible&&c.evidenceIds.length))
 if(!events.length)return {...empty,reasonCode:later.every(e=>!e.behaviorProvenance)?'incomplete_record':'version_not_used',lastMatchId:later.at(-1)!.id,reason:later.every(e=>!e.behaviorProvenance)?'В записи подходящего боя отсутствует проверяемая идентичность политики.':'В подходящем бою не подтверждено исполнение назначенной версии.'}
 if(!checks.length)return {...empty,reasonCode:events.every(e=>!e.skillChecks)?'incomplete_record':'no_opportunity',lastMatchId:events.at(-1)!.id,reason:events.every(e=>!e.skillChecks)?'Версия исполнялась, но запись не содержит проверок эпизода нужного навыка.':'Версия исполнялась; подходящее условие навыка в сохранённых проверках не наступило.'}
 const recurrences=checks.filter(c=>c.recurrence).length
 return {observed:true,reasonCode:recurrences?'recurrence_observed':'execution_observed',lastMatchId:events.at(-1)!.id,improved:recurrences===0,observations:checks.length,recurrences,reason:recurrences?`В ${recurrences} из ${checks.length} наблюдений трудность повторилась; нужен новый разбор, а не отметка об успехе.`:`В ${checks.length} наблюдениях с применённой версией задача выполнена. ${checks.at(-1)!.reason}`}
}

export interface CareerTimelineItem {id:string;at:number;difficulty?:string;kind:'victory'|'defeat'|'draw'|'battle'|'lesson'|'rejected'|'assignment';title:string;description:string;reportId?:string;reportSource?:'reports'|'enemy-reports';lessonId?:string}
export interface CommanderTactic {field:EnemyNumericField;label:string;direction:'higher'|'lower';before:number;after:number;version:number;at:number;lessonIds:string[]}
function fingerprintValues(value:string):Record<string,number>{return Object.fromEntries(value.split('|').map(pair=>{const [key,n]=pair.split(':');return [key,Number(n)]}))}
function validEvents(state:AcademyState,id:CommanderId){
 const events=new Map((state.careerEvents??[]).filter(e=>e.commander===id).map(e=>[e.id,e]))
 // Backfill readable history from originals without inventing a migration result.
 if(state.careerEvents===undefined&&!state.careerArchive)for(const run of state.tournaments??[])for(const bout of run.results)for(const e of tournamentEvents(run,bout))if(e.commander===id&&!events.has(e.id))events.set(e.id,e)
 return [...events.values()].sort((a,b)=>a.at-b.at||a.id.localeCompare(b.id))
}
export function commanderCareer(state:AcademyState,id:CommanderId){
 const officer=state.commanders[id],events=validEvents(state,id),archived=(state as AcademyState&{careerArchive?:Partial<Record<CommanderId,CommanderCareerTotals>>}).careerArchive?.[id]
 const totals={...emptyCareerTotals(),...archived,mistakes:{...archived?.mistakes},playerMeetings:{...emptyCareerTotals().playerMeetings,...archived?.playerMeetings}}
 for(const event of events)addTotals(totals,event)
 const version=currentBehavior(officer?.versions.exam),tactics:CommanderTactic[]=[]
 if(version){const baseline=fingerprintValues(version.baseline)
  for(const [field,after] of Object.entries(version.patch)){
   const key=field as EnemyNumericField,before=baseline[field]
   if(!ENEMY_FIELDS[key]||!Number.isFinite(before)||!finite(after)||before===after)continue
   tactics.push({field:key,label:ENEMY_FIELDS[key].label,direction:after>before?'higher':'lower',before,after,version:version.version,at:version.at,lessonIds:[...version.lessonIds]})
  }
 }
 const currentLessonIds=new Set(version?.lessonIds??[])
 const timeline:CareerTimelineItem[]=events.map(e=>({id:e.id,at:e.at,kind:e.outcome==='unknown'?'battle':e.outcome,title:`${e.outcome==='victory'?'Победа':e.outcome==='defeat'?'Поражение':e.outcome==='draw'?'Ничья':'Участие'} · ${e.title}`,description:e.description,reportId:e.reportId,reportSource:e.reportSource}))
 for(const [difficulty,versions] of Object.entries(officer?.versions??{}))for(const v of versions??[]){
  const previous=versions?.filter(p=>p.version<v.version).at(-1),newLessons=v.lessonIds.filter(l=>!previous?.lessonIds.includes(l))
  timeline.push({id:`behavior:${difficulty}:${v.version}`,at:v.at,kind:'lesson',difficulty,title:`${v.revokedAt?'Отменённое изменение':v.rulesVersion===ACADEMY_RULES&&difficulty==='exam'?'Проверенное изменение':'Историческое изменение'} · версия ${v.version}`,description:`${newLessons.map(l=>state.lessons.find(x=>x.id===l)?.kind).filter((k):k is LessonKind=>!!k).map(k=>TITLES[k]).join(', ')||'Персональные настройки поведения'}. ${v.verification.reason}`,lessonId:newLessons[0]})
 }
 for(const [index,r] of (officer?.rejected??[]).entries())timeline.push({id:`rejection:${index}:${r.lessonId}`,at:r.at,kind:'rejected',title:'Вариант не принят',description:r.reason,lessonId:r.lessonId})
 for(const l of state.lessons.filter(l=>l.source.commander===id))timeline.push({id:`lesson:${l.id}`,at:l.at,kind:'assignment',title:`Назначено: ${TITLES[l.kind]}`,description:l.assignment?.requiredAction??l.summary,lessonId:l.id})
 const lessons=state.lessons.filter(l=>currentLessonIds.has(l.id)),pending=state.jobs.filter(j=>j.commander===id&&['pending','running'].includes(j.state)).length
 const comparison=totals.playerMeetings
 return {commander:id,name:commanderName(id),...totals,averageVictorySeconds:totals.timedWins?totals.victorySeconds/totals.timedWins:null,tactics,styleLabel:tactics.length?tactics.slice(0,3).map(t=>`${t.label}: ${t.direction==='higher'?'усилен':'снижен'} приоритет`).join(' · '):'Личная тактика ещё формируется',confirmedLessons:lessons.length,confirmedKinds:[...new Set(lessons.map(l=>l.kind))],pending,rejected:officer?.rejected.length??0,timeline:timeline.sort((a,b)=>b.at-a.at||a.id.localeCompare(b.id)),comparison,scope:'Победы чемпионата и исходы боёв игрока показаны отдельно; исход бригады не доказывает личную вину комбата.'}
}
const COUNTER_FIELDS:Record<import('./curriculum').LegacyLessonKind,Array<EnemyNumericField>>={rear:['flank','aggression','recon'],flank:['flank','recon','coordination'],concentration:['concentration','coordination','aggression'],recon:['recon','flank','caution']}
/** Evidence-based sparring choice, never a hidden attribute/stat boost. The first
 * known leader may be provisional; no completed matches means no "strongest" claim. */
export function academyOpponentRecommendation(state:AcademyState,eligible?:CommanderId[]){
 const evidence=[...(state.playerTrainingEvidence??[])].sort((a,b)=>b.at-a.at).slice(0,12)
 const counts=Object.fromEntries(KINDS.map(k=>[k,evidence.filter(e=>e.observations.includes(k)).length])) as Record<LessonKind,number>
 const focus=[...KINDS].sort((a,b)=>counts[b]-counts[a]||KINDS.indexOf(a)-KINDS.indexOf(b))[0]
 const identified=counts[focus]>0,focusEvidence=identified?evidence.filter(e=>e.observations.includes(focus)):[]
 const seasons=state.tournaments?.filter(s=>s.difficulty==='exam'&&s.matchRules==='objective-v1'&&tournamentRulesCompatible(s))
 const season=preferredTournament(seasons?.filter(s=>s.results.length>0))??preferredTournament(seasons)
 const table=championshipTable(season),allowed=eligible?.length?new Set(eligible):null,careers=COMMANDERS.filter(c=>!allowed||allowed.has(c.id)).map(c=>commanderCareer(state,c.id))
 const ranked=careers.map(c=>{
  const standing=table.standings.find(s=>s.commander===c.commander)!,contrast=identified?c.tactics.filter(t=>COUNTER_FIELDS[legacyLesson(focus)].includes(t.field)).length:0
  const recentMeetings=evidence.filter(e=>e.opponent===c.commander).length
  return {c,standing,contrast,recentMeetings}
 }).sort((a,b)=>a.standing.place-b.standing.place||b.c.confirmedLessons-a.c.confirmedLessons||a.c.commander.localeCompare(b.c.commander))
 const competitors=ranked.filter(r=>r.standing.played>0),learned=ranked.filter(r=>r.c.confirmedLessons>0)
 // Offer a different relevant style among the three recorded leaders. A weak
 // untested profile cannot outrank a proven leader merely by owning a label.
 const pool=(competitors.length?competitors.slice(0,3):learned.length?learned:ranked)
 const preferred=[...pool].sort((a,b)=>b.contrast-a.contrast||a.recentMeetings-b.recentMeetings||a.standing.place-b.standing.place||b.c.confirmedLessons-a.c.confirmedLessons||a.c.commander.localeCompare(b.c.commander))[0]
 const selected=competitors.length||learned.length?preferred:ranked.find(c=>c.c.commander===state.selected)??preferred
 const c=selected.c,hasResults=selected.standing.played>0,hasLearning=c.confirmedLessons>0,provisional=!hasResults&&!hasLearning
 const place=competitors.findIndex(p=>p.c.commander===c.commander)+1
 return {commander:c.commander,name:c.name,difficulty:'exam' as TrainingDifficulty,provisional,focus:identified?focus:null,focusLabel:identified?TITLES[focus]:'первый контрольный бой',playerEvidence:focusEvidence.slice(0,3),comparison:c.comparison,
  evidenceLabel:hasResults?`${selected.standing.wins} побед, ${selected.standing.losses} поражений · ${selected.standing.played} матчей на максимуме`:hasLearning?`${c.confirmedLessons} подтверждённых уроков на максимуме`:'Сравнительных результатов на максимуме пока нет',
  reason:hasResults?`${c.name} — ${place===1?'лидер':'в числе трёх лидеров'} по сохранённым результатам среди выбранных комбатов.${selected.contrast?` Его проверенные приёмы помогут испытать ${TITLES[focus]}.`:''}${selected.recentMeetings===0?' Вы ещё не встречались в недавних личных боях.':''}`:hasLearning?`${c.name} получил проверенные изменения поведения; предлагаю испытать их в личном бою.`:`Предлагаю контрольный бой с ${c.name}, чтобы получить первую точку сравнения. Самый сильный соперник ещё не установлен.`,
  playerAdvice:identified?`В ${counts[focus]} из ${evidence.length} последних записей отмечен вопрос: ${TITLES[focus]}. ${focus==='rear'?'Следите за угрозой своему орудию и заранее готовьте путь отхода.':focus==='flank'?'Проверяйте края обороны и сохраняйте возможность перехватить обход.':focus==='concentration'?'Соберите ударную группу до начала атаки и сопоставьте доступные силы.':'Разведайте направление перед вводом основных сил.'} После боя сравним повторение этого эпизода.`:'Для адресной рекомендации нужен завершённый бой игрока с сохранённым разбором.',
  caution:'Рекомендация опирается на записанные бои и принятые уроки; непроверенный вариант тактики не считается мастерством.',tactics:c.tactics}
}
