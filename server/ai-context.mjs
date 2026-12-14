import {doctrineReviewContext,doctrineReviewInstructions} from './doctrine-library.mjs';
// Working context only. Archives, saved orders and experience records are never edited.
const contextBytes=v=>new TextEncoder().encode(JSON.stringify(v)).length;
const contextNote='Это выборка, не полная запись. Пропуски не доказывают отсутствия событий. Не придумывай недостающие причины; полный отчёт остаётся в архиве.';
const contextSkip=new Set(['frames','rawFrames','replay','snapshot','recording','adjacency']);

export const COMMANDER_INITIAL_BYTES=110000;
/** RO numbers in player language are 1-based; saved districts are 0-based. */
export function commanderContextDistrict(text){
 const found=[...String(text??'').matchAll(/(?:\bRO|РО|район(?:е|а|у|ом)?(?:\s+обороны)?)\s*[-–—№:]?\s*0?([1-9])(?!\d)/giu)].map(m=>Number(m[1])-1);
 const unique=[...new Set(found)];return unique.length===1?unique[0]:null;
}

/** Budget the complete initial request rather than each source independently.
 * Keep whole JSON sections, exact numeric plans and the complete current query.
 * Omitted report sections remain addressable by the archive reader. */
export function commanderAIInput({prompt,context,history=[],text,schema,maxBytes=COMMANDER_INITIAL_BYTES,focus=null}){
 const messages=history.filter(m=>m&&['user','assistant'].includes(m.role)&&typeof (m.content??m.text)==='string').map(m=>({role:m.role,content:m.content??m.text}));
 const inputFor=(value,conversation)=>[{role:'developer',content:prompt+'\nAuthoritativeContext:\n'+JSON.stringify(value)},...conversation,{role:'user',content:text}];
 const size=(value,conversation)=>contextBytes({input:inputFor(value,conversation),schema})+1024;
 if(size(context,messages)<=maxBytes)return inputFor(context,messages);
 const {report,maps,persistentMemory,rememberedConversation,...required}=context;
 const omitted=[],packed={...required,contextCoverage:{omitted,note:'Начальный контекст ограничен по объёму. Пропуск раздела не означает отсутствие записи. Сохранённые материалы не удалены. '+(report?'Используй inspect для нужного раздела или эпизода и проверяй доступность по ответу архива.':'Бой не приложен; доступность его материалов здесь не проверялась.')}};
 if(required.profile){const {standing,...profile}=required.profile;packed.profile=profile;if(standing?.length)omitted.push('profile.standing');}
 if(report){
  packed.report=Object.fromEntries(Object.entries(report).filter(([,v])=>v===null||['string','number','boolean'].includes(typeof v)));
  const enemyBrigade=report.focusedPerspective==='enemy'&&report.enemyDebrief;
  const reportPath=key=>key==='executionSummary'?(enemyBrigade?'enemyDebrief.operationResults':'operationResults'):key==='causalAnalysis'?(report.count===1||report.battleMode==='battalion'?(report.focusedPerspective==='enemy'?'enemyTactical.investigation':'tactical.investigation'):(enemyBrigade?'enemyDebrief.brigadeInvestigation':'brigadeInvestigation')):key;
  packed.report.archive={source:context.selection?.mode==='battalion'?'enemy-reports':'reports',id:report.id,candidatePaths:[...new Set(Object.keys(report).filter(k=>report[k]&&typeof report[k]==='object').map(reportPath))],read:{kind:'report',path:''},note:'Это возможные пути исходных разделов. Фактические поля и их наличие проверь чтением корня отчёта.'};
  packed.report.evidenceNote=contextNote+' Не проси игрока присылать доступные материалы повторно: прочитай нужный путь в архиве.';
 }
 const selected=focus??commanderContextDistrict(text);
 packed.maps=maps?[]:undefined;
 if(persistentMemory)packed.persistentMemory={...persistentMemory,officers:Object.fromEntries(Object.entries(persistentMemory.officers??{}).map(([id,{recent,...totals}])=>[id,totals])),studiedLessons:[]};
 const conversation=[];
 // Reserve room for exact paths of sections left in the archive.
 const fits=()=>size(packed,conversation)<=maxBytes-1800;
 const section=(owner,key,value,path)=>{
  if(value===undefined)return;
  const before=owner[key];owner[key]=value;
  if(fits())return true;
  if(before===undefined)delete owner[key];else owner[key]=before;
  omitted.push(path);return false;
 };
 // Human explanations can be shortened explicitly; coordinates, enums, IDs and
 // every numeric setting remain exact. This never changes the saved profile.
 if(!fits()&&packed.profile){
  const explanationKeys=new Set(['intent','summary','description']);
  const trim=(value,path)=>{
   if(Array.isArray(value))return value.map((v,i)=>trim(v,path+'.'+i));
   if(!value||typeof value!=='object')return value;
   return Object.fromEntries(Object.entries(value).map(([key,v])=>{
    if(explanationKeys.has(key)&&typeof v==='string'&&v.length>240){omitted.push(path+'.'+key+' (часть пояснения)');return [key,v.slice(0,240)+' [пояснение сокращено; параметры сохранены]'];}
    return [key,trim(v,path+'.'+key)];
   }));
  };
  packed.profile=trim(packed.profile,'profile');
 }
 // Repeated coordinate arrays are encoded losslessly only if the required core
 // alone exceeds budget. Never sample targets or substitute default settings.
 if(!fits()&&packed.profile){
  const coordinateArrays={},byValue=new Map();
  const intern=value=>{
   if(Array.isArray(value)){
    if(value.length>=8&&value.every(p=>p&&Number.isInteger(p.col)&&Number.isInteger(p.row)&&Object.keys(p).every(k=>k==='col'||k==='row'))){
     const key=JSON.stringify(value);let id=byValue.get(key);if(!id){id='coordinates'+byValue.size;byValue.set(key,id);coordinateArrays[id]=value.map(p=>[p.col,p.row]);}return {coordinateArrayRef:id};
    }
    return value.map(intern);
   }
   return value&&typeof value==='object'?Object.fromEntries(Object.entries(value).map(([k,v])=>[k,intern(v)])):value;
  };
  packed.profile=intern(packed.profile);packed.coordinateArrays=coordinateArrays;
  packed.coordinateArrayEncoding='coordinateArrayRef заменяет только массив координат без потерь: каждая строка [col,row] из coordinateArrays[id] означает {col,row}. Все цели и порядок сохранены. При orders верни обычный полный массив объектов.';
 }
 const orderedMaps=[...(maps??[])].sort((a,b)=>Number(b.district===selected)-Number(a.district===selected));
 for(const map of orderedMaps.filter(m=>m.district===selected)){
  packed.maps.push(map);if(!fits()){packed.maps.pop();omitted.push('maps.'+map.district);}
 }
 for(const key of ['battlePhases','causalAnalysis','strengthTimeline','executionSummary','battle','tactical','enemyTactical','insights'])if(report&&Object.hasOwn(report,key))section(packed.report,key,report[key],'report.'+key);
 // Keep complete recent messages rather than cutting text or serialized JSON.
 for(const message of messages.slice(-4).reverse()){
  conversation.unshift(message);if(!fits()){conversation.shift();omitted.push('history.older');break;}
 }
 if(messages.length>conversation.length&&!omitted.includes('history.older'))omitted.push('history.older');
 if(persistentMemory){
  section(packed.persistentMemory,'studiedLessons',persistentMemory.studiedLessons,'persistentMemory.studiedLessons');
  const officers=Object.entries(persistentMemory.officers??{}).sort(([a],[b])=>Number(b===String(selected)||b==='staff')-Number(a===String(selected)||a==='staff'));
  for(const [id,person] of officers)section(packed.persistentMemory.officers[id],'recent',person.recent,'persistentMemory.officers.'+id+'.recent');
 }
 if(report)for(const [key,value] of Object.entries(report))if(value&&typeof value==='object'&&!Object.hasOwn(packed.report,key)&&!omitted.includes('report.'+key))section(packed.report,key,value,'report.'+key);
 for(const map of orderedMaps.filter(m=>m.district!==selected)){
  packed.maps.push(map);
  if(!fits()){
   packed.maps.pop();const {cells,story,closedEdges,crossings,...identity}=map;
   const summary={...identity,partialTerrain:true,omittedCellCount:cells?.length??0,omittedPaths:['cells','closedEdges','crossings'],evidenceNote:'Детальная местность этого РО не передана. Не выдумывай проходимость или маршрут.'};
   packed.maps.push(summary);if(!fits())packed.maps.pop();omitted.push('maps.'+map.district);
  }
 }
 section(packed,'rememberedConversation',rememberedConversation,'rememberedConversation');
 if(size(packed,conversation)>maxBytes)throw Object.assign(new Error('Текущий план слишком велик для безопасного разбора. Действующие настройки не изменены; требуется уменьшить служебный контекст.'),{status:413,code:'commander_initial_context_budget'});
 return inputFor(packed,conversation);
}
export const strengthAnalysisInstructions=' Начинай разбор словами «Вы победили потому что…» или «Вы потерпели поражение потому что…», если запись подтверждает объяснение. Сначала дай связный вывод из конкретных факторов, затем доказывай его ключевыми эпизодами. Отдельно называй сильные действия и слабые решения независимо от победы или поражения. Не превращай локальную удачу проигравшей стороны в причину её поражения. Координаты и время — ссылки на доказательства, не содержание вывода. Не придумывай окружение, подавление базы, остановку пополнения или обнаружение группы без соответствующих событий. При досрочном выходе или отсутствующей записи честно обозначай эту особенность. Назови наиболее обоснованный фактор исхода: какое решение изменило возможности сторон, почему оно сработало и какие факты это подтверждают. Выход к артиллерии — завершение последовательности, а не самодостаточное объяснение. report.causalAnalysis содержит проверенные по записи гипотезы: supported — поддержана перечисленными наблюдениями, contradicted — противоречит им, insufficient — данных недостаточно. Это не доказательство единственной причины и не результат контрфактического прогона. Отделяй подтверждённый тактический эффект от вероятного вклада в конечный исход. Смена идентификатора группы при слиянии сама по себе не опровергает уже наблюдённый манёвр. Если единственная причина не доказана, назови наиболее обоснованный вклад и его основания; не начинай ответ общим отказом от анализа или технической формулировкой о непрерывной связи. Существенные альтернативы и ограничения поясняй после содержательного вывода. Различай прямой урон, обеспечивающий и позиционный вклад; общий размен не присваивай одной группе. Выход 75% из контакта классифицируй по направлению и последствиям, не автоматически как отступление. Не подменяй вывод просьбой игроку самому разобрать уже доступные приказы. Не объявляй плохой исход или потери дисциплинарным нарушением или преступлением. Если report.strengthTimeline передан, это общая численность каждой стороны во всём бою: базы, поле, тыловой резерв и войска в пути считаются вместе один раз. В samples числа идут по sampleColumns; blue/red — цвета сторон, report.side — сторона игрока. Это не численность одного РО и не вероятность победы. Переброска войск внутри стороны сама по себе общий итог не меняет. moments — кандидаты для исследования, а не доказанные переломы. Причины могут возникать до окна потерь; используй начало причинного эпизода. Потери считай по разности накопленных casualties, если они доступны; изменение общего числа — чистый итог потерь и пополнения, а не автоматически потери. Учитывай coverage, пропуски и сокращение samples/events: не утверждай, что видел весь повтор или все перемещения. Не требуй у игрока заново данные, уже переданные здесь. Разбор боя «Комбат» строй по четырём фазам: 1) старт обеих сторон — кто получил преимущество и за счёт чего; 2) первое столкновение — какие атаки и обороны каждой стороны удались по направлениям и благодаря чему; 3) переломные моменты — где и благодаря чему менялись соотношение сил, контроль направлений, эффект артиллерии или ввод резерва; 4) финал — с чем стороны подошли к финалу, как действовали в нём и что принесло победу или поражение. Доказательства бери из report.battlePhases (детерминированные факты с числами и порогами), causalAnalysis и strengthTimeline; без battlePhases восстанавливай фазы по доступной записи и отмечай пробелы. Захват или уничтожение орудия — обязательное условие завершения каждого решённого боя: не называй его выводом или причиной и не пиши фраз вроде «бой завершился захватом орудия» или «победила сторона, захватившая артиллерию»; объясняй, как победитель к этому пришёл. Не пиши тавтологий и общих фраз без чисел и причин.'+doctrineReviewInstructions;

