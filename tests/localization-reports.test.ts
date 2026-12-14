import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,readdirSync} from 'node:fs'
import {registerLocaleCatalog,translate,type GameLocale} from '../src/i18n'
import {translateGeneratedText} from '../src/i18n/messages'
import {buildBattleVerdict,explainBattleFactor} from '../src/game/battleVerdict'
import {battleLocation} from '../src/game/battleLocation'
import type {BattleHypothesis,BattleInvestigation} from '../src/game/battleInvestigation'
import type {BattleRecord} from '../src/types'

const rows:string[][]=readdirSync('src/i18n/catalogs').filter(name=>name.endsWith('.json')).flatMap(name=>JSON.parse(readFileSync(`src/i18n/catalogs/${name}`,'utf8')))
for(const [locale,column] of [['uk',1],['en',2]] as const)registerLocaleCatalog(locale,Object.fromEntries(rows.map(row=>[row[0],row[column]])))
const localize=(source:string,locale:GameLocale)=>translateGeneratedText(source,text=>translate(text,locale),true)
const record:BattleRecord={id:'localized-verdict',roomCode:'fixture',side:'blue',mapId:'flat-v1',opponentName:'Игрок Щербаков',outcome:'victory',reason:'captured',ownLosses:358,enemyLosses:388,durationSeconds:655,finishedAt:1,replayAvailable:true}
const factor=(id:string,mechanism:BattleHypothesis['mechanism'],measurements:BattleHypothesis['measurements']={}):BattleHypothesis=>({id,mechanism,side:'blue',favorable:true,startSeconds:560,endSeconds:564,status:'supported',claim:'Наблюдаемое действие',reason:'Подтверждённый эффект',evidenceIds:[id],counterEvidenceIds:[],missingEvidence:[],episodeId:id,impact:120,outcomeLinked:true,outcomeConfidence:'direct',measurements})
const inquiry=(hypotheses:BattleHypothesis[],col=9):BattleInvestigation=>({revision:3,headline:'',mainHypothesisId:hypotheses[0]?.id,hypotheses,lineages:[],limitations:[],evidence:[],episodes:hypotheses.map(h=>({id:h.id,startSeconds:560,endSeconds:564,side:h.side,entityIds:[],cell:{col,row:16},mechanism:h.mechanism,observation:h.claim,consequence:h.reason,recommendation:'Проверять сопротивление',evidenceIds:h.evidenceIds}))})
const complete=(source:string,language:'uk'|'en')=>{
 const result=localize(source,language)
 assert.doesNotMatch(result,language==='en'?/[\u0400-\u04ff]/u:/[ыэъё]|\bundefined\b/iu,`${language}: ${result}`)
 assert.doesNotMatch(result,/\{\d+\}/u)
 return result
}

test('screenshot verdict and artillery paragraph render complete natural Ukrainian and English',()=>{
 const report=inquiry([factor('mass','concentration',{committed:41,defenders:12}),factor('fire','artillery-preparation',{artilleryLosses:12}),factor('flank','flanking-manoeuvre',{forwardAfter:41})])
 report.episodes[2].cell.col=0
 const before=JSON.stringify({report,record}),verdict=buildBattleVerdict(report,record)
 const expected='Ви перемогли, тому що ви зібрали ударне угруповання із 41 бійців, створили місцеву перевагу (41 проти 12 поблизу) та подолали оборону на правому фланзі. Ви послабили артилерійським вогнем захисників на шляху наступу, завдавши їм 12 втрат, після чого наземна група пройшла за їхній рубіж. Ви скористалися слабким прикриттям на лівому фланзі і вивели сили вглиб, поки основні сили противника перебували на інших напрямках.'
 // The end-condition sentence ("the offensive ended with the gun captured") is no longer generated.
 assert.equal(complete(verdict.text,'uk'),expected)
 const en=complete(verdict.text,'en')
 assert.match(en,/weakened the defenders along the advance route with artillery fire, inflicting 12 casualties/)
 assert.match(en,/assault force of 41 troops/)
 assert.equal(localize(verdict.text,'ru'),verdict.text)
 assert.equal(JSON.stringify({report,record}),before)
})

test('all battalion factor mechanisms localize both perspectives with optional measurements and positions',()=>{
 const mechanisms:BattleHypothesis['mechanism'][]=['concentration','sector-breakthrough','uncovered-approach','flanking-manoeuvre','artillery-preparation','artillery-attrition','blocked-concentration','advancing-disengagement','withdrawal','lateral-disengagement']
 const measures:BattleHypothesis['measurements'][]=[{}, {committed:41},{committed:41,defenders:12},{committed:41,defenders:12,forwardAfter:22,remaining:9,artilleryLosses:12,opposingArtilleryLosses:3},{artilleryLosses:12,opposingArtilleryLosses:3}]
 for(const mechanism of mechanisms)for(const measurements of measures)for(const col of [0,4,9])for(const side of ['blue','red'] as const){
  const h=factor('case',mechanism,measurements),report=inquiry([h],col)
  const source=explainBattleFactor(h,report,{...record,side})
  for(const locale of ['uk','en'] as const){complete(source,locale);complete(source[0].toUpperCase()+source.slice(1)+'.',locale)}
 }
})

test('report locations and verdict fallback paths localize without changing saved values',()=>{
 for(const side of ['blue','red'] as const)for(const col of [0,4,9])for(const row of [0,5,8,11,16])for(const locale of ['uk','en'] as const)complete(battleLocation({col,row},side),locale)
 for(const variant of [{outcome:'defeat',reason:'captured'},{outcome:'victory',reason:'abandoned'},{outcome:'draw',reason:'exhausted'},{outcome:'draw',reason:'simultaneous'},{outcome:'abandoned',reason:'abandoned'}] as const){
  const source=buildBattleVerdict(inquiry([]),{...record,...variant} as BattleRecord).text
  for(const locale of ['uk','en'] as const)complete(source,locale)
 }
 const h=factor('case','concentration',{committed:41,defenders:12});h.outcomeConfidence='episode';h.outcomeLinked=false
 for(const locale of ['uk','en'] as const)complete(buildBattleVerdict(inquiry([h]),record).text,locale)
})

test('report presentation opts into full generated prose localization',()=>{
 assert.match(readFileSync('src/ui/battleReport.ts','utf8'),/<section data-i18n-system data-i18n-report id="replay-instructor"/)
 assert.match(readFileSync('src/ui/brigadeDebrief.ts','utf8'),/root\.setAttribute\('data-i18n-system',''\)/)
 assert.match(readFileSync('src/ui/campaignReport.ts','utf8'),/<details data-i18n-system data-i18n-report class="campaign-report-details"/)
})
