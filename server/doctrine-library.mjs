// Doctrine library context for the AI review (owner spec of 14 December 2026, section 9).
// The runtime library holds verified examples only (scripts/build-doctrine-library.mjs);
// the model may cite nothing else.
import library from '../src/game/doctrine/library.json' with {type:'json'};

export const DOCTRINE_LIBRARY_REVISION=library.revision;

/** Selected library entries plus the deterministic findings that cite them; null for reports without a review. */
/** Revision 2 explanation line rendered from the library template; absent for revision 1 or unknown keys. */
function explainLine(name,line){
 if(!Array.isArray(line)||typeof library.explain?.[line[0]]!=='string')return{};
 return{[name]:library.explain[line[0]].replace(/\{(\d+)\}/g,(_,n)=>String(line[Number(n)+1]??''))};
}
export function doctrineReviewContext(review){
 if(!review||(review.revision!==1&&review.revision!==2)||!Array.isArray(review.findings))return null;
 const ruleIds=new Set([...review.findings.map(f=>f?.rule),review.lesson?.rule,review.task?.rule,...(Array.isArray(review.enemy?.mistakes)?review.enemy.mistakes:[])].filter(id=>typeof id==='string'));
 const rules=library.rules.filter(rule=>ruleIds.has(rule.id));
 const principleIds=new Set(rules.map(rule=>rule.principle));
 const principles=library.principles.filter(p=>principleIds.has(p.id)).map(({id,name,formulation,source})=>({id,name,formulation,source}));
 const exampleIds=new Set(rules.flatMap(rule=>[...rule.examples,...(rule.deviation?[rule.deviation.example]:[])]));
 const examples=Object.fromEntries([...exampleIds].filter(id=>library.examples[id]).map(id=>{const {era,year,title,text}=library.examples[id];return [id,{era,year,title,text}]}));
 const sourceKeys=new Set([...rules.map(rule=>rule.source.key),...principles.map(p=>p.source)]);
 const sources=Object.fromEntries([...sourceKeys].filter(key=>library.sources[key]).map(key=>{const {title,author,year}=library.sources[key];return [key,{title,author,year}]}));
 return {
  revision:1,libraryRevision:library.revision,mechanics:review.mechanics,
  findings:review.findings.map(({rule,principle,phase,side,mark,seconds,text,why,should})=>({rule,principle,phase,side,mark,seconds,text,...explainLine('why',why),...explainLine('should',should)})),
  enemy:review.enemy,lesson:review.lesson,task:review.task,
  library:{principles,rules:rules.map(({id,principle,title,formulation,counter,task,source,examples,links,deviation})=>({id,principle,title,formulation,counter,task,source,examples,links,deviation})),examples,sources},
  evidenceNote:'Детерминированный доктринальный разбор: отметки вычислены по записи боя с учётом того, что сторона видела в момент решения. Исторические примеры — только проверенные записи библиотеки.',
 };
}

export const doctrineReviewInstructions=' Если передан report.doctrineReview, добавь к разбору по фазам доктринальные пункты из report.doctrineReview.findings: сохраняй их отметки (complies — соблюдено, violated-costly — нарушено и стоило дорого, violated-ok — нарушено без последствий, deviation-worked — отступление оправдалось), не добавляй новых нарушений и не меняй оценок; решения оценивай по тому, что сторона видела в тот момент, а не по исходу. Принципы, правила, источники и исторические примеры называй только из report.doctrineReview.library; не упоминай других сражений, дат, цифр и цитат. Назови замысел противника (enemy.text), его ошибки и как их использовать (counter соответствующих правил), один главный урок (lesson) с историческим примером из библиотеки и задание на следующий бой (task). Без report.doctrineReview исторических примеров не приводи.';