/** Keep a hypothesis and its supporting AND contradicting evidence together.
 * Generic array sampling must not turn a qualified finding into a bare claim. */
export function aiInvestigation(investigation,{focus=null,maxBytes=10000}={}){
 if(!investigation||![1,2,3].includes(investigation.revision)||!Array.isArray(investigation.hypotheses))return null;
 const clip=(v,n=700)=>typeof v==='string'?v.slice(0,n)+(v.length>n?' [сокращено]':''):v;
 const selected=investigation.mainHypothesisId??investigation.mainFactorId??null;
 const all=investigation.hypotheses.filter(h=>h&&['supported','contradicted','insufficient'].includes(h.status)&&(focus===null||h.sector==null||h.sector===focus));
 const factors=new Set(investigation.outcomeFactorIds??[]);
 const ranked=[...all].sort((a,b)=>Number(b.id===selected)-Number(a.id===selected)||Number(factors.has(b.id))-Number(factors.has(a.id)));
 const make=(count,chars)=>{
  const hypotheses=ranked.slice(0,count).map(h=>({id:h.id,mechanism:h.mechanism,status:h.status,claim:clip(h.claim,chars),reason:clip(h.reason,chars),
   evidenceIds:h.evidenceIds??[],counterEvidenceIds:h.counterEvidenceIds??[],missingEvidence:(h.missingEvidence??h.missing??[]).map(x=>clip(x,chars)),
   evidence:(h.evidence??[]).map(x=>typeof x==='string'?clip(x,chars):x),counterEvidence:(h.counterEvidence??[]).map(x=>typeof x==='string'?clip(x,chars):x),
   episodeId:h.episodeId,sector:h.sector,side:h.side,favorable:h.favorable,start:h.start??h.startSeconds,end:h.end??h.endSeconds,eventIds:h.eventIds,forceIds:h.forceIds,outcomeLinked:h.outcomeLinked,outcomeConfidence:h.outcomeConfidence,measurements:h.measurements}));
  const ids=new Set(hypotheses.flatMap(h=>[...h.evidenceIds,...h.counterEvidenceIds]));
  const evidence=(investigation.evidence??[]).filter(e=>ids.has(e.id)).map(e=>({...e,description:clip(e.description,chars)}));
  const episodeIds=new Set(hypotheses.map(h=>h.episodeId));
  const episodes=(investigation.episodes??[]).filter(e=>episodeIds.has(e.id)).map(e=>({id:e.id,startSeconds:e.startSeconds,endSeconds:e.endSeconds,side:e.side,entityIds:e.entityIds,cell:e.cell,mechanism:e.mechanism,evidenceIds:e.evidenceIds}));
  return {revision:investigation.revision,headline:clip(investigation.headline,chars),mainHypothesisId:hypotheses.some(h=>h.id===selected)?selected:null,outcomeFactorIds:hypotheses.filter(h=>factors.has(h.id)).map(h=>h.id),hypotheses,evidence,episodes,
   limitations:(investigation.limitations??investigation.gaps??[]).slice(0,10).map(x=>clip(x,chars)),omittedHypotheses:all.length-hypotheses.length,
   evidenceNote:'Гипотезы проверены по наблюдаемым игровым событиям. Контрфактические прогоны не выполнены; отсутствие события в выборке не доказывает его отсутствия в бою.'};
 };
 for(const [count,chars] of [[6,700],[4,500],[2,300],[1,180]]){const value=make(count,chars);if(contextBytes(value)<=maxBytes)return value;}
 return {revision:investigation.revision,mainHypothesisId:null,hypotheses:[],evidence:[],episodes:[],omittedHypotheses:all.length,limitations:['Пакет доказательств не уместился; причинный вывод не передан.']};
}

