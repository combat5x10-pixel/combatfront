// Compact account diagnostics. Large replays and simulator states stay in
// storage; a read of progress never hydrates a tape or starts a simulation.
/** Counts are not capped by the dossier's recent-candidate page. Keep them out
 * of the operational battle configuration and read only indexed queue fields. */
export async function tacticalPendingCounts(db:any,uid:string):Promise<Array<{commander:string;mode:'battalion'|'brigade';count:number}>|undefined>{
 const exists=await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='tactical_candidates'").first()
 if(!exists)return undefined
 return (await db.prepare("SELECT commander,mode,COUNT(*) AS count FROM tactical_candidates WHERE uid=? AND status IN ('queued','testing','verified') GROUP BY commander,mode ORDER BY commander,mode").bind(uid).all()).results??[]
}
export const tacticalWorkFields=`id,commander,mode,map_id AS mapId,status,created_at AS createdAt,updated_at AS updatedAt,
 json_extract(payload,'$.base.version') AS baseVersion,json_extract(payload,'$.candidate.name') AS candidateName,
 json_extract(payload,'$.appliedVersion') AS appliedVersion,
 COALESCE(json_extract(payload,'$.checkpoint.result.scope'),CASE WHEN mode='brigade' THEN 'brigade_sector' ELSE 'battalion' END) AS scope,8 AS totalPairs,
 json_extract(payload,'$.sourceMatchId') AS sourceMatchId,
 json_extract(payload,'$.reviewed.labProof.pairs') AS labPairs,
 json_extract(payload,'$.reviewed.labProof.improvedPairs') AS labImproved,
 COALESCE(json_extract(payload,'$.checkpoint.completedPairs'),json_array_length(payload,'$.checkpoint.rows'),0) AS pairs,
 COALESCE(json_extract(payload,'$.checkpoint.completedScenarios'),0) AS completedBattles,
 COALESCE(json_extract(payload,'$.checkpoint.activeVariant'),json_extract(payload,'$.checkpoint.active.variant')) AS variant,
 COALESCE(json_extract(payload,'$.checkpoint.activeSeconds'),json_extract(payload,'$.checkpoint.active.bout.game.time')) AS seconds,
 COALESCE(json_extract(payload,'$.checkpoint.activeTicks'),json_extract(payload,'$.checkpoint.active.bout.ticks')) AS ticks,
 COALESCE(json_extract(payload,'$.reason'),json_extract(payload,'$.checkpoint.result.reason')) AS reason,
 json_extract(payload,'$.checkpoint.result.stoppedAfterPair') AS stoppedAfterPair`
export async function tacticalWorkProgress(db:any,uid:string){
 const active=await db.prepare(`SELECT ${tacticalWorkFields} FROM tactical_candidates WHERE uid=? AND status IN ('queued','testing','verified') ORDER BY COALESCE(json_extract(payload,'$.turnAt'),created_at),created_at,id LIMIT 24`).bind(uid).all()
 const decisions=await db.prepare(`SELECT ${tacticalWorkFields} FROM tactical_candidates WHERE uid=? AND status IN ('applied','blocked','rejected') ORDER BY updated_at DESC,id DESC LIMIT 4`).bind(uid).all()
 const referral=await db.prepare("SELECT id,json_extract(payload,'$.status') AS status,json_extract(payload,'$.cursor') AS readChunks,json_extract(payload,'$.reason') AS reason,json_extract(payload,'$.source.matchId') AS sourceMatchId FROM academy_history WHERE uid=? AND kind='lab-referral' ORDER BY seq DESC LIMIT 1").bind(uid).first()
 return {active:active.results??[],decisions:decisions.results??[],labReferral:referral??null}
}
