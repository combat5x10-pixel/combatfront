import { execFileSync } from 'node:child_process'
import { build, buildSync, transformSync } from 'esbuild'
import { createHash } from 'node:crypto'
import { cpSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { extname, join, relative, resolve, sep } from 'node:path'
import { pathToFileURL } from 'node:url'

const root = resolve(import.meta.dirname, '..')
// Git may check out CRLF on Windows. Source composition must match imports on
// either platform; binary assets below are deliberately read unchanged.
const readSource = path => readFileSync(path, 'utf8').replace(/\r\n/g, '\n')
// Typed server modules are composed as text like their .mjs neighbours. Strip
// types only (no bundling); import lines stay for the existing rewrites below.
const readTypedSource = path => transformSync(readSource(path), { loader: 'ts', format: 'esm', target: 'es2022', charset: 'utf8', sourcefile: path }).code
const dist = join(root, 'dist')
const portable=process.argv.includes('--portable')
const firebasePublic=JSON.parse(readFileSync(join(root,'deployment/firebase.public.json'),'utf8'))

function listFiles(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
    const absolute = join(directory, entry.name)
    if (entry.isDirectory()) return listFiles(absolute)
    return [absolute]
  })
}

function distributableFiles() {
  return listFiles(dist).filter(absolute => {
    const relativePath = relative(dist, absolute)
    return relativePath !== 'sw.js'
      && !relativePath.startsWith(`server${sep}`)
      && !relativePath.startsWith(`.openai${sep}`)
  })
}

// Vite has now emitted the definitive content-hashed filenames. Inject that
// executable set into the service worker for a consistent offline shell.
// Content-hashed maps/fonts use a separate bounded on-demand cache.
// Hash all files so asset-only changes still create a new shell version.
const distributable = distributableFiles().sort()
const precacheFiles = distributable.filter(absolute => {
  const path = relative(dist, absolute).split(sep).join('/')
  return !path.startsWith('assets/') || /\.(?:js|css)$/.test(path)
})
const swPath = join(dist, 'sw.js')
const swTemplate = readSource(swPath)
const cacheVersion = createHash('sha256')
cacheVersion.update(swTemplate)
for (const absolute of distributable) {
  cacheVersion.update(relative(dist, absolute))
  cacheVersion.update(readFileSync(absolute))
}
const version = cacheVersion.digest('hex').slice(0, 16)
const precache = [
  '/',
  ...precacheFiles.map(absolute => `/${relative(dist, absolute).split(sep).join('/')}`),
]
const cacheVersionMarker = /^const CACHE_VERSION = .*\/\/ __COMBAT_CACHE_VERSION__$/m
const precacheMarker = /^const PRECACHE = .*\/\/ __COMBAT_PRECACHE__$/m
if (!cacheVersionMarker.test(swTemplate) || !precacheMarker.test(swTemplate)) {
  throw new Error('Service worker build markers are missing')
}
const swSource = swTemplate
  .replace(
    cacheVersionMarker,
    `const CACHE_VERSION = ${JSON.stringify(version)} // __COMBAT_CACHE_VERSION__`,
  )
  .replace(
    precacheMarker,
    `const PRECACHE = ${JSON.stringify(precache)} // __COMBAT_PRECACHE__`,
  )
writeFileSync(swPath, swSource)

const mimeTypes = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.webmanifest': 'application/manifest+json',
  '.webp': 'image/webp',
}

const files = {}
// Do not parse 40+ MB of map/font/base64 literals in every chat isolate.
// Load each static asset module only when that URL is actually requested.
const assetModules = []
for (const absolute of portable?[]:listFiles(dist)) {
  const relativePath = relative(dist, absolute)
  if (relativePath.startsWith(`server${sep}`) || relativePath.startsWith(`.openai${sep}`)) continue
  const pathname = `/${relativePath.split(sep).join('/')}`
  const asset = {
    body: readFileSync(absolute).toString('base64'),
    type: mimeTypes[extname(absolute)] || 'application/octet-stream',
  }
  const moduleName='asset-'+assetModules.length+'.js'
  assetModules.push({name:moduleName,asset})
  files[pathname] = moduleName
}