/** The troop curve has its own budget: generic array sampling must not erase its peaks. */
export function aiStrengthTimeline(timeline,maxBytes=18000){
 if(timeline?.revision!==1||timeline.scope!=='total-troops'||!Array.isArray(timeline.samples))return null;
 const finite=v=>typeof v==='number'&&Number.isFinite(v);
 const valid=s=>s&&finite(s.seconds)&&finite(s.blue)&&finite(s.red)&&s.blue>=0&&s.red>=0;
 const tuple=s=>[s.seconds,s.blue,s.red,finite(s.blueLosses)?s.blueLosses:null,finite(s.redLosses)?s.redLosses:null];
 const all=timeline.samples.filter(valid).sort((a,b)=>a.seconds-b.seconds);
 const moments=(Array.isArray(timeline.moments)?timeline.moments:[]).filter(m=>valid(m.before)&&valid(m.after)).slice(0,6);
 const cut=(s,n)=>typeof s==='string'?s.slice(0,n)+(s.length>n?' [сокращено]':''):undefined;
 const choose=limit=>{
  if(all.length<=limit)return all;
  const indices=new Set([0,all.length-1]);
  for(const metric of [s=>s.blue,s=>s.red,s=>s.blue-s.red,s=>(s.blue+s.red?s.blue/(s.blue+s.red):.5)]){
   let lo=0,hi=0;for(let i=1;i<all.length;i++){if(metric(all[i])<metric(all[lo]))lo=i;if(metric(all[i])>metric(all[hi]))hi=i;}indices.add(lo);indices.add(hi);
  }
  for(const m of moments)for(const s of [m.before,m.after]){const i=all.findIndex(x=>x.seconds===s.seconds);if(i>=0)indices.add(i);}
  const jumps=all.slice(1).map((s,i)=>({i:i+1,d:Math.abs((s.blue-s.red)-(all[i].blue-all[i].red))})).sort((a,b)=>b.d-a.d);
  for(const {i} of jumps){if(indices.size>=limit/2)break;indices.add(i-1);indices.add(i);}
  for(let i=1;indices.size<limit&&i<limit*4;i++)indices.add(Math.round(i*(all.length-1)/(limit*4)));
  return [...indices].sort((a,b)=>a-b).map(i=>all[i]);
 };
 for(const [pointLimit,eventLimit,chars] of [[320,8,220],[256,6,140],[160,4,100],[80,2,70],[40,0,50]]){
  const samples=choose(pointLimit);
  const result={revision:1,scope:'total-troops',sampleColumns:['seconds','blue','red','blueCasualties','redCasualties'],samples:samples.map(tuple),
   sourceFrames:timeline.sourceFrames,startSeconds:timeline.startSeconds,endSeconds:timeline.endSeconds,maxGapSeconds:timeline.maxGapSeconds,sampleIntervalSeconds:timeline.sampleIntervalSeconds,counting:timeline.counting,
   coverage:timeline.coverage?{complete:timeline.coverage.complete,eventsAvailable:timeline.coverage.eventsAvailable,eventsComplete:timeline.coverage.eventsComplete,notes:(timeline.coverage.notes??[]).slice(0,6).map(s=>cut(s,220)),gaps:(timeline.coverage.gaps??[]).slice(0,12),omittedGaps:Math.max(0,(timeline.coverage.gaps?.length??0)-12),droppedFrames:timeline.coverage.droppedFrames,droppedEvents:timeline.coverage.droppedEvents}:undefined,
   compacted:!!timeline.compacted||samples.length<all.length,omittedReportSamples:all.length-samples.length,
   moments:moments.map(m=>{const events=Array.isArray(m.events)?m.events:[];return {id:cut(m.id,100),startSeconds:m.startSeconds,seconds:m.seconds,endSeconds:m.endSeconds,before:tuple(m.before),after:tuple(m.after),title:cut(m.title,180),description:cut(m.description,400),evidenceStartSeconds:m.evidenceStartSeconds,evidenceEndSeconds:m.evidenceEndSeconds,limitedEvidence:m.limitedEvidence,eventsAvailable:m.eventsAvailable,eventsOmitted:(m.eventsOmitted??0)+Math.max(0,events.length-eventLimit),events:contextSample(events,eventLimit).slice(0,eventLimit).map(e=>({seconds:e.seconds,side:e.side,label:cut(e.label,chars)}))};}),
   omittedMoments:Math.max(0,(timeline.moments?.length??0)-moments.length),evidenceNote:'Общая численность, не поле отдельно. Точки и окна анализа получены из записи; сокращённая кривая и выбранные события не являются полным повтором. Совпадение во времени не доказывает причинность.'};
  if(contextBytes(result)<=maxBytes)return result;
 }
 return {revision:1,scope:'total-troops',sampleColumns:['seconds','blue','red','blueCasualties','redCasualties'],samples:all.length?[tuple(all[0]),tuple(all.at(-1))]:[],omittedReportSamples:Math.max(0,all.length-2),evidenceNote:'Детальная численность не уместилась в контекст. Доступны только начало и конец; причины изменений не установлены.'};
}
function contextSample(items,limit){
 if(items.length<=limit)return items;
 const indices=new Set([0,items.length-1]);
 // Preserve phase changes and maxima before evenly spaced samples.
 let peak=0;for(let i=1;i<items.length;i++)if((items[i]?.occupied??0)>(items[peak]?.occupied??0))peak=i;
 indices.add(peak);
 for(let i=1;i<items.length&&indices.size<limit;i++)if(items[i]?.phase&&items[i].phase!==items[i-1]?.phase)indices.add(i);
 for(let i=1;indices.size<limit&&i<limit*2;i++)indices.add(Math.round(i*(items.length-1)/(limit*2)));
 return [...indices].sort((a,b)=>a-b).map(i=>items[i]);
}
/** Whole JSON objects under an aggregate UTF-8 budget, with explicit omitted counts. */
export function boundedAIContext(value,maxBytes=32000){
 if(value==null)return value;
 const visit=(v,limit,chars,depth=0)=>{
  if(typeof v==='string')return v.length>chars?v.slice(0,chars)+' [сокращено]':v;
  if(Array.isArray(v)){const chosen=contextSample(v,limit);return [...chosen.map(x=>visit(x,limit,chars,depth+1)),...(chosen.length<v.length?[{omitted:v.length-chosen.length}]:[])];}
  if(v&&typeof v==='object')return Object.fromEntries(Object.entries(v).filter(([k])=>!contextSkip.has(k)).map(([k,x])=>[k,depth>12?null:visit(x,limit,chars,depth+1)]));
  return v;
 };
 for(const [limit,chars] of [[32,1800],[16,1200],[9,800],[6,500],[4,300],[3,160]]){
  const result={...visit(value,limit,chars),evidenceNote:contextNote};
  if(contextBytes(result)<=maxBytes)return result;
 }
 // Pathological old records must not make the whole chat unavailable.
 const result={evidenceNote:contextNote,omittedFields:[]};
 for(const [key,entry] of Object.entries(visit(value,3,160))){
  if(contextBytes({...result,[key]:entry})<maxBytes-1500)result[key]=entry;else result.omittedFields.push(key);
 }
 return result;
}

