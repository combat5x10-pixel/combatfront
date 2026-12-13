import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'

/** Apply to the exported live ruleset: retain all existing access policies and
 * unrelated capabilities. This candidate does not activate terrain V2. */
export function buildFirebaseExhaustionRules(source){
 const next=structuredClone(source),r=next.rules
 for(const [node,outcome] of [[r.rooms.$roomId.result,'winner'],[r.profiles.$uid.records.$recordId,'outcome'],[r.trainingJournal.$uid.$trainingId,'outcome']]){
  const marker="newData.child('reason').val() == 'simultaneous'"
  if(!node['.validate'].includes(marker))throw Error('Unrecognized live result schema')
  if(!node['.validate'].includes("newData.child('reason').val() == 'exhausted'"))node['.validate']=node['.validate'].replace(marker,`${marker} || (newData.child('reason').val() == 'exhausted' && newData.child('${outcome}').val() == 'draw')`)
 }
 // The runtime supports a day-long saved match. Align checkpoint, result and
 // replay timestamps; retain every count/byte bound on the loaded recording.
 const timestamps=node=>{for(const [key,value] of Object.entries(node)){if(key==='.validate'&&typeof value==='string')node[key]=value.replaceAll('<= 21600','<= 86400');else if(value&&typeof value==='object')timestamps(value)}}
 timestamps(r)
 r._capabilities??={}
 r._capabilities.exhaustionDrawV1={'.read':'auth != null','.write':false,'.validate':false}
 return next
}
if(process.argv.includes('--write')){
 const sourcePath=process.argv.find(a=>a.startsWith('--source='))?.slice(9)??'database.rules.json'
 mkdirSync('rules',{recursive:true})
 writeFileSync('rules/database.exhaustion.rules.json',JSON.stringify(buildFirebaseExhaustionRules(JSON.parse(readFileSync(sourcePath,'utf8'))),null,2)+'\n')
}