execFileSync(process.execPath,[join(root,'scripts/build-advisor-context.mjs')],{cwd:root,stdio:'inherit'})
// Immutable data sets are separate Worker modules, imported only by the routes
// that use them and cached for the life of the isolate (TZ 2026-12-13, task 2).
// The brigade terrain import is replaced by a lazy view of that module.
const brigadeTerrainImport="import terrain from './terrain-world.json'"
const lazyBrigadeTerrain={name:'lazy-brigade-terrain',setup(build){
  build.onLoad({filter:/[\\/]src[\\/]game[\\/]brigade[\\/]terrain\.ts$/},({path})=>{
    const source=readSource(path)
    if(!source.includes(brigadeTerrainImport))throw new Error('Brigade terrain import changed; update the Worker data module')
    return {loader:'ts',contents:source.replace(brigadeTerrainImport,"const terrain={[Symbol.iterator](){const data=globalThis.__COMBAT_BRIGADE_TERRAIN;if(!data)throw new Error('Brigade terrain data is not loaded');return data[Symbol.iterator]()}}")}
  })
}}
// UTF-8 output keeps Cyrillic at two bytes instead of six-byte \uXXXX escapes;
// the line limit keeps every emitted line far below 100 KB.
// Asynchronous: esbuild accepts plugins only in its asynchronous API.
const serverBuild=options=>build({charset:'utf8',lineLimit:4000,...options,plugins:[lazyBrigadeTerrain,...(options.plugins??[])]})
const DATA_LINE=16384
// Compact JavaScript data literal (no indentation, no escaping of Cyrillic)
// broken between elements, or within long strings, before DATA_LINE characters.
function dataLiteral(value){
  const json=JSON.stringify(value)
  if(json===undefined||json.length<=DATA_LINE)return json
  if(Array.isArray(value))return '[\n'+value.map(dataLiteral).join(',\n')+'\n]'
  if(value&&typeof value==='object')return '{\n'+Object.entries(value).map(([key,item])=>JSON.stringify(key)+':'+dataLiteral(item)).join(',\n')+'\n}'
  if(typeof value==='string'){const parts=[];for(let i=0;i<value.length;i+=DATA_LINE)parts.push(JSON.stringify(value.slice(i,i+DATA_LINE)));return '(\n'+parts.join('+\n')+'\n)'}
  return json
}
const dataModule=value=>'export default '+dataLiteral(value)+';\n'
const commanderSettingsSource=readSource(join(root,'shared/commander-settings.mjs')).replace(/^import presets .*;$/m,`const presets=${readFileSync(join(root,'src/core/enemy-presets.json'),'utf8')};`).replace(/\bpresets\b/g,'commanderPresets')
const operationsSource=readSource(join(root,'shared/operations.mjs'))
const gameLanguageSource=readSource(join(root,'shared/language.mjs'));
const playerLanguageSource=readSource(join(root,'server/player-language.mjs'));
const aiStreamSource=readSource(join(root,'server/ai-stream.mjs'))
// The doctrine library (verified entries only) is inlined once for the AI review context.
const doctrineLibrarySource=`const {doctrineReviewContext,doctrineReviewInstructions}=(()=>{const library={${Object.entries(JSON.parse(readFileSync(join(root,'src/game/doctrine/library.json'),'utf8'))).map(([key,value])=>JSON.stringify(key)+':'+JSON.stringify(value)).join(',\n')}};\n${readSource(join(root,'server/doctrine-library.mjs')).replace(/^import .*;\n/gm,'').replace(/^export /gm,'')}\nreturn {doctrineReviewContext,doctrineReviewInstructions};})();\nconst __sharedDoctrineReviewContext=doctrineReviewContext;`;
// The Academy bundle (institution context) shares that single inlined copy instead of bundling the library again.
const {doctrineReviewInstructions:sharedDoctrineInstructions}=await import(pathToFileURL(join(root,'server/doctrine-library.mjs')).href);
const sharedDoctrineLibrary={name:'shared-doctrine-library',setup(build){
  build.onResolve({filter:/doctrine-library\.mjs$/},()=>({path:'doctrine-library',namespace:'shared-doctrine'}))
  build.onLoad({filter:/.*/,namespace:'shared-doctrine'},()=>({loader:'js',contents:`export function doctrineReviewContext(review){return __sharedDoctrineReviewContext(review)}\nexport const doctrineReviewInstructions=${JSON.stringify(sharedDoctrineInstructions)};`}))
}};
const aiContextSource=readSource(join(root,'server/ai-context.mjs')).replace(/^import \{doctrineReviewContext,doctrineReviewInstructions\} from '\.\/doctrine-library\.mjs';\n/m,doctrineLibrarySource+'\n');
const staffTacticsSource=readSource(join(root,'shared/staff-tactics.mjs'));
const staffSelectorSource=readSource(join(root,'server/staff-selector.mjs')).replace(/^import .*;\n/gm,'');
const withoutAccountBudgetImport=s=>s.replace(/^(?:import|export) .* from '\.\/ai-account-budget\.(?:mjs|ts)';\n/gm,'');
// Every router import (language, stream, account budget) is already in the
// composed scope; the account budget comes from the AcademyServer bundle.
const aiRouterSource=readTypedSource(join(root,'server/ai-router.ts')).replace(/^(?:import|export) .* from "[^"]+";\n/gm,'').replace(/^export \{([^}]*)\};\n?/m,(_,names)=>'export {'+names.split(',').map(name=>name.trim()).filter(name=>name&&name!=='withAiAccount').join(',')+'};\n')
const memorySource=readSource(join(root,'server/commander-memory.mjs')).replace(/^import .* from '\.\.\/shared\/academy-provenance\.mjs';\n/m,'')
const withoutStreamImport=s=>s.replace(/^import .* from '\.\/commander-report-context\.mjs';\n/m,'').replace(/^import .* from '\.\/academy-battle-archive\.ts';\n/m,'').replace(/^import .* from '\.\/commander-archive-dialogue\.mjs';\n/m,'').replace(/^import .* from '\.\/battle-radio\.mjs';\n/m,'').replace(/^import .* from '\.\/commander-battle\.mjs';\n/m,'').replace(/^import .* from '\.\.\/shared\/commander-settings\.mjs';\n/m,'').replace(/^import .* from '\.\/ai-context\.mjs';\n/m,'').replace(/^import .* from '\.\/staff-selector\.mjs';\n/m,'').replace(/^import .* from '\.\/ai-router\.(?:mjs|ts)';\n/m,'').replace(/^import .* from '\.\.\/shared\/operations\.mjs';\n/m,'').replace(/^import .* from '\.\/commander-memory\.mjs';\n/m,'').replace(/^import \{(?:readAIResponse|streamDialogue)\} from '\.\/ai-stream\.mjs';\n/m,'')
const enemyReportsSource=readSource(join(root,'server/enemy-reports.mjs'))
const enemySource=readSource(join(root,'server/enemy-advisor.mjs')).replace(/^import \{enemySelectedReport\}.*;$/m,'').replace(/^import \{normalizeLessonMemory,validLessonMemory\} from '\.\.\/shared\/ai-lessons\.mjs';$/m,'').replace(/^import enemyPresets .*;$/m,`const enemyPresets=${readFileSync(join(root,'src/core/enemy-presets.json'),'utf8')};`)
const archiveSource=readSource(join(root,'server/messenger-archive.mjs')).replace(/^import .* from '\.\/academy-storage-recovery\.mjs';\n/m,'').replace(/^import .* from '\.\/commander-report-context\.mjs';\n/m,'').replace(/^import .* from '\.\/messenger-unread\.mjs';\n/m,'')
const advisorSource=readSource(join(root,'server/brigade-advisor.mjs')).replace(/^import \{validStaffBattalionReport\}.*;$/m,'')
const dataModules={
  'data/brigade-terrain.js':dataModule(JSON.parse(readFileSync(join(root,'src/game/brigade/terrain-world.json'),'utf8'))),
  'data/advisor-context.js':dataModule(JSON.parse(readFileSync(join(root,'server/advisor-context.json'),'utf8'))),
}
const accessSource = readTypedSource(join(root, 'server/access.ts')).replace(/^import firebasePublic .*?;$/m,`const firebasePublic = ${JSON.stringify(firebasePublic)};`)
const brigadeSnapshotSource=(await serverBuild({entryPoints:[join(root,'src/game/brigade/snapshot.ts')],bundle:true,write:false,format:'iife',globalName:'BrigadeSnapshot',platform:'browser',target:'es2022'})).outputFiles[0].text;
const brigadeSource = withoutAccountBudgetImport(readSource(join(root, 'server/brigade.mjs'))).replace(/^import .* from '\.\/academy-storage-recovery\.mjs';\n/m,'').replace(/^import .* from '\.\/network-timing\.mjs';\n/m,'').replace("import {compactBrigadeSnapshot,restoreBrigadeSnapshot} from '../src/game/brigade/snapshot';",'const {compactBrigadeSnapshot,restoreBrigadeSnapshot}=BrigadeSnapshot;')
// Keep module-private helper names scoped when composing the single-file Worker.
const scopedSource=(file,exports)=>`const {${exports.join(',')}}=(()=>{${readSource(join(root,file)).replace(/^import .*;\n/gm,'').replace(/^export /gm,'')}\nreturn {${exports.join(',')}};})();`;
const commanderArchiveSource=scopedSource('server/commander-archive-dialogue.mjs',['callCommanderArchiveAI']);
const commanderReportContextSource=scopedSource('server/commander-report-context.mjs',['readCommanderReportContext','resolveCommanderReportId']);
const networkTimingSource=scopedSource('server/network-timing.mjs',['measureNetworkRequest']);
const inboxPolicySource=scopedSource('shared/inbox-policy.mjs',['INBOX_RESET_AT']);
const messengerUnreadSource=scopedSource('server/messenger-unread.mjs',['inboxReceipts','ordinaryUnread','readSyncedInboxReceipts','saveInboxReceipts']);
const battleRadioSource=scopedSource('server/battle-radio.mjs',['battleRadioSchema','battleRadioInstructions','directBattleOrders','deliverBattleOrders']);
const commanderBattleSource=scopedSource('server/commander-battle.mjs',['readCommanderBattles','commanderBattleInstructions','commanderBattleStatus']);
const aiLessonsSource=scopedSource('shared/ai-lessons.mjs',['normalizeLessonMemory','validLessonMemory']);
const academyProvenanceSource=scopedSource('shared/academy-provenance.mjs',['normalizeBehaviorProvenance','normalizeCareerSkillChecks']);
const reportSchemaModule=await import(pathToFileURL(join(root,'shared/report-schema.mjs')).href);
const reportSchemaSource=scopedSource('shared/report-schema.mjs',Object.keys(reportSchemaModule));
const reportStorageSource=scopedSource('server/report-storage.mjs',['encodeStoredReport','decodeStoredReport','mergeReportEvidence','saveStoredReport']);
const replayChecksumSource=(await serverBuild({entryPoints:[join(root,'src/game/replayChunks.ts')],bundle:true,write:false,format:'iife',globalName:'ReplayChecksums',platform:'browser',target:'es2022'})).outputFiles[0].text+'\nconst {replayChecksum}=ReplayChecksums;';
const reportCatalogSource=scopedSource('server/report-catalog.mjs',['readReportCatalog']);
const reportProjectionsSource=scopedSource('server/report-projections.mjs',['runReportProjectionMaintenance']);
const trainingReplaysSource=scopedSource('server/training-replays.mjs',['handleTrainingReplayArchive']);
const campaignCareerSource=scopedSource('server/campaign-career.mjs',['syncCampaignCareer']);
// Compile artwork and sketch handlers independently. Serving either endpoint
// must not initialize the game simulation, Academy, or institutional data.
const workshopModule = async file => (await serverBuild({
  entryPoints: [join(root, 'server', file)], bundle: true, write: false,
  format: 'esm', platform: 'browser', target: 'es2022',
})).outputFiles[0].text
const fixtureImage = name => 'data:image/jpeg;base64,'+readFileSync(join(root,'qa/map-edit',name)).toString('base64')
const mapFixtureMetadata=JSON.parse(readFileSync(join(root,'qa/map-edit/owner-composition-fixture.json'),'utf8'))
const mapTestFixture={layout:mapFixtureMetadata.layout,generationRecipe:mapFixtureMetadata.generationRecipe,guideRole:mapFixtureMetadata.guideRole,guide:fixtureImage('owner-composition-guide.jpg'),
  style:fixtureImage('style-atlas-v5.jpg'),description:mapFixtureMetadata.description}