/** Counters for every officer; detailed episodes once per battle, scoped to the speaker. */
export function aiMemory(memory,{focus=null,maxBytes=16000}={}){
 if(!memory)return memory;
 const officers={};
 for(const [id,person] of Object.entries(memory.officers??{})){
  const {recent=[],...totals}=person;
  officers[id]={...totals,recent:recent.slice(0,3).map(e=>({id:e.id,finishedAt:e.finishedAt,outcome:e.outcome,known:e.known}))};
 }
 const result={revision:memory.revision,mode:memory.mode,faction:memory.faction,officers,migrating:memory.migrating,source:memory.source,evidenceNote:contextNote};
 const key=focus===null?'staff':String(focus),recent=memory.officers?.[key]?.recent?.slice(0,3)??[];
 const remaining=Math.max(1000,maxBytes-contextBytes(result)-1500);
 if(officers[key])officers[key].recent=recent.map(({operations,...episode})=>boundedAIContext({...episode,operations:operations?.map(({timeline,...op})=>op)},Math.floor(remaining/Math.max(1,recent.length))));
 const lessons=boundedAIContext({lessons:(memory.studiedLessons??[]).slice(0,6)},Math.max(1000,maxBytes-contextBytes(result)-100));
 return {...result,studiedLessons:lessons.lessons??[]};
}

