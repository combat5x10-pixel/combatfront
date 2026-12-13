/** Offline expression checks; Firebase Emulator remains the deployment gate. */
export class RulesSnapshot {
  constructor(public value:any,private owner?:RulesSnapshot){}
  val(){return this.exists()?this.value:null}
  child(path:string):RulesSnapshot{return String(path).split('/').reduce((v,k)=>new RulesSnapshot(v.value?.[k],v),this)}
  parent(){return this.owner??new RulesSnapshot(null)}
  exists():boolean{return this.value!==undefined&&this.value!==null&&(typeof this.value!=='object'||Object.values(this.value).some(v=>new RulesSnapshot(v).exists()))}
  hasChildren(keys?:string[]){return keys?keys.every(k=>this.child(k).exists()):this.value!==null&&typeof this.value==='object'&&this.exists()}
  isNumber(){return typeof this.value==='number'&&Number.isFinite(this.value)}
  isString(){return typeof this.value==='string'}
  isBoolean(){return typeof this.value==='boolean'}
}
export function evaluateRules(expression:unknown,value:any,old:any=null,root:any={},bindings:Record<string,string>={}){
  if(typeof expression==='boolean')return expression
  if(typeof expression!=='string')throw new Error('Expected rule expression')
  const vars={$roomId:'ABCD',$frameId:'0',$eventId:'0',$generationId:'generation-1',$chunkId:'0000',$uid:'host',$trainingId:'TRAIN-test',...bindings}
  const js=expression.replaceAll('.matches(','.match(').replaceAll('.beginsWith(','.startsWith(')
  const snap=(v:any)=>v instanceof RulesSnapshot?v:new RulesSnapshot(v)
  return Boolean(Function('newData','data','root','auth','now',...Object.keys(vars),`return (${js})`)(snap(value),snap(old),snap(root),{uid:'host'},Date.now(),...Object.values(vars)))
}
export function treeValid(rule:any,value:any,old:any=null,root:any={},bindings:Record<string,string>={}):boolean{
  const next=value instanceof RulesSnapshot?value:new RulesSnapshot(value),previous=old instanceof RulesSnapshot?old:new RulesSnapshot(old)
  if(!next.exists())return true
  if(rule['.validate']!==undefined&&!evaluateRules(rule['.validate'],next,previous,root,bindings))return false
  if(typeof next.value!=='object')return true
  for(const key of Object.keys(next.value)){
    const wildcard=Object.keys(rule).find(k=>k.startsWith('$')),sub=rule[key]??rule[wildcard??'']
    const vars=rule[key]||!wildcard?bindings:{...bindings,[wildcard]:key}
    if(sub&&!treeValid(sub,next.child(key),previous.child(key),root,vars))return false
  }
  return true
}
