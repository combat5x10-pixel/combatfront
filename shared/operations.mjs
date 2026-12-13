// Executable doctrine shared by the server compiler and the deterministic simulation.
export const DEFAULT_DECISION_MS=800;
export const operationTemplate=()=>({rows:[9,10],columns:[0,1,2,3,4,5,6,7,8,9],cells:[],coveragePercent:80,coverageBasis:'all',squadMin:7,squadMax:15,advanceAfter:'never',attackPercent:50,artillery:'observed',target:null,experimental:true});
const opCell=p=>p&&Number.isInteger(p.col)&&p.col>=0&&p.col<10&&Number.isInteger(p.row)&&p.row>=0&&p.row<20;
const opArray=(v,max)=>Array.isArray(v)&&v.length>0&&v.length<=max&&new Set(v).size===v.length&&v.every(n=>Number.isInteger(n)&&n>=0&&n<max);
export function validOperation(p){return !!p&&opArray(p.rows,20)&&opArray(p.columns,10)&&Array.isArray(p.cells)&&p.cells.length<=200&&p.cells.every(opCell)&&new Set(p.cells.map(c=>`${c.col},${c.row}`)).size===p.cells.length&&Number.isInteger(p.coveragePercent)&&p.coveragePercent>=1&&p.coveragePercent<=100&&['all','passable'].includes(p.coverageBasis)&&Number.isInteger(p.squadMin)&&p.squadMin>=1&&p.squadMin<=100&&Number.isInteger(p.squadMax)&&p.squadMax>=p.squadMin&&p.squadMax<=100&&['never','deployment','first-wave'].includes(p.advanceAfter)&&Number.isInteger(p.attackPercent)&&p.attackPercent>=1&&p.attackPercent<=100&&['observed','enemy-base','hold'].includes(p.artillery)&&(p.target===null||opCell(p.target))&&typeof p.experimental==='boolean'}
export function validOperations(ops){return ops===undefined||!!ops&&typeof ops==='object'&&!Array.isArray(ops)&&Object.entries(ops).every(([key,p])=>/^[0-8]$/.test(key)&&validOperation(p)&&typeof p.id==='string'&&p.id.length<=100&&typeof p.intent==='string'&&p.intent.length<=1600&&Number.isFinite(p.issuedAt)&&(p.sourceReportId===undefined||p.sourceReportId===null||typeof p.sourceReportId==='string'&&p.sourceReportId.length<=140))}
export const validDecisionMs=n=>Number.isInteger(n)&&n>=100&&n<=10000;
export const operationCells=p=>p.cells.length?p.cells:p.rows.flatMap(row=>p.columns.map(col=>({col,row})));
export function operationSummary(p){return `занять ${p.coveragePercent}% ${p.coverageBasis==='passable'?'проходимых ':''}клеток ${p.cells.length?'назначенного участка':`рядов ${p.rows.map(r=>r+1).join(', ')}`} группами ${p.squadMin}–${p.squadMax}; ${p.advanceAfter==='never'?'удерживать позиции':p.advanceAfter==='first-wave'?'после отражения натиска перейти к давлению':'после развёртывания перейти к давлению'}${p.artillery==='enemy-base'?'; артиллерия: при отсутствии наблюдаемой цели — база противника':p.artillery==='hold'?'; артиллерия: удерживать огонь':''}`}
export const explicitlyDiscussionOnly=text=>/не (?:меняй|изменяй|применяй)|только (?:обсудим|обсуждаем|обсуждение|анализ)|без изменения (?:приказов|настроек)/iu.test(text);
/** A numerical fallback may narrow a recipient, never broaden a personal order. */
export function directOrderDistrict(text,thread,profile){
 if(thread!=='group')return Number(thread);
 const names=['Верес','Сокол','Лис','Буря','Кедр','Орион','Гранит','Вектор','Север'];
 const escape=s=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
 const mentioned=new Set(),addressed=new Set();
 for(let i=0;i<9;i++){
  const name=profile.officers?.[i]?.name??names[i];
  const label=`(?:${escape(name)}|РО[\\s-]*0?${i+1}|район(?:а|у|е)?(?:\\s+обороны)?\\s+0?${i+1})`;
  const inflected=escape(name.replace(/[ая]$/iu,''))+'[а-яё]{0,3}';
  if(new RegExp(`(?:^|[^\\p{L}\\d])(?:${label}|${inflected})(?=$|[^\\p{L}\\d])`,'iu').test(text))mentioned.add(i);
  if(new RegExp(`^\\s*(?:(?:комбат|комбату)\\s+)?${label}(?:\\s*[,!:—-]|\\s+)`,'iu').test(text))addressed.add(i);
 }
 if(!mentioned.size)return /^\s*комбату\s/iu.test(text)?null:-1;
 if(mentioned.size===1&&addressed.size===1)return [...addressed][0];
 // Mixed recipients or references need semantic interpretation. Do not replace
 // the model's scoped orders with a mechanically inferred brigade-wide order.
 return null;
}
/** Deterministic extraction of exact numerical directives. Language model handles other intentions. */
export function directOperationOrders(text,thread,profile){
 if(explicitlyDiscussionOnly(text))return [];
 const district=directOrderDistrict(text,thread,profile),orders=[];
 if(district===null)return [];
 const base={district,kind:'doctrine',reservePercent:null,attackPercent:null,decisionMs:null,operation:null,from:null,to:null,path:[],amount:null,shape:'line',radius:null,summary:''};
 if(/(?:отмени|сними|отменить|больше не).*?(?:план|занят|ряды|рядов|полос)/iu.test(text))return [{...base,kind:'clear'}];
 // Do not promote quoted/historical questions to new numerical orders.
 if(/(?:почему|почему-то|зачем|что если|допустим|представим|не заним|не надо заним)/iu.test(text)&&!/(?:это приказ|приказываю|выполняй|измени|установи)/iu.test(text))return [];
 const seconds=text.match(/(?:каждые?|раз в|интервал(?:ом)?|скорость(?:ю)?)[^\d]{0,30}(\d+(?:[.,]\d+)?)\s*(?:с\b|сек)/iu);
 const rate=text.match(/(\d+(?:[.,]\d+)?)\s*решени[яйе]\s*(?:в|за)\s*сек/iu);
 const ms=text.match(/(?:решени|скорост|интервал)[^\d]{0,35}(\d+)\s*мс/iu);
 const interval=ms?Number(ms[1]):seconds?Math.round(Number(seconds[1].replace(',','.'))*1000):rate?Math.round(1000/Number(rate[1].replace(',','.'))):null;
 if(interval!==null&&validDecisionMs(interval))orders.push({...base,decisionMs:interval});
 const rowMatch=text.match(/ряд(?:ы|ов|ах|а)?\s*(\d{1,2}(?:\s*(?:[-–—,]|и)\s*\d{1,2}){0,19})/iu)??text.match(/(\d{1,2}\s*[-–—]\s*\d{1,2})\s*ряд/iu);
 const percent=text.match(/(\d{1,3})\s*%/u);
 if(rowMatch&&/(?:заня|заним|займ|держ|покры|развер|развёр|должн)/iu.test(text)){
  const raw=rowMatch[1],numbers=raw.match(/\d+/g).map(Number),range=/[-–—]/.test(raw);
  const rows=range&&numbers.length===2?Array.from({length:Math.max(0,numbers[1]-numbers[0]+1)},(_,i)=>numbers[0]+i):[...new Set(numbers)];
  if(rows.length&&rows.every(n=>n>=1&&n<=20)){
   const p={...operationTemplate(),...(profile.operations?.[district<0?'0':String(district)])};
   p.rows=rows.map(n=>n-1);p.cells=[];
   if(percent)p.coveragePercent=Number(percent[1]);
   if(/проходим/iu.test(text))p.coverageBasis='passable';else if(/всех|все\s+квадрат/iu.test(text))p.coverageBasis='all';
   const squads=text.match(/(?:отрядами|группами|отделениями)?\s*по\s*(\d{1,3}(?:\s*[-–—/,]\s*\d{1,3}){0,3})\s*(?:бойц|юнит|робот|человек)/iu);
   if(squads){const ns=squads[1].match(/\d+/g).map(Number);p.squadMin=Math.min(...ns);p.squadMax=Math.max(...ns)}
   if(validOperation(p))orders.push({...base,kind:'operation',operation:p});
  }
 }
 return orders;
}
