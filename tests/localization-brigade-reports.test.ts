import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,readdirSync} from 'node:fs'
import {registerLocaleCatalog,translate} from '../src/i18n'
import {translateGeneratedText} from '../src/i18n/messages'
import {createBrigade,applyBrigadeCommand} from '../src/game/brigade/model'
import {ensureBrigadeRecording,recordBrigadeStep,recordBattalionActions,buildBrigadeDebrief,type BrigadeDebrief} from '../src/game/brigade/debrief'

const rows:string[][]=readdirSync('src/i18n/catalogs').filter(name=>name.endsWith('.json')).flatMap(name=>JSON.parse(readFileSync(`src/i18n/catalogs/${name}`,'utf8')))
for(const [locale,index] of [['uk',1],['en',2]] as const)registerLocaleCatalog(locale,Object.fromEntries(rows.map(row=>[row[0],row[index]])))
function reserveBattle(capture:'capture'|'shell'|null,warningSeconds:number){
 const state=createBrigade({count:9,seed:42,difficulty:'basic',officers:'ai'});delete state.recording
 const recording=ensureBrigadeRecording(state)
 applyBrigadeCommand(state,{side:'blue',sector:-1},{type:'reinforce',from:4,to:0,amount:75})
 state.time=10;state.sectors[0].signals!.blue='critical';recordBrigadeStep(state)
 state.time+=warningSeconds;state.sectors[0].game.blueArt.hp=0;state.sectors[0].game.blueArt.neutralizedBy=capture;state.winner='red';state.lostSectors=[0];recordBrigadeStep(state)
 return recording
}
function maneuverBattle(){
 const state=createBrigade({count:9,seed:42,difficulty:'basic',officers:'ai'});delete state.recording
 const game=state.sectors[0].game;game.blueBases.forEach(base=>base.troops=0)
 game.outposts=[{id:'defending-line',side:'red',x:9,y:10,troops:30,level:1,range:1,size:1,ready:true,buildTimer:0,buildDuration:1,connected:true,withdrawalLocked:false}]
 game.columns=[{id:'strike-group',side:'blue',x:9,y:14,tx:9,ty:2,troops:120,arrived:false,path:[],pathIndex:0,terrainExposure:1,connected:true,engagement:null,disengagingFromContactIds:[]}]
 const recording=ensureBrigadeRecording(state)
 recordBattalionActions(state,0,'blue',[{type:'deploy',payload:{fromX:9,fromY:14,toX:9,toY:2,percentage:100}}])
 for(let seconds=2;seconds<=12;seconds+=2){state.time=seconds;game.columns[0].y=14-seconds;game.columns[0].troops=120-seconds;if(seconds>=6)game.outposts[0].troops=0;if(seconds===12){game.stats.casualties.blue=38;game.stats.casualties.red=55;game.redArt.hp=0;game.redArt.neutralizedBy='capture';state.winner='blue';state.lostSectors=[0]}recordBrigadeStep(state)}
 return recording
}
function presentation(report:BrigadeDebrief):string[]{
 return [report.title,report.conclusion,report.termination??'',report.recordingNote,...(report.brigadeRecommendations??[]),...(report.battalionRecommendations??[]),...report.insights.flatMap(i=>[i.title,i.observation,i.recommendation??'',...(i.evidence??[])]),...(report.turningPoints??[]).flatMap(p=>[p.significance,p.situation,p.decision,p.consequence,p.brigadeAction,p.battalionAction,...p.evidence]),...report.keyEvents.map(e=>e.label)].filter(Boolean)
}
for(const locale of ['en','uk'] as const)test(`saved brigade reports fully render ${locale} across victory, defeat, capture, shell and missing evidence`,()=>{
 const inputs=[maneuverBattle(),reserveBattle('capture',30),reserveBattle('shell',5),reserveBattle(null,5)]
 const missing:string[]=[]
 for(const recording of inputs)for(const side of ['blue','red'] as const){
  const report=JSON.parse(JSON.stringify(buildBrigadeDebrief(recording,side))) as BrigadeDebrief
  const original=JSON.stringify(report)
  for(const source of presentation(report)){
   const rendered=translateGeneratedText(source,text=>translate(text,locale),true)
   if((locale==='en'?/[\u0400-\u04ff]/u:/[ыэъё]|\bВы\b/iu).test(rendered))missing.push(`${source}\n=> ${rendered}`)
  }
  assert.equal(JSON.stringify(report),original,'display localization must not change archived evidence')
 }
 assert.deepEqual([...new Set(missing)],[])
})
