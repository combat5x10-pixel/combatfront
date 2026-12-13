// A mission receipt belongs to the verified player. Campaigns are played
// offline, so the evidence records the local campaign result, not a server replay.
const currentGeneration = `COALESCE((SELECT generation FROM campaign_career_entries
  WHERE uid=? AND chapter=? AND item='reset' ORDER BY seq DESC LIMIT 1),'initial')`;
const validGeneration = value => value === 'initial' || typeof value === 'string' && /^[a-f0-9]{32}$/.test(value);
const invalid = message => { throw Object.assign(new Error(message), {status:400, retryable:false}); };
const allowedKeys = (obj, keys) => obj && typeof obj === 'object' && !Array.isArray(obj) && Object.keys(obj).every(key=>keys.includes(key));

function missionReceipt(chapter, record) {
  if (!allowedKeys(record,['mission','attemptId','seed','finishedAt'])) invalid('Неверный формат результата кампании');
  const pattern = chapter === 'kombat' ? /^(?:0[1-9]|10)$/ : /^c(?:0[1-9]|10)$/;
  if (typeof record.mission !== 'string' || !pattern.test(record.mission)) invalid('Миссия не принадлежит этой главе');
  if (Object.keys(record).length === 1) return {origin:'legacy-campaign'};
  if (typeof record.attemptId !== 'string' || !/^CAMP-[a-f0-9]{32}$/.test(record.attemptId) || !Number.isSafeInteger(record.seed) || record.seed < 0 || record.seed > 0xffffffff ||
    !Number.isSafeInteger(record.finishedAt) || record.finishedAt <= 0) invalid('Нет сохранённого результата этой попытки кампании');
  return {origin:'campaign-result',attemptId:record.attemptId,seed:record.seed,finishedAt:record.finishedAt};
}

export async function syncCampaignCareer(db, uid, body, now) {
  if (!allowedKeys(body,['chapter','generation','resetFrom','missions']) || !['kombat','company-memories'].includes(body.chapter)
    || !validGeneration(body.generation) || !Array.isArray(body.missions) || body.missions.length > 10) invalid('Неверная глава или поколение кампании');
  const {chapter,generation,resetFrom} = body;
  const receipts = body.missions.map(record=>{
    const evidence=missionReceipt(chapter,record);
    return {mission:record.mission,evidence};
  });
  if (new Set(receipts.map(r=>r.mission)).size !== receipts.length) invalid('Повтор миссии в одном запросе');
  const statements = [];
  if (resetFrom !== undefined) {
    if (!validGeneration(resetFrom) || generation === 'initial' || generation === resetFrom) invalid('Неверная версия сброса главы');
    statements.push(db.prepare(`INSERT OR IGNORE INTO campaign_career_entries(uid,chapter,generation,item,evidence,at)
      SELECT ?,?,?,'reset',?,? WHERE ?=${currentGeneration}`)
      .bind(uid,chapter,generation,JSON.stringify({from:resetFrom}),now,resetFrom,uid,chapter));
  }
  for (const {mission,evidence} of receipts) {
    statements.push(db.prepare(`INSERT OR IGNORE INTO campaign_career_entries(uid,chapter,generation,item,evidence,at)
      SELECT ?,?,?,?,?,? WHERE ?=${currentGeneration}`)
      .bind(uid,chapter,generation,mission,JSON.stringify(evidence),now,generation,uid,chapter));
  }
  if (statements.length) await db.batch(statements);
  // Single snapshot: a concurrent reset must not pair its generation with old missions.
  const result=await db.prepare(`WITH current(generation) AS (SELECT ${currentGeneration})
    SELECT current.generation, json_group_array(e.item) FILTER (WHERE e.item IS NOT NULL) AS missions
    FROM current LEFT JOIN campaign_career_entries e ON e.uid=? AND e.chapter=?
      AND e.generation=current.generation AND e.item<>'reset' GROUP BY current.generation`)
    .bind(uid,chapter,uid,chapter).first();
  return {chapter,generation:result.generation,completed:JSON.parse(result.missions).sort()};
}
