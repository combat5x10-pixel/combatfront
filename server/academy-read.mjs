import {hydrateAcademyEntities,readAcademyEntityFields} from './academy-entities.mjs';
import {hydrateTournamentEvidence} from './academy-tournament-history';

/** Mutation reader preserves compact completed-bout references. Active entity
 * chunks still fail closed; historical proof bodies are loaded by address. */
export async function readAcademyWorkState(db,uid){
 const row=await db.prepare('SELECT payload,version FROM academy_accounts WHERE uid=?').bind(uid).first();
 if(!row)return null;
 const state=await hydrateAcademyEntities(db,uid,{...JSON.parse(row.payload),version:row.version});
 // One-time compatibility upgrade of legacy summaries. New summaries carry
 // bounded identities; no completed proof bodies are read on ordinary steps.
 await hydrateTournamentEvidence(db,uid,state,(season,bout)=>!!season.combatContinuation&&!!bout.evidenceRef&&!bout.evidencePolicies);
 return state;
}

/** Complete proof reader stays explicit for presentation/recovery. Worker CAS
 * readers preserve signed bout summaries and load only the addressed proof. */
export async function readAcademyState(db,uid){
 const state=await readAcademyWorkState(db,uid);
 return state?hydrateTournamentEvidence(db,uid,state):null;
}

export async function readAcademyOperationalFields(db,uid,fields=['commanders','selected','trainingAuthority']){
 const row=await db.prepare('SELECT payload,version FROM academy_accounts WHERE uid=?').bind(uid).first();
 if(!row)return null;
 return readAcademyEntityFields(db,uid,JSON.parse(row.payload),fields);
}

/** Timer receipts read saved counters and version summaries only. Never load
 * completed bout proofs or separate simulation checkpoints just to observe.
 * Presence is taken from the verified manifest, not inferred from run status. */
export async function readAcademySchedulerFields(db,uid){
 const row=await db.prepare('SELECT payload,version FROM academy_accounts WHERE uid=?').bind(uid).first();
 if(!row)return null;
 const input=JSON.parse(row.payload);
 const fields=['background','institutionPolicies','computeBudget','trainingPlan','jobs','simulations','cycles','tournaments','commanders','workDiagnostics'];
 const state=await readAcademyEntityFields(db,uid,input,fields,{nested:false});
 const ongoing=new Set((state.tournaments??[]).filter(run=>!!run.checkpoint).map(run=>run.id));
 for(const ref of input._academyStorage?.entities??[]){
  if(ref.path.length===3&&ref.path[0]==='tournaments'&&ref.path[2]==='checkpoint'){
   const run=state.tournaments?.[ref.path[1]];if(run?.id)ongoing.add(run.id);
  }
 }
 return {state,ongoingTournamentIds:[...ongoing]};
}

/** Poll only fields used by the pure readiness predicate, never careers,
 * commander dossiers, player sessions or completed tournament proofs. */
export async function readAcademyReadinessFields(db,uid){
 const row=await db.prepare('SELECT payload,version FROM academy_accounts WHERE uid=?').bind(uid).first();
 if(!row)return null;
 const fields=['background','trainingAuthority','institutionPolicies','jobs','cycles','pendingChatActions','programs','computeBudget','trainingPlan','tournaments','communication','chats','benchmarks','externalEvaluations'];
 if(row.version===0)fields.push('lessons');
 return {...await readAcademyEntityFields(db,uid,JSON.parse(row.payload),fields),version:row.version};
}
