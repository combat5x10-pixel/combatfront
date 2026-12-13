import {readFileSync,writeFileSync} from 'node:fs'

/** Honest network battle: additive, idempotent migration of the ACTIVE ruleset.
 * Adds rooms/$roomId/journal — the host's append-only application schedule —
 * and a read-only capability probe. Existing paths, including `moves` as
 * written by the v207 client, are unchanged: a per-side issuedTick/sideSeq head
 * cannot be enforced without a counter node that v207 never writes, so those
 * order-log requirements are enforced by the host and by the server verdict.
 * Run `node scripts/build-firebase-battle-journal-rules.mjs --write`, then
 * regenerate the v2 and exhaustion candidates from the result. */
export function addBattleJournalRules(source){
 const next=structuredClone(source),rules=next.rules,room=rules.rooms.$roomId
 const r="root.child('rooms').child($roomId)"
 const host=`((${r}.child('config/hostSide').val() == 'blue' && ${r}.child('players/blue/uid').val() == auth.uid) || (${r}.child('config/hostSide').val() == 'red' && ${r}.child('players/red/uid').val() == auth.uid))`
 const playing=`${r}.child('status').val() == 'playing'`
 const append=`auth != null && !data.exists() && newData.exists() && ${r}.child('status').val() == 'playing' && ${host}`
 const int=(path,max)=>`newData.child('${path}').isNumber() && newData.child('${path}').val() % 1 == 0 && newData.child('${path}').val() >= 0 && newData.child('${path}').val() <= ${max}`
 const ok={'.validate':true},closed={'.validate':false}
 const journal={
  $epochId:{
   // Room-level writes (create/join) never carry a journal: the status was not yet 'playing'.
   '.validate':playing+" && $epochId.matches(/^[A-Za-z0-9_-]+$/) && $epochId.length <= 128",
   h:{'.write':append,
    '.validate':"newData.hasChildren(['v','t','b','r','x','k','a','at']) && newData.child('v').val() == 1 && "+[int('t',10000000),int('b',10000000),int('r',10000000)].join(' && ')
     +" && (newData.child('x').val() == 0 || newData.child('x').val() == 1) && (newData.child('k').val() == 0 || newData.child('k').val() == 1) && (newData.child('a').val() == 0 || newData.child('a').val() == 1) && newData.child('at').val() == now",
    v:ok,t:ok,b:ok,r:ok,x:ok,k:ok,a:ok,at:ok,$other:closed},
   e:{$entry:{'.write':append+" && newData.parent().parent().child('h').exists()",
    // The entry must reference an order in this room's immutable log, at or after the epoch start.
    '.validate':"$entry.matches(/^[0-9][0-9][0-9][0-9][0-9][0-9]$/) && newData.hasChildren(['m','t']) && newData.child('m').isString() && newData.child('m').val().matches(/^[A-Za-z0-9_-]+$/) && newData.child('m').val().length <= 128 && newData.parent().parent().parent().parent().child('moves').child(newData.child('m').val()).exists() && "
     +int('t',10000000)+" && newData.child('t').val() >= newData.parent().parent().child('h/t').val()",
    m:ok,t:ok,$other:closed}},
   f:{'.write':append+" && newData.parent().child('h').exists()",
    '.validate':"newData.hasChildren(['t','h']) && "+int('t',10000000)+" && newData.child('h').isString() && newData.child('h').val().matches(/^[0-9a-f]+$/) && newData.child('h').val().length == 64",
    t:ok,h:ok,$other:closed},
   $other:closed,
  },
 }
 // Keep the closed-schema catch-all last.
 const {$other,...known}=room;rules.rooms.$roomId={...known,journal,...($other?{$other}:{})}
 rules._capabilities.battleJournalV1={'.read':'auth != null','.write':false,'.validate':false}
 return next
}
if(process.argv.includes('--write')){
 const current=JSON.parse(readFileSync('database.rules.json','utf8'))
 writeFileSync('database.rules.json',JSON.stringify(addBattleJournalRules(current),null,2)+'\n')
}
