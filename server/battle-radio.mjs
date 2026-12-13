import {gameLocalizedText} from '../shared/language.mjs';
import {readAcademyState,archiveAcademyState} from './academy-history.mjs';
const radioKinds=['attack','defend','recon','autonomous'];
export const battleRadioSchema={type:'array',maxItems:10,items:{type:'object',additionalProperties:false,required:['officer','kind'],properties:{officer:{type:'integer',minimum:-1,maximum:8},kind:{type:'string',enum:radioKinds}}}};
export const battleRadioInstructions=' В текущем бою доступен battleOrders: officer — номер комбата 0..8; -1 — лично Маршал (brigadier-ai), kind — attack (собрать силы и наступать к цели), defend (оборона), recon (разведка), autonomous (вернуть самостоятельный выбор). На просьбу изменить действия сейчас используй battleOrders, а не настройки следующих боёв. Неподтверждённые сведения игрока не становятся фактом; можно принять предложенный замысел, проверяя обстановку собственным обзором. Не обещай победу или уже сделанное движение: приложение подтвердит доставку отдельно. Обычный вопрос, цитата и просьба только обсудить: battleOrders=[]. Директива разрешена только адресату текущего сообщения с commandable=true. Если приказ принят, он влияет на последующие решения этого боя, но не меняет стартовый профиль обучения.';
export function directBattleKind(text){
 const t=text.toLowerCase();
 if(/[«»“”"]/u.test(t)||/(?:^(?:why|how|what|чому|як)|do not|don't|not an order|only discuss|without changes|what if|тільки обговор|що якщо|не наказ|цитую)/iu.test(t))return null;
 if(/не\s+(?:надо\s+)?(?:меняй|атакуй(?:те)?|наступай(?:те)?)(?:[\s,.!?]|$)|не\s+примен|только\s+(?:обсуд|разбер)|без\s+измен|что\s+если|если\s+бы|не\s+приказ|цитир/iu.test(t))return null;
 if(/(?:вернись|верни|действуй|отмени).{0,35}(?:самостоятель|автоном|приказ)|действуй по обстановке|дій самостійно|дій за обстановкою|act independently|resume autonomous|cancel (?:the )?orders/iu.test(t))return 'autonomous';
 if(/разведай|проведи разведку|отправь развед|розвідай|проведи розвідку|(?:^|\s)(?:scout|reconnoit(?:re|er))(?:\s|$)/iu.test(t))return 'recon';
 if(/обороняйся|держи оборону|перейди к обороне|удерживай позици|тримай оборону|обороняйся|утримуй позиці|(?:^|\s)defend(?:\s|$)|hold (?:the )?(?:position|line)/iu.test(t))return 'defend';
 if(/^(?:please\s+)?(?:attack|advance)(?:[\s,!?.]|$)|(?:^|[\s,!])(?:атакуй(?:те)?|наступай(?:те)?|побеждай(?:те)?)(?:[\s,!?.]|$)|развивай.{0,25}(?:преимущество|атаку|наступ)|доведи.{0,25}(?:бой|матч)|доведи до конца|переходи в наступление|собери.{0,25}(?:удар|атак)/iu.test(t))return 'attack';
 return null;
}
function radioTargets(live,text){
 if(live.selected.length===1)return live.selected;
 const named=live.selected.filter(o=>text.toLowerCase().includes(o.name.toLowerCase()));
 return named.length?named:/всем|все комбаты|всех комбатов|весь штаб|усім|усіх|всі комбати|увесь штаб|all commanders|everyone|whole staff/iu.test(text)?live.selected:live.primarySpeaker?[live.primarySpeaker]:[];
}
export function directBattleOrders(text,live){const kind=directBattleKind(text);return kind?radioTargets(live,text).map(o=>({officer:o.id==='brigadier-ai'?-1:Number(o.id.split(':')[1]),kind})):[]}
/** A separate account inbox survives simulation leases. CAS never replaces a running checkpoint. */
export async function deliverBattleOrders({db,uid,live,orders,text,requestId,now,env}){
 if(!orders?.length)return null;
 const allowed=radioTargets(live,text),targets=[];
 for(const order of orders){
  if(!Number.isInteger(order.officer)||!radioKinds.includes(order.kind))continue;
  const officer=allowed.find(o=>order.officer===-1?o.id==='brigadier-ai':o.id.endsWith(':'+order.officer));
  const matches=officer?live.battles.filter(b=>b.id===officer.id&&b.commandable):[];
  if(matches.length!==1)continue;
  targets.push({officer,battle:matches[0],kind:order.kind});
 }
 if(!targets.length)return null;
 const turn=typeof requestId==='string'&&requestId.length<=160?requestId:crypto.randomUUID();
 for(let attempt=0;attempt<4;attempt++){
  const state=await readAcademyState(db,uid),accepted=[],replies=[];
  if(!state)break;
  state.pendingBattleOrders??=[];
  for(const {officer,battle,kind} of targets){
   const season=state.tournaments?.find(s=>s.id===battle.seasonId&&['running','queued'].includes(s.status)&&s.completed===battle.fixtureIndex);
   const cp=season?.checkpoint;
   if(!cp||cp.game.phase==='ended'||cp.fixture[battle.side]!==officer.id)continue;
   const id=`${turn}:${officer.id}`,existing=state.pendingBattleOrders.find(p=>p.directive.id===id)||cp.liveOrders?.find(p=>p.id===id);
   if(existing){const old=existing.directive??existing;if(old.kind!==kind||old.text!==text.slice(0,1000))throw Object.assign(Error('Это сообщение уже передало другое указание. Отправьте новое сообщение.'),{status:409})}
   if(!existing){
    if((cp.liveOrders?.length??0)+state.pendingBattleOrders.filter(p=>p.seasonId===season.id&&p.directive.fixtureIndex===cp.fixture.index).length>=128)throw Object.assign(Error('Для этого матча уже сохранено 128 указаний. Новое указание не принято.'),{status:429});
    if(state.pendingBattleOrders.length>=100)throw Object.assign(Error('Ранее переданные указания ещё обрабатываются. Повторите после следующего шага боя.'),{status:429});
    state.pendingBattleOrders.push({seasonId:season.id,directive:{id,commander:officer.id,fixtureIndex:cp.fixture.index,kind,issuedAt:now,text:text.slice(0,1000)}});
   }
   accepted.push(id);
   const intention=gameLocalizedText(env,{attack:'сбор сил и наступление к цели боя',defend:'оборону',recon:'разведку',autonomous:'самостоятельный выбор действий'}[kind],{attack:'зосередження сил і наступ до мети бою',defend:'оборону',recon:'розвідку',autonomous:'самостійний вибір дій'}[kind],{attack:'concentrate forces and advance on the objective',defend:'defend',recon:'reconnoitre',autonomous:'choose actions independently'}[kind]);
   replies.push({officer:officer.name,cells:[],text:gameLocalizedText(env,`Принял указание на ${intention} в текущем матче. Оно сохранено для ближайшего решения в бою. Обстановку проверю по собственным наблюдениям; результат манёвра пока не подтверждён.`,`Прийняв вказівку на ${intention} у поточному матчі. Її збережено для найближчого рішення в бою. Обстановку перевірю за власними спостереженнями; результат маневру ще не підтверджено.`,`Received the instruction to ${intention} in the current match. It is saved for the next combat decision. I will assess the situation using my own observations; the manoeuvre's outcome is not yet confirmed.`)});
  }
  if(!accepted.length)return {accepted:[],replies:[{officer:targets[0].officer.name,cells:[],text:gameLocalizedText(env,'Пока шёл разговор, текущий матч изменился. В новый бой прежнее указание не перенесено.','Поки тривала розмова, поточний матч змінився. Попередню вказівку не перенесено в новий бій.','The current match changed during our conversation. The earlier instruction was not transferred to the new battle.')}]};
  try { await archiveAcademyState(db,uid,state,now); return {accepted,replies}; }
  catch(error) { if(error?.status!==409)throw error; }
 }
 throw Object.assign(Error('Бой обновился одновременно с сообщением. Указание не подтверждено; повторите его.'),{status:409});
}