/** Prioritize the requested district without losing the overall outcome or the other side. */
export function aiReport(report,{focus=null,faction='friendly'}={}){
 if(!report)return report;
 const preferred=faction==='enemy'&&report.enemyDebrief?report.enemyDebrief:report;
 const scope=source=>Object.fromEntries(Object.entries(source).filter(([k])=>k!=='enemyDebrief').map(([k,v])=>[k,Array.isArray(v)&&focus!==null&&v.some(x=>Number.isInteger(x?.sector))?v.filter(x=>x.sector===focus):v]));
 const {enemyDebrief,terrain,strengthTimeline,...rawBase}=report;
 const strip=s=>s?Object.fromEntries(Object.entries(s).filter(([k])=>k!=='investigation'&&k!=='brigadeInvestigation'&&k!=='phases'&&k!=='doctrine')):s;
 const base={...strip(rawBase),...(rawBase.tactical?{tactical:strip(rawBase.tactical)}:{}),...(rawBase.enemyTactical?{enemyTactical:strip(rawBase.enemyTactical)}:{})};
 const investigation=report.battleMode==='battalion'||report.count===1?(faction==='enemy'?report.enemyTactical:report.tactical)?.investigation:preferred.brigadeInvestigation;
 const causalAnalysis=aiInvestigation(investigation,{focus});
 const strength=aiStrengthTimeline(strengthTimeline);
 // The four-phase review keeps its own budget; generic sampling must not cut it.
 const phases=(faction==='enemy'?report.enemyTactical:report.tactical)?.phases,battlePhases=phases?.revision===1&&phases.text?{...phases,evidenceNote:'Детерминированный разбор по фазам: факты и пороги вычислены по записи боя.'}:null;
 // Doctrinal review (revision 1) with only the library entries it cites; absent on older reports.
 const doctrineReview=doctrineReviewContext((faction==='enemy'?report.enemyTactical:report.tactical)?.doctrine);
 const compactTerrain=terrain?{...terrain,cellLegend:['reference','passable','elevation','speed','protection','artilleryProtection','observation','communications'],allPoints:(terrain.allPoints??[]).map(c=>[c.reference,c.passable?1:0,c.elevation,c.speed,c.protection,c.artilleryProtection,c.observation,c.communications]),closedEdges:(terrain.closedEdges??[]).map(e=>[e.a.reference,e.b.reference]),crossings:(terrain.crossings??[]).map(e=>[e.a.reference,e.b.reference,e.name,e.forwardSpeed,e.reverseSpeed,e.exposure])}:undefined;
 return {...boundedAIContext({...scope(base),...(enemyDebrief?{enemyDebrief:scope(strip(enemyDebrief))}:{}),focusedPerspective:faction,focusedDistrict:focus,
  // Essential exact numeric outcomes and timing survive deep evidence shortening.
  executionSummary:(preferred.operationResults??[]).filter(o=>focus===null||o.sector===focus).map(({timeline,...o})=>o)},42000-(battlePhases?contextBytes(battlePhases)+40:0)-(doctrineReview?contextBytes(doctrineReview)+40:0)-(strength?contextBytes(strength)+40:0)-(causalAnalysis?contextBytes(causalAnalysis)+40:0)),...(battlePhases?{battlePhases}:{}),...(doctrineReview?{doctrineReview}:{}),...(strength?{strengthTimeline:strength}:{}),...(causalAnalysis?{causalAnalysis}:{}),...(compactTerrain?{terrain:compactTerrain}:{})};
}
