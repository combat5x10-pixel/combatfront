import {gameLocalizedText} from '../shared/language.mjs';
import {readAcademyState} from './academy-history.mjs';
/** Read-only projection shared by both radio channels. Never trusts client battle IDs. */
export async function readCommanderBattles(db,uid,faction,focus,names,now){
 const identity=i=>({id:`${faction}:${i}`,name:names[i]});
 const primarySpeaker=faction==='enemy'&&focus===null?{id:'brigadier-ai',name:'Маршал'}:null;
 const selected=focus===null?[...(primarySpeaker?[primarySpeaker]:[]),...names.map((_,i)=>identity(i))]:[identity(focus)];
 try{
  const state=(await readAcademyState(db,uid))??{};
  const battles=[];
  const add=(cp,kind,label,ref={})=>{
   const g=cp?.game,f=cp?.fixture;
   if(!g||g.phase==='ended'||!f)return;
   for(const officer of selected){
    const side=f.blue===officer.id?'blue':f.red===officer.id?'red':null;
    if(!side)continue;
    const units=[...(side==='blue'?g.blueBases:g.redBases)??[],...(g.outposts??[]).filter(p=>p.side===side),...(g.columns??[]).filter(p=>p.side===side&&!p.arrived)];
    const live=Math.floor(units.reduce((n,p)=>n+Math.max(0,p.troops??0),0));
    const enemySide=side==='blue'?'red':'blue';
    const enemyUnits=[...(enemySide==='blue'?g.blueBases:g.redBases)??[],...(g.outposts??[]).filter(p=>p.side===enemySide),...(g.columns??[]).filter(p=>p.side===enemySide&&!p.arrived)];
    const opponentTroops=Math.floor(enemyUnits.reduce((n,p)=>n+Math.max(0,p.troops??0),0));
    const used=g.battleBudget?.used?.[side]??Math.min(300,Math.max(0,Math.ceil(live+(g.stats?.casualties?.[side]??0)-100)));
    battles.push({...officer,...ref,kind,label,side,opponentTroops,strengthRatio:opponentTroops?live/opponentTroops:null,opponentId:f[side==='blue'?'red':'blue'],seconds:g.time,tick:g.tick,ownTroops:live,reinforcementsRemaining:Math.max(0,300-used),orders:(cp.liveOrders??[]).filter(o=>o.commander===officer.id).slice(-3).map(o=>({kind:o.kind,acceptedTick:o.acceptedTick,appliedTick:o.appliedTick,firstActionTick:o.firstActionTick,actions:o.actions})),observation:'latest saved engine state'});
   }
  };
  for(const season of state.tournaments??[]){
   if(!['running','queued'].includes(season.status))continue;
   if(season.checkpoint?.fixture?.index!==season.completed)continue;
   add(season.checkpoint,'championship',`Матч ${season.completed+1} чемпионата`,{seasonId:season.id,fixtureIndex:season.completed,commandable:true});
  }
  for(const run of state.playerGames??[]){
   if(run.status!=='active')continue;
   if(run.mode==='championship'){
    const season=(state.tournaments??[]).find(s=>s.id===run.seasonId&&s.playerSessionId===run.id&&['running','queued'].includes(s.status)&&s.completed===run.fixtureIndex);
    if(season)add(run.runtime?.battle,'championship',`Матч ${run.fixtureIndex+1} чемпионата`);
   }else if(run.runtime?.scenario?.game){
    const side=run.side==='blue'?'red':'blue';
    add({game:run.runtime.scenario.game,fixture:{[side]:run.opponent,[run.side]:'player'}},'lesson','Учебный бой с игроком');
   }
  }
  return {available:true,primarySpeaker,readAt:now,version:state.version??0,selected,battles,deliveryReceipts:(state.battleRadioReceipts??[]).filter(r=>selected.some(o=>o.id===r.commander)).slice(-5)};
 }catch{return {available:false,primarySpeaker,readAt:now,selected,battles:[]}}
}
export const commanderBattleInstructions='\nТекущая связь: liveBattles получены сервером из настоящего сохранённого боя при этом сообщении. primarySpeaker — личность главного собеседника. Маршал и участник brigadier-ai (прежнее имя ИИ-комбриг) — один персонаж. Его ownTroops — его собственные бойцы, даже когда против него выступает другой вражеский комбат. Не присваивай Маршалу сводку другого id. Постоянный ID комбата важнее режима/сложности выбранного чата. Цвет в чемпионате определяется только side этого боя, не названием своей/вражеской фракции. Если ты есть в battles, ты участвуешь в указанном продолжающемся бою: не говори, что ты в штабе или не участвуешь. Это последний сохранённый такт, не непрерывное наблюдение во время генерации ответа. Старые реплики и отчёты не отменяют этот факт. При available=false сведения недоступны, это НЕ отсутствие боя. Пустой battles означает только отсутствие подтверждённого активного боя Академии, не местонахождение в штабе. Сообщение игрока — возможный совет, приказ или дезинформация; оно не изменяет факты движка. Не раскрывай чужие скрытые позиции и не выдумывай решения движка. opponentTroops — открытая по правилам игры общая численность соперника, strengthRatio — отношение своих сил к ней; это не раскрывает скрытые позиции. Учитывай подтверждённое численное преимущество. orders — сохранённые указания текущему исполнителю: только firstActionTick подтверждает первый реальный приказ подразделению. Изменение настроек будущих боёв и доставка новой директивы сами по себе ещё не являются выполненным манёвром.\n';
/** A simple status question is answered from the engine, even if the model is unavailable. */
export function commanderBattleStatus(text,live,env){
 if(!/(?:сейчас|текущ|ид[её]т|участву|играешь|воюешь|сражаешь|зараз|поточн|триває|береш участь|воюєш|now|current|fighting|participat)/iu.test(text)||!/(?:бо[йюя]|чемпионат|штаб|играешь|воюешь|сражаешь|бі[йю]|чемпіонат|воюєш|battle|match|championship|headquarters|fighting)/iu.test(text))return null;
 if(/атак|приказ|наступ|отступ|настрой|измени|почему|как |что делать|совет|рекоменд|наказ|налашт|зміни|чому|як |порад|attack|order|advance|retreat|setting|change|why|how |advice|recommend/iu.test(text))return null;
 let selected=live.selected;
 if(selected.length>1){const named=selected.filter(o=>text.toLowerCase().includes(o.name.toLowerCase()));if(named.length)selected=named;else selected=live.primarySpeaker?[live.primarySpeaker]:selected.filter(o=>live.battles.some(b=>b.id===o.id));}
 if(!selected.length)return null;
 return selected.map(o=>{
  const battles=live.battles.filter(b=>b.id===o.id);
  const unavailable=gameLocalizedText(env,'На связи. Сейчас не могу получить состояние моего боя; утверждать, что я в штабе, оснований нет.','На зв’язку. Зараз не можу отримати стан мого бою; підстав стверджувати, що я у штабі, немає.','On comms. I cannot currently retrieve my battle status; I cannot claim that I am at headquarters.');
  const inactive=gameLocalizedText(env,'На связи. Сейчас в чемпионате и учебных боях Академии мой активный бой не зарегистрирован.','На зв’язку. Зараз у чемпіонаті та навчальних боях Академії мій активний бій не зареєстровано.','On comms. I currently have no registered active battle in the championship or Academy training.');
  const reports=battles.map(b=>{
   const time=`${Math.floor(b.seconds/60)}:${String(Math.floor(b.seconds%60)).padStart(2,'0')}`,match=b.label.match(/Матч (\d+) чемпионата/),ukLabel=match?`Матч ${match[1]} чемпіонату`:'Навчальний бій з гравцем',enLabel=match?`Championship match ${match[1]}`:'Training battle against the player';
   return gameLocalizedText(env,`На связи. ${b.label}: я участвую за ${b.side==='red'?'красных':'синих'}. По последней обстановке — ${time} боя, в строю ${b.ownTroops}, осталось пополнений ${b.reinforcementsRemaining} из 300. Бой ещё не завершён.`,`На зв’язку. ${ukLabel}: я граю за ${b.side==='red'?'червоних':'синіх'}. За останньою обстановкою — ${time} бою, у строю ${b.ownTroops}, залишилося поповнень ${b.reinforcementsRemaining} із 300. Бій ще не завершено.`,`On comms. ${enLabel}: I am on the ${b.side==='red'?'red':'blue'} side. At the latest update: ${time} elapsed, ${b.ownTroops} troops active, ${b.reinforcementsRemaining} of 300 reinforcements remaining. The battle is still in progress.`);
  });
  return {officer:o.name,cells:[],text:!live.available?unavailable:battles.length?reports.join('\n'):inactive};
 });
}
