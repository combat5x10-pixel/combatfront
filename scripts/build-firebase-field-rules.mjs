import {readFileSync,writeFileSync} from 'node:fs'

/** Online rule modes «Окопы» / «Окопы, связь, РЭБ» (ТЗ 14.12.2026, раздел 1):
 * additive, idempotent migration of the ACTIVE ruleset. Adds
 *  - rooms/$roomId/config/fieldRules: 'entrench' | 'entrench-links', immutable,
 *    allowed only together with terrainRules (field intel is required);
 *  - sync/state/match/fieldRules equal to the room config;
 *  - sync/state/fieldWorks (fortified cells and delayed orders);
 *  - the read-only probe _capabilities/fieldRulesV1.
 * Until the probe is readable the client creates only classic online rooms.
 * Profile records, the training journal and room replays keep their schema:
 * the client strips `fieldRules` from those Firebase copies.
 *
 * Source: the deployed ruleset (rules/database.deployed-2026-12-14.rules.json),
 * never the repository database.rules.json (see rules/DEPLOYED.md).
 * `node scripts/build-firebase-field-rules.mjs --write` writes the candidate
 * rules/database.field-rules-candidate.rules.json; deployment is a separate,
 * owner-approved step. */
export function addFieldRules(source){
 const next=structuredClone(source),rules=next.rules,room=rules.rooms.$roomId
 const r="root.child('rooms').child($roomId)"
 const modes="newData.val() == 'entrench' || newData.val() == 'entrench-links'"
 const closed={'.validate':false}
 const withLast=(node,key,value)=>{const {$other,...known}=node;return {...known,[key]:value,...($other?{$other}:{})}}
 // Room config: new optional, immutable child.
 const config=room.config
 if(!config.fieldRules){
  config['.validate']=`(${config['.validate']}) && (!newData.child('fieldRules').exists() || newData.child('terrainRules').exists()) && (!data.exists() || newData.child('fieldRules').val() == data.child('fieldRules').val())`
  room.config=withLast(config,'fieldRules',{'.validate':modes})
 }
 const immutable="newData.child('config/terrainRules').val() == data.child('config/terrainRules').val()"
 if(room['.write'].includes(immutable)&&!room['.write'].includes('config/fieldRules'))
  room['.write']=room['.write'].replace(immutable,`${immutable} && newData.child('config/fieldRules').val() == data.child('config/fieldRules').val()`)
 // Host checkpoints carry the mode and the field-works state.
 const state=room.sync.state
 if(!state.match.fieldRules)state.match=withLast(state.match,'fieldRules',{'.validate':`(${modes}) && newData.val() == ${r}.child('config/fieldRules').val()`})
 if(!state.fieldWorks){
  const number=(min,max)=>({'.validate':`newData.isNumber() && newData.val() >= ${min} && newData.val() <= ${max}`})
  const integer=(min,max)=>({'.validate':`newData.isNumber() && newData.val() % 1 == 0 && newData.val() >= ${min} && newData.val() <= ${max}`})
  const side={'.validate':"newData.val() == 'blue' || newData.val() == 'red'"}
  state.fieldWorks={
   '.validate':`newData.hasChildren(['revision']) && ${r}.child('config/fieldRules').exists()`,
   revision:{'.validate':'newData.val() == 1 || newData.val() == 2'},
   cells:{$cell:{'.validate':"newData.hasChildren(['col','row','side','value'])",col:integer(0,9),row:integer(0,19),side,value:number(0,100),$other:closed}},
   orders:{$order:{'.validate':"newData.hasChildren(['due','side','fromX','fromY','toX','toY','percentage','columnId'])",
    due:number(0,86460),side,fromX:integer(0,9),fromY:integer(0,19),toX:integer(0,9),toY:integer(0,19),percentage:number(0,100),
    columnId:{'.validate':'newData.isString() && newData.val().length <= 128'},exactTroops:integer(1,1000000000),
    forbidden:{$i:{'.validate':'newData.isString() && newData.val().length <= 16'}},
    posture:{'.validate':"newData.val() == 'normal' || newData.val() == 'stealth' || newData.val() == 'observe'"},$other:closed}},
   $other:closed,
  }
  room.sync.state=withLast(state,'fieldWorks',state.fieldWorks)
 }
 rules._capabilities.fieldRulesV1={'.read':'auth != null','.write':false,'.validate':false}
 return next
}
if(process.argv.includes('--write')){
 const current=JSON.parse(readFileSync('rules/database.deployed-2026-12-14.rules.json','utf8'))
 writeFileSync('rules/database.field-rules-candidate.rules.json',JSON.stringify(addFieldRules(current),null,2)+'\n')
}