const mapArtSource=await workshopModule('map-art.mjs')
const mapSketchSource=await workshopModule('map-sketch.mjs')
const workshopRoomsSource=await workshopModule('workshop-rooms.ts')
const workshopProjectsSource=await workshopModule('workshop-projects.ts')
const verdictPolicySource=scopedSource('shared/battle-verdict-policy.mjs',['CONFIRMED_BATTLE_VERDICTS_ONLY']);
const registrySource=scopedSource('server/player-registry.mjs',['handlePlayerRegistryRequest','syncRegistryReport','backfillRegistry']);
const baseSupplySource=scopedSource('shared/base-supply.mjs',['validBaseSupplyMemory']);
const admissionSource=scopedSource('server/admission.mjs',['handleAdmissionRequest','enforceAdmission']);
const brigadeArtillerySource=scopedSource('shared/brigade-artillery.mjs',['validBrigadeArtilleryState','validBrigadeArtilleryEvent']);
// Bundle the complete investigation workflow so new domain transitions and
// evidence helpers cannot silently disappear from the emitted Worker.
const serviceSource=(await serverBuild({entryPoints:[join(root,'server/service-investigations.mjs')],bundle:true,write:false,format:'iife',globalName:'ServiceServer',platform:'browser',target:'es2022',loader:{'.webp':'empty','.png':'empty'}})).outputFiles[0].text+'\nconst {handleServiceInvestigations,syncServiceInvestigations,maintainServiceReadModels}=ServiceServer;';
const assetLoaders='{'+Object.entries(files).map(([path,name])=>JSON.stringify(path)+':()=>import('+JSON.stringify('./assets/'+name)+')').join(',')+'}'
const withoutRegistryImport=s=>withoutStreamImport(s).replace(/^import .* from '\.\/(?:player-registry|service-investigations)\.mjs';\n/gm,'');
const academySource=(await serverBuild({entryPoints:[join(root,'server/academy.ts')],bundle:true,write:false,format:'iife',globalName:'AcademyServer',platform:'browser',target:'es2022',loader:{'.webp':'empty','.png':'empty'},plugins:[sharedDoctrineLibrary]})).outputFiles[0].text;
const maintenanceSource=(await serverBuild({entryPoints:[join(root,'server/institution-maintenance.ts')],bundle:true,write:false,format:'iife',globalName:'InstitutionMaintenance',platform:'browser',target:'es2022',loader:{'.webp':'empty','.png':'empty'}})).outputFiles[0].text;
const schedulerSource=(await serverBuild({entryPoints:[join(root,'server/institution-scheduler.ts')],bundle:true,write:false,format:'iife',globalName:'InstitutionScheduler',platform:'browser',target:'es2022'})).outputFiles[0].text;
// The verdict module re-simulates battles with the real engine; map art is presentation only.
const battleVerdictsSource=buildSync({charset:'utf8',lineLimit:4000,entryPoints:[join(root,'server/battle-verdicts.ts')],bundle:true,write:false,format:'esm',platform:'browser',target:'es2022',loader:{'.webp':'empty','.png':'empty'}}).outputFiles[0].text;
const gameSource = `${gameLanguageSource}\n${playerLanguageSource}\n${networkTimingSource}\n${admissionSource}\n${brigadeSnapshotSource}\n${maintenanceSource}\n${schedulerSource}\n${academySource}\nconst {readAcademyState,archiveAcademyState,academyArchiveReader,withAiAccount,hasAiAccount,reserveAccountAI,settleAccountAI,withAiTrial,writeWithAcademyStorageRecovery,isAcademyStorageCapacityError}=AcademyServer;\n${reportSchemaSource}\n${reportCatalogSource}\n${reportProjectionsSource}\n${replayChecksumSource}\n${reportStorageSource}\n${aiContextSource}\n${commanderBattleSource}\n${battleRadioSource}\n${staffTacticsSource}\n${staffSelectorSource}\n${aiRouterSource}\n${commanderArchiveSource}\n${commanderReportContextSource}\n${operationsSource}\n${commanderSettingsSource}\n${academyProvenanceSource}\n${aiLessonsSource}\n${memorySource}\n${aiStreamSource}\n${accessSource}\n${verdictPolicySource}\n${registrySource}\n${campaignCareerSource}\n${baseSupplySource}\n${brigadeArtillerySource}\n${serviceSource}\nlet brigadeTerrainLoad,advisorContextLoad;
// One import and parse per isolate; failures are retried by the next request.
function loadBrigadeTerrain(){return brigadeTerrainLoad??=import('./data/brigade-terrain.js').then(module=>{globalThis.__COMBAT_BRIGADE_TERRAIN=module.default;},error=>{brigadeTerrainLoad=undefined;throw error;});}
function loadAdvisorContext(){return advisorContextLoad??=import('./data/advisor-context.js').then(module=>module.default,error=>{advisorContextLoad=undefined;throw error;});}
${withoutRegistryImport(advisorSource)}\n${withoutRegistryImport(enemyReportsSource)}\n${withoutStreamImport(enemySource)}\n${inboxPolicySource}\n${messengerUnreadSource}\n${archiveSource}\n${trainingReplaysSource}\n${withoutStreamImport(brigadeSource).replace("import {validBaseSupplyMemory} from '../shared/base-supply.mjs';\n",'').replace("import {validBrigadeArtilleryState} from '../shared/brigade-artillery.mjs';\n",'').replace(/^import .* from '\.\/training-replays\.mjs';\n/m,'').replace(/^import .* from '\.\/admission\.mjs';\n/m,'')}
export async function handleGameRequest(request,env,ctx,url) {
    AcademyServer.registerAcademyArchiveStorage(env.DB,env.REPLAYS);
    ServiceServer.registerAcademyArchiveStorage(env.DB,env.REPLAYS);
    if (url.pathname.startsWith('/api/institution-scheduler/') || url.pathname === '/mcp') await loadBrigadeTerrain();
    if (url.pathname.startsWith('/api/institution-scheduler/')) return InstitutionScheduler.handleInstitutionScheduler(request,env,{...AcademyServer});
    if (url.pathname === '/mcp') return InstitutionMaintenance.handleInstitutionMaintenance(request,env,{...AcademyServer,readInstitutionSchedulerStatus:InstitutionScheduler.readInstitutionSchedulerStatus,loadMapFixture:async()=>(await import('./map-test-fixture.js')).default,generateMap:async(uid,key,input,settings,storage)=>(await import('./workshop-art.js')).generateDirectMapArt(storage?{OPENAI_API_KEY:env.OPENAI_API_KEY,REPLAYS:storage}:env,uid,key,input,settings),inspectMapGeneration:async object=>(await import('./workshop-art.js')).inspectExistingMapArt(env,object,{checkModelAccess:true}),reviewMapGeneration:async object=>(await import('./workshop-art.js')).reviewStoredArtwork(env,object.key,object),runAcademyWork:(db,uid,now,options)=>AcademyServer.runAcademyWork(db,uid,now,{...options,env})});
    if (url.pathname === '/api/admission') return handleAdmissionRequest(request,env,{verifyPlayer});
    if (url.pathname === '/api/player-registry' || url.pathname.startsWith('/api/player-registry/')) return handlePlayerRegistryRequest(request, env, {verifyPlayer});
    if (url.pathname === '/api/service-investigations') return handleServiceInvestigations(request, env, {verifyPlayer});
    if (url.pathname.startsWith('/api/brigade/')) { const response = Promise.all([loadBrigadeTerrain(),loadAdvisorContext()]).then(([,advisorContext])=>handleBrigadeRequest(request, env, { campaignCareer:syncCampaignCareer, development:AcademyServer.readDevelopmentTasks, tactics:AcademyServer.handleTactics, academy:AcademyServer.handleAcademy, aiSchool:AcademyServer.handleAiSchool, academyWake:(db,uid)=>AcademyServer.wakeBattleRadio(db,uid,env), academyAfterBattle:AcademyServer.academyAfterBattle, academyOperational:AcademyServer.readOperationalAcademy, academyEnemyProfile:AcademyServer.readAcademyEnemyProfile, verifyPlayer, waitUntil: task=>ctx?.waitUntil(task), validateBriefing:validateAdvisorPlans,advisor:handleBrigadeAdvisor,enemy:handleEnemyAdvisor,enemyReports:handleEnemyReports,archive:readMessengerArchive,archiveConversation:archiveAdvisorConversation, advisorContext })); ctx?.waitUntil(response.then(()=>{})); return response; }
    return handleAccessRequest(request, env);
}
`.replace(/^import .* from '(?:\.\/report-storage|\.\/report-catalog|\.\/report-projections|\.\/player-language|\.\.\/shared\/report-schema|\.\.\/shared\/language)\.mjs';\n/gm,'')
const source = `const FILES = ${assetLoaders};
const AUTH_ORIGIN = ${JSON.stringify('https://'+firebasePublic.authDomain)};

function decodeBase64(value) {
  let offset=0;
  return new ReadableStream({pull(controller){
    if(offset>=value.length){controller.close();return;}
    // Base64 boundaries are multiples of four. Decode with backpressure so a
    // burst of map downloads cannot allocate dozens of complete binary copies.
    const binary=atob(value.slice(offset,offset+=65536));
    const bytes=new Uint8Array(binary.length);
    for(let i=0;i<binary.length;i++)bytes[i]=binary.charCodeAt(i);
    controller.enqueue(bytes);
  }});
}

async function proxyFirebaseAuth(request, url) {
  const upstreamUrl = new URL(url.pathname + url.search, AUTH_ORIGIN);
  const requestHeaders = new Headers(request.headers);
  for (const name of [...requestHeaders.keys()]) {
    if (
      name === 'authorization'
      || name === 'cookie'
      || name.startsWith('cf-')
      || name.startsWith('oai-')
      || name.startsWith('x-forwarded-')
    ) requestHeaders.delete(name);
  }
  const init = {
    method: request.method,
    headers: requestHeaders,
    redirect: 'manual',
  };
  if (request.method !== 'GET' && request.method !== 'HEAD') init.body = request.body;
  const upstreamResponse = await fetch(new Request(upstreamUrl, init));
  const headers = new Headers(upstreamResponse.headers);
  const location = headers.get('location');
  if (location && location.startsWith(AUTH_ORIGIN)) {
    headers.set('location', location.replace(AUTH_ORIGIN, url.origin));
  }
  return new Response(upstreamResponse.body, {
    status: upstreamResponse.status,
    statusText: upstreamResponse.statusText,
    headers,
  });
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/map-art/')) {
      const {handleMapArt}=await import('./workshop-art.js');
      const result=handleMapArt(request, env);
      ctx?.waitUntil(result.then(()=>{}));
      return result;
    }
    if (url.pathname === '/api/workshop-smoke/map-edit' || url.pathname === '/api/workshop-smoke/map-review' || url.pathname === '/api/workshop-smoke/online') {
      const {handleMapGenerationSmoke}=await import('./workshop-smoke.js');
      const response=handleMapGenerationSmoke(request,env,{
        loadArt:()=>import('./workshop-art.js'),
        loadRooms:()=>import('./workshop-rooms.js'),
        loadRoomSmoke:()=>import('./workshop-room-smoke.js'),
        loadFixture:async()=>(await import('./map-test-fixture.js')).default,
      });
      ctx?.waitUntil(response.then(()=>{},()=>{}));
      return response;
    }
    if (url.pathname === '/workshop/verify') {
      const identity=request.headers.get('oai-authenticated-user-email')?.trim().toLowerCase();
      if(request.method!=='GET' || !identity || identity!==env.INSTITUTION_OWNER_EMAIL?.trim().toLowerCase())
        return new Response('Для проверки нужен вход владельца игры.',{status:403,headers:{'cache-control':'no-store','content-type':'text/plain; charset=utf-8'}});
      return new Response(${JSON.stringify(readSource(join(root,'server/workshop-owner-preview.html')))},{headers:{'cache-control':'private, no-store','content-type':'text/html; charset=utf-8','x-frame-options':'DENY','x-content-type-options':'nosniff'}});
    }
    if (url.pathname === '/api/workshop-projects' || url.pathname.startsWith('/api/workshop-projects/')) {
      const {handleWorkshopProjects}=await import('./workshop-projects.js');
      return handleWorkshopProjects(request,env);
    }
    if (url.pathname.startsWith('/api/workshop-rooms/')) {
      const {handleWorkshopRoom}=await import('./workshop-rooms.js');
      return handleWorkshopRoom(request,env);
    }
    if (url.pathname === '/api/map-sketch') {
      const {handleMapSketch}=await import('./workshop-sketch.js');
      return handleMapSketch(request, env);
    }
    if (url.pathname === '/api/battle-verdicts' || url.pathname.startsWith('/api/battle-verdicts/')) {
      const {handleBattleVerdicts}=await import('./battle-verdicts.js');
      return handleBattleVerdicts(request,env);
    }
    if (url.pathname === '/mcp' || url.pathname.startsWith('/api/')) {
      const {handleGameRequest}=await import('./game-api.js');
      return handleGameRequest(request,env,ctx,url);
    }
    if (
      url.pathname === '/__/auth'
      || url.pathname.startsWith('/__/auth/')
      || url.pathname.startsWith('/__/firebase/')
    ) {
      return proxyFirebaseAuth(request, url);
    }

    ${portable?`const asset=await env.ASSETS.fetch(request);const assetHeaders=new Headers(asset.headers);assetHeaders.set('x-content-type-options','nosniff');assetHeaders.set('cache-control',url.pathname.startsWith('/assets/')?'public, max-age=31536000, immutable':'no-cache');return new Response(asset.body,{status:asset.status,headers:assetHeaders});`:''}
    // Missing content-hashed assets must never become cacheable SPA HTML.
    if (url.pathname.startsWith('/assets/') && !FILES[url.pathname]) {
      return new Response(request.method === 'HEAD' ? null : 'Not found', {status:404,headers:{'cache-control':'no-store','content-type':'text/plain; charset=utf-8','x-content-type-options':'nosniff'}});
    }
    const load = FILES[url.pathname] || FILES['/index.html'];
    if (!load) return new Response('Not found', { status: 404 });
    const file = (await load()).default;
    const headers = new Headers({
      'content-type': file.type,
      'cache-control': url.pathname.startsWith('/assets/')
        ? 'public, max-age=31536000, immutable'
        : 'no-cache',
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'strict-origin-when-cross-origin',
      'permissions-policy': 'camera=(), microphone=(), geolocation=()',
    });
    return new Response(request.method === 'HEAD' ? null : decodeBase64(file.body), { headers });
  },
};
`

async function writeWorker(directory) {
  mkdirSync(directory,{recursive:true})
  mkdirSync(join(directory,'data'),{recursive:true})
  const modules={...dataModules,'index.js':source,'game-api.js':gameSource,'workshop-art.js':mapArtSource,'workshop-smoke.js':readSource(join(root,'server/map-generation-smoke.mjs')),'workshop-room-smoke.js':readSource(join(root,'server/workshop-room-smoke.mjs')),'workshop-sketch.js':mapSketchSource,'workshop-rooms.js':workshopRoomsSource,'workshop-projects.js':workshopProjectsSource,'battle-verdicts.js':battleVerdictsSource,'map-test-fixture.js':dataModule(mapTestFixture)}
  for(const [name,contents] of Object.entries(modules)) writeFileSync(join(directory,name),contents)
  // Import every emitted route during the build; production only imports the
  // one needed for the incoming request.
  for(const name of Object.keys(modules)) await import(pathToFileURL(join(directory,name)).href)
}
if(portable){
 const output=join(root,'portable');rmSync(output,{recursive:true,force:true});cpSync(dist,join(output,'public'),{recursive:true});await writeWorker(join(output,'server'));console.log('Portable Worker + static assets: portable/');process.exit(0)
}
mkdirSync(join(dist, '.openai'), { recursive: true })
await writeWorker(join(dist,'server'))
mkdirSync(join(dist,'server','assets'),{recursive:true})
for(const module of assetModules)writeFileSync(join(dist,'server','assets',module.name),dataModule(module.asset))
writeFileSync(join(dist, '.openai', 'hosting.json'), readFileSync(join(root, '.openai', 'hosting.json')))

cpSync(join(root, 'drizzle'), join(dist, '.openai', 'drizzle'), { recursive: true })

// All public bytes are embedded in FILES and served by this Worker. Shipping a
// second asset tree doubles the deployment archive and is unnecessary.
for (const name of readdirSync(dist)) {
  if (!['server', '.openai', 'screenshot.jpeg'].includes(name)) rmSync(join(dist, name), { recursive: true, force: true })
}
