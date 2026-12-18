import {isAcademyStorageCapacityError} from './academy-storage-recovery.mjs';
import {readPlayerLanguage,savePlayerLanguage,withPlayerLanguage} from './player-language.mjs';
import {withRequestGameLocale} from '../shared/language.mjs';
import {measureNetworkRequest} from './network-timing.mjs';
import {enforceAdmission} from './admission.mjs';
import {handleTrainingReplayArchive} from './training-replays.mjs';
import {withAiAccount} from './ai-account-budget.ts';
import {MAX_REPORT_REQUEST_BYTES,reportByteLength} from '../shared/report-schema.mjs';
import {validDoctrine} from '../shared/commander-settings.mjs';
import {validOperations,validDecisionMs,directOperationOrders,operationSummary} from '../shared/operations.mjs';
import {rememberBattle,readCommanderMemory,memoryInstructions} from './commander-memory.mjs';
import {streamDialogue} from './ai-stream.mjs';
import {validBrigadeArtilleryState} from '../shared/brigade-artillery.mjs';
import {validBaseSupplyMemory} from '../shared/base-supply.mjs';
import {compactBrigadeSnapshot,restoreBrigadeSnapshot} from '../src/game/brigade/snapshot';
// Brigade rooms share the existing verified Firebase identity and D1 binding.
const brigadeAuthCache = new Map();
const brigadeAuthCacheLimit = 200;
async function authenticatedBrigadePlayer(token,now,dependencies) {
  const cached=brigadeAuthCache.get(token);
  if(cached&&cached.until>now){
    // Touch only recency: using a token must not extend revocation/expiry TTL.
    brigadeAuthCache.delete(token);brigadeAuthCache.set(token,cached);
    return cached.player;
  }
  brigadeAuthCache.delete(token);
  const player=await dependencies.verifyPlayer(token,now,dependencies.fetcher);
  let until=now+60000;
  // Verification remains authoritative. Never cache a verified JWT past exp;
  // injected opaque identities used by isolated tests retain the same 60s TTL.
  try{const exp=JSON.parse(atob(token.split('.')[1].replace(/-/g,'+').replace(/_/g,'/'))).exp;if(Number.isFinite(exp))until=Math.min(until,exp*1000);}catch{}
  while(brigadeAuthCache.size>=brigadeAuthCacheLimit)brigadeAuthCache.delete(brigadeAuthCache.keys().next().value);
  if(until>now)brigadeAuthCache.set(token,{player,until});
  return player;
}
const brJson = (body, status=200) => Response.json(body,{status,headers:{'cache-control':'no-store','x-content-type-options':'nosniff'}});
const brFail = (status,message) => { throw Object.assign(new Error(message),{status}); };
const brParse = text => { try{return JSON.parse(text);}catch{brFail(400,'Неверный формат данных');} };
const brSides = ['blue','red'];
const brCell = p => p && Number.isInteger(p.col)&&Number.isInteger(p.row)&&p.col>=0&&p.col<10&&p.row>=0&&p.row<20;
const validBrigadeSpeedConfig = config => config && (config.speedRules===undefined
  ? config.gameSpeed===undefined||[1,.5,.25].includes(config.gameSpeed)
  : config.speedRules===2&&(config.gameSpeed===undefined||[1,.75,.5].includes(config.gameSpeed)));
const sameBrigadeSpeed = (a,b) => validBrigadeSpeedConfig(a)&&validBrigadeSpeedConfig(b)&&(a.gameSpeed??1)===(b.gameSpeed??1)&&a.speedRules===b.speedRules;
export function validBrigadeSnapshot(s,config) {
  const number=n=>Number.isFinite(n)&&n>=0, object=v=>v&&typeof v==='object'&&!Array.isArray(v);
  const army=items=>Array.isArray(items)&&items.length<=1500&&items.every(v=>object(v)&&typeof v.id==='string'&&brSides.includes(v.side)&&number(v.troops)&&Number.isFinite(v.x)&&Number.isFinite(v.y));
  if(s?.config?.startingSectorTroops!==config.startingSectorTroops||s?.config?.startingReserve!==config.startingReserve)return false;
  if(!sameBrigadeSpeed(s?.config,config))return false;
  if(s?.recording&&(!sameBrigadeSpeed(s.recording.config,config)||s.recording.config?.defenseRules!==config.defenseRules))return false;
  if(config.defenseRules!==undefined&&(![1,2].includes(config.defenseRules)||config.tacticalRules!==1))return false;
  if(!s||s.revision!==1||(s.config?.tacticalRules!==undefined&&s.config.tacticalRules!==1)||s.config?.defenseRules!==config.defenseRules||s.config?.tacticalRules!==config.tacticalRules||s.config?.artilleryMobility!==config.artilleryMobility||s.config?.terrainRules!==config.terrainRules||s.config?.logisticsRules!==config.logisticsRules||s.config?.reserveIntakeRules!==config.reserveIntakeRules||s.config?.artilleryRules!==config.artilleryRules||s.config?.count!==config.count||s.config?.seed!==config.seed||s.config?.difficulty!==config.difficulty||s.config?.officers!==config.officers||!number(s.time)||!number(s.tick)||!number(s.sequence)||!number(s.nextCommander)||![null,'blue','red','draw'].includes(s.winner))return false;
  if(s.networkReceipts!==undefined&&(!Array.isArray(s.networkReceipts)||s.networkReceipts.length>128||!s.networkReceipts.every(r=>r&&Number.isSafeInteger(r.id)&&r.id>0&&typeof r.requestId==='string'&&/^[a-zA-Z0-9-]{8,80}$/.test(r.requestId)&&typeof r.accepted==='boolean'&&Number.isSafeInteger(r.tick)&&r.tick>=0&&(r.reason===undefined||typeof r.reason==='string'&&r.reason.length<=500))))return false;
  if(!Array.isArray(s.sectors)||s.sectors.length!==config.count||!Array.isArray(s.convoys)||!Array.isArray(s.notices)||!Array.isArray(s.lostSectors))return false;
  if(!brSides.every(side=>Array.isArray(s.reserve?.[side])&&s.reserve[side].length===config.count&&s.reserve[side].every(number)))return false;
  if(s.brigadeArtillery!==undefined&&!validBrigadeArtilleryState(s.brigadeArtillery,config.count,s.time)||config.artilleryRules===1&&s.brigadeArtillery===undefined)return false;
  const sector=i=>Number.isInteger(i)&&i>=0&&i<config.count;
  const point=p=>object(p)&&Number.isFinite(p.x)&&Number.isFinite(p.y)&&p.x>=0&&p.x<=1.54&&p.y>=0&&p.y<=1;
  const integer=n=>Number.isSafeInteger(n)&&n>=0;
  const supplied=log=>object(log)&&Object.keys(log).every(k=>['sequence','convoyId','amount','time','sector','side','kind'].includes(k))&&integer(log.sequence)&&log.sequence<=s.sequence&&integer(log.convoyId)&&integer(log.amount)&&log.amount>0&&log.amount<=10000&&number(log.time)&&log.time<=s.time&&sector(log.sector)&&brSides.includes(log.side)&&['rear','reinforce','withdraw','neighbor'].includes(log.kind);
  if(s.logisticsArrivals!==undefined&&(config.logisticsRules!==1||!Array.isArray(s.logisticsArrivals)||s.logisticsArrivals.length>256||!s.logisticsArrivals.every((log,i)=>supplied(log)&&(i===0||log.sequence>s.logisticsArrivals[i-1].sequence&&log.time>=s.logisticsArrivals[i-1].time))))return false;
  if(s.logisticsIntents!==undefined&&(!object(s.logisticsIntents)||Object.keys(s.logisticsIntents).length>256||!Object.entries(s.logisticsIntents).every(([key,value])=>/^(blue|red):[a-zA-Z0-9:_-]{8,96}$/.test(key)&&typeof value==='string'&&value.length<=512)))return false;
  if(s.convoys.length>2000||new Set(s.convoys.map(c=>c?.id)).size!==s.convoys.length||!s.convoys.every(c=>object(c)&&integer(c.id)&&brSides.includes(c.side)&&sector(c.from)&&sector(c.to)&&number(c.amount)&&number(c.elapsed)&&number(c.duration)&&c.duration>0&&['rear','reinforce','withdraw','neighbor'].includes(c.kind)
    &&(c.route===undefined||Array.isArray(c.route)&&c.route.length<=(600)&&c.route.every(point)&&(c.route.length>=1||c.routeBlocked===true&&point(c.position)))
    &&(c.paused===undefined||typeof c.paused==='boolean')&&(c.routeBlocked===undefined||typeof c.routeBlocked==='boolean')
    &&(c.position===undefined||point(c.position))&&(c.exit===undefined||brCell(c.exit))&&(c.entry===undefined||brCell(c.entry))
    &&(c.waiting===undefined||['route','entry','supply','capacity'].includes(c.waiting))
    &&(c.arrivedAt===undefined||config.logisticsRules===1&&c.kind==='reinforce'&&number(c.arrivedAt)&&c.arrivedAt<=s.time&&c.elapsed+1e-7>=c.duration)
    &&(c.delivered===undefined||integer(c.delivered)&&c.delivered<=10000)
    &&(config.reserveIntakeRules!==1||c.arrivedAt===undefined||c.intake!==undefined)
    &&(c.intake===undefined||config.reserveIntakeRules===1&&c.kind==='reinforce'&&c.arrivedAt!==undefined&&object(c.intake)&&Object.keys(c.intake).every(k=>['size','credit','at'].includes(k))&&integer(c.intake.size)&&c.intake.size>=c.amount&&c.intake.size>0&&c.intake.size<=10000&&number(c.intake.credit)&&c.intake.credit<1&&number(c.intake.at)&&c.intake.at<=s.sectors[c.to]?.game?.time)
    &&(config.logisticsRules!==1||c.elapsed<=c.duration+1e-7&&c.amount<=10000&&(c.kind!=='neighbor'||Math.abs(c.to-c.from)===1))))return false;
  if(s.transfers!==undefined&&(!Array.isArray(s.transfers)||s.transfers.length>2000||!s.transfers.every(t=>object(t)&&Number.isInteger(t.id)&&brSides.includes(t.side)&&sector(t.sector)&&sector(t.target)&&['withdraw','transfer'].includes(t.kind)&&number(t.amount)&&object(t.cohort)&&Object.keys(t.cohort).length<=1500&&Object.values(t.cohort).every(number)&&(t.exit===undefined||brCell(t.exit))&&(t.entry===undefined||brCell(t.entry)))))return false;
  return s.sectors.every((sec,i)=>{
    const g=sec?.game;
    if(g?.match?.artilleryMobility!==config.artilleryMobility)return false;
    if(config.terrainRules&&(g?.match?.terrainRules!==config.terrainRules||g?.fieldIntel?.revision!==1))return false;
    if(g?.match?.logisticsRules!==config.logisticsRules)return false;
    if(brSides.some(side=>{
      const gun=g?.[side+'Art'],path=gun?.mobilityPath;
      return path!==undefined&&(config.artilleryMobility!==1||!Array.isArray(path)||path.length>50||!path.every(p=>brCell(p)&&Math.abs(p.row-(side==='blue'?19:0))<=4))
        ||config.artilleryMobility===1&&gun?.moving&&(!path?.length||path.at(-1).col!==gun.targetX||path.at(-1).row!==gun.targetY);
    }))return false;
    if(g?.baseSupply!==undefined&&(config.logisticsRules!==1||!validBaseSupplyMemory(g.baseSupply,g.blueBases,g.redBases,g.time)))return false;
    const map=4-Math.floor(config.count/2)+i;
    if(!g||!(g.match?.mapId===`brigade-${map}`||map===4&&g.match?.mapId==='mining-v1')||!army(g.blueBases)||!army(g.redBases)||g.blueBases.length!==4||g.redBases.length!==4||!army(g.outposts)||!army(g.columns)||!object(g.nextEntitySeq)||!object(g.stats)||!object(g.stats.casualties))return false;
    if(!['projectiles','damageNumbers','combatFlashes'].every(key=>Array.isArray(g[key]))||!object(sec.logistics)||!object(sec.nextAction)||!object(sec.orders))return false;
    return brSides.every(side=>object(sec.orders[side])&&Number.isFinite(g[side+'Art']?.hp)&&Number.isFinite(g[side+'Art']?.x)&&Number.isFinite(g[side+'Art']?.y)&&number(sec.nextAction[side]));
  });
}
export function validBrigadeCommand(c, seat, count) {
  if(!c||typeof c!=='object'||Array.isArray(c))return false;
  const commander=seat.sector===-1,sector=Number.isInteger(c.sector)&&c.sector>=0&&c.sector<count;
  const percent=Number.isFinite(c.percent)&&c.percent>=1&&c.percent<=100;
  if(['deploy','fire','artillery'].includes(c.type))return !commander&&c.sector===seat.sector&&brCell(c.to)&&(c.type!=='deploy'||(brCell(c.from)&&percent));
  if(c.type==='brigade-fire')return commander&&sector&&brCell(c.to)&&['precision','cross'].includes(c.mode)&&Number.isSafeInteger(c.shot)&&c.shot>0&&typeof c.commandId==='string'&&/^[a-zA-Z0-9:_-]{8,96}$/.test(c.commandId);
  if(c.type==='signal')return !commander&&c.sector===seat.sector&&['normal','danger','critical'].includes(c.level);
  if(!commander)return false;
  if(['cancel-transfer','reroute-transfer','cancel-convoy','reroute-convoy'].includes(c.type)){
    const id=c.type.endsWith('transfer')?c.taskId:c.convoyId;
    if(!Number.isInteger(id)||id<0)return false;
    if(c.type.startsWith('cancel'))return true;
    if(c.percent!==undefined&&!percent||c.amount!==undefined&&(!Number.isInteger(c.amount)||c.amount<1||c.amount>10000)||c.percent!==undefined&&c.amount!==undefined||c.requestId!==undefined&&(typeof c.requestId!=='string'||!/^[a-zA-Z0-9:_-]{8,96}$/.test(c.requestId)))return false;
    return Number.isInteger(c.to)&&c.to>=0&&c.to<count&&(c.type==='reroute-transfer'?['withdraw','transfer']:['rear','reinforce']).includes(c.kind);
  }
  if(['reinforce','rear'].includes(c.type))return Number.isInteger(c.from)&&c.from>=0&&c.from<count&&Number.isInteger(c.to)&&c.to>=0&&c.to<count&&Number.isInteger(c.amount)&&c.amount>0&&c.amount<=10000;
  if(!sector)return false;
  if(c.type==='clear')return c.kind===undefined||['defend','reserve','attack','retreat'].includes(c.kind);
  if(c.type==='cross')return true;
  if(c.type==='order')return ['defend','reserve','attack','retreat'].includes(c.kind)&&brCell(c.from)&&brCell(c.to)&&percent&&(c.kind!=='reserve'||(Number.isInteger(c.amount)&&c.amount>=1&&c.amount<=99))&&(c.path===undefined||(Array.isArray(c.path)&&c.path.length<=80&&c.path.every(brCell)))&&(c.shape===undefined||['line','area'].includes(c.shape))&&(c.radius===undefined||(Number.isFinite(c.radius)&&c.radius>=1&&c.radius<=5));
  const amount=c.amount===undefined||(Number.isInteger(c.amount)&&c.amount>0&&c.amount<=10000);
  const source=c.sourceId===undefined||(typeof c.sourceId==='string'&&c.sourceId.length<=100);
  if(c.type==='withdraw')return percent&&amount&&source&&Number.isInteger(c.to)&&c.to>=0&&c.to<count;
  if(c.type==='transfer')return percent&&amount&&source&&Number.isInteger(c.to)&&c.to>=0&&c.to<count&&c.to!==c.sector;
  return false;
}
export function validBriefingProfile(p){
 const object=v=>v&&typeof v==='object'&&!Array.isArray(v), doctrine=validDoctrine;
 if(!object(p)||p.revision!==1||!doctrine(p.group)||!object(p.personal)||!object(p.plans)||!object(p.chats))return false;
 const district=k=>/^[0-8]$/.test(k);
 if(!validOperations(p.operations))return false;
 if(!Object.entries(p.personal).every(([k,v])=>district(k)&&doctrine(v)))return false;
 if(!Object.entries(p.plans).every(([k,v])=>district(k)&&object(v)&&Object.entries(v).every(([kind,o])=>['defend','reserve','attack'].includes(kind)&&validBrigadeCommand({...o,type:'order',kind,sector:0},{sector:-1},9))))return false;
 if(p.officers!==undefined&&(!object(p.officers)||!Object.entries(p.officers).every(([k,v])=>district(k)&&object(v)&&typeof v.name==='string'&&v.name.trim().length>=1&&v.name.length<=32&&Number.isInteger(v.avatar)&&v.avatar>=0&&v.avatar<=8)))return false;
 if(p.standing!==undefined&&(!Array.isArray(p.standing)||p.standing.length>60||!p.standing.every(v=>object(v)&&typeof v.id==='string'&&typeof v.text==='string'&&v.text.length<=800&&Number.isFinite(v.at)&&(v.thread==='group'||district(v.thread)))))return false;
 return Object.entries(p.chats).every(([k,messages])=>(k==='group'||district(k))&&Array.isArray(messages)&&messages.length<=2000&&messages.every(m=>object(m)&&typeof m.id==='string'&&['commander','officer'].includes(m.who)&&typeof m.text==='string'&&m.text.length<=5000&&Number.isFinite(m.at)&&(!m.map||object(m.map)&&Number.isInteger(m.map.district)&&m.map.district>=-1&&m.map.district<9&&Array.isArray(m.map.strokes)&&m.map.strokes.length<=24&&m.map.strokes.every(st=>['defend','reserve','attack'].includes(st.kind)&&Array.isArray(st.points)&&st.points.length<=160&&st.points.every(q=>Number.isFinite(q.x)&&Number.isFinite(q.y)&&q.x>=0&&q.x<=1&&q.y>=0&&q.y<=1)))));
}
const battleBriefing=p=>p?{revision:1,group:p.group,personal:p.personal??{},plans:p.plans??{},chats:{},officers:p.officers??{},standing:p.standing??[],operations:p.operations??{},executionRevision:2}:undefined;
export async function handleBrigadeRequest(request,env,dependencies={}) {
  env=withRequestGameLocale(env,request);
  const online=/^\/api\/brigade\/(?:B[A-HJ-NP-Z2-9]{5}|create)(?:\/|$)/.test(new URL(request.url).pathname);
  return online?measureNetworkRequest(env,measuredEnv=>handleBrigadeRequestInner(request,measuredEnv,dependencies)):handleBrigadeRequestInner(request,env,dependencies);
}
async function handleBrigadeRequestInner(request,env,dependencies={}) {
  const url=new URL(request.url),now=dependencies.now?.()??Date.now(),db=env?.DB,requestId=crypto.randomUUID();
  try{
    if(!db)brFail(503,'Связь с комнатой временно недоступна');
    const origin=request.headers.get('origin');if(origin&&origin!==url.origin)brFail(403,'Недопустимый источник запроса');
    const token=request.headers.get('authorization')?.match(/^Bearer (\S+)$/)?.[1];
    if(!token)brFail(401,'Войдите в аккаунт');
    const player=await authenticatedBrigadePlayer(token,now,dependencies);
    const uid=player.uid,parts=url.pathname.split('/').filter(Boolean),code=parts[2],action=parts[3];
    env=withAiAccount(env,uid);
    let body={};
    if(request.method==='POST'){
      const raw=await request.text();if(['reports','enemy-reports'].includes(code)?reportByteLength(raw)>MAX_REPORT_REQUEST_BYTES:raw.length>((action==='replay'||['briefing','advisor','enemy','enemy-lessons','enemy-chat','enemy-plan','staff-plan','academy','tactics','training-replays'].includes(code))?2000000:action==='sync'?8*1024*1024:code==='chat-archive'&&url.searchParams.get('readReceipts')==='1'?32000:4096))brFail(413,'Слишком большой запрос');body=brParse(raw);
      if(!body||typeof body!=='object'||Array.isArray(body))brFail(400,'Неверный запрос');
    }else if(request.method!=='GET')brFail(405,'Метод не поддерживается');
    if(code==='language'){
      const locale=request.method==='POST'?await savePlayerLanguage(db,uid,body.locale,now):await readPlayerLanguage(db,uid);
      return brJson({locale});
    }
    // Missing headers (recovered/deferred requests) use this owner's saved choice.
    // Do not add a preference read to the high-frequency online battle paths.
    if(['advisor','enemy-chat','enemy-plan','staff-plan','academy'].includes(code)||(code==='tactics'&&body?.action==='chat'))env=await withPlayerLanguage(env,db,uid);
    if(code==='training-replays')return brJson(await handleTrainingReplayArchive({request,env,uid,body,url}));
    if(code==='campaign-career'){
      if(request.method!=='POST')brFail(405,'Метод не поддерживается');
      return brJson(await dependencies.campaignCareer(db,uid,body,now));
    }
    if(code==='development'){if(request.method!=='GET')brFail(405,'Метод не поддерживается');if(!dependencies.development)brFail(503,'Задачи временно недоступны');return brJson(await dependencies.development(db,uid,request));}
    if(code==='tactics')return brJson(await dependencies.tactics({db,uid,body,request,env,fetcher:dependencies.fetcher,waitUntil:dependencies.waitUntil}));
    if(code==='academy'){if(!dependencies.academy)brFail(503,'Академия временно недоступна');return brJson(await dependencies.academy({env,fetcher:dependencies.fetcher,request,db,uid,body,now,waitUntil:dependencies.waitUntil}));}
    if(code==='ai-school'){if(!dependencies.aiSchool)brFail(503,'Школа Академии временно недоступна');return brJson(await dependencies.aiSchool({db,uid,body,request,now}));}
    if(code==='enemy-reports'){if(!dependencies.enemyReports)brFail(503,'Отчёты временно недоступны');const result=await dependencies.enemyReports({request,db,uid,body,url});if(request.method==='POST'&&dependencies.academyAfterBattle)dependencies.waitUntil?.(dependencies.academyAfterBattle(db,uid,env).catch(error=>console.error('[academy] Report training deferred',error)));return brJson(result);}
    if(code==='chat-archive'){
      if(request.method!=='GET'&&!(request.method==='POST'&&url.searchParams.get('readReceipts')==='1'))brFail(405,'Метод не поддерживается');
      if(!dependencies.archive)brFail(503,'Архив временно недоступен');
      return brJson(await dependencies.archive({db,uid,url,request,body}));
    }
    if(request.method==='POST'&&['advisor','enemy-chat'].includes(code)&&dependencies.archiveConversation){
      const handler=code==='advisor'?dependencies.advisor:dependencies.enemy;
      if(!handler)brFail(503,'Мессенджер временно недоступен');
      const run=async onDraft=>{const result=await dependencies.archiveConversation({db,uid,body,code,now,onDraft,run:checkpoint=>handler({request,env,uid,body,code,url,now,context:dependencies.advisorContext??[],fetcher:dependencies.fetcher??fetch,onDraft:checkpoint,deferCommit:true})});if(result.liveOrder?.accepted?.length&&dependencies.academyWake)dependencies.waitUntil?.(dependencies.academyWake(db,uid).catch(error=>console.error('[radio] Battle wake deferred',error)));return result;};
      return body.stream===true?streamDialogue(run,dependencies.waitUntil):brJson(await run());
    }
    if(['enemy','enemy-lessons','enemy-chat','enemy-plan','staff-plan'].includes(code)){if(!dependencies.enemy)brFail(503,'Связь с вражеским штабом недоступна');return brJson(await dependencies.enemy({request,env,uid,body,code,now,fetcher:dependencies.fetcher??fetch}));}
    if(['advisor','reports'].includes(code)){if(!dependencies.advisor)brFail(503,'Штабной сервис недоступен');const result=await dependencies.advisor({request,env,uid,body,code,url,now,context:dependencies.advisorContext??[],fetcher:dependencies.fetcher??fetch});if(code==='reports'&&request.method==='POST'&&dependencies.academyAfterBattle)dependencies.waitUntil?.(dependencies.academyAfterBattle(db,uid,env).catch(error=>console.error('[academy] Report training deferred',error)));return brJson(result);}
    if(code==='briefing'){
      if(request.method==='GET'){const item=await restoreExecutableBriefing(db,uid,now);return brJson({profile:item?battleBriefing(brParse(item.payload)):null,version:item?.version??0,memory:await readCommanderMemory(db,uid,'brigade','friendly')});}
      if(!validBriefingProfile(body.profile)||!Number.isInteger(body.version)||body.version<0)brFail(400,'Проверьте установки и карту');
      dependencies.validateBriefing?.(body.profile,dependencies.advisorContext??[]);
      let result;
      if(body.version===0)result=await db.prepare('INSERT OR IGNORE INTO brigade_briefings(uid,payload,version,updated_at) VALUES (?,?,1,?)').bind(uid,JSON.stringify(battleBriefing(body.profile)),now).run();
      else result=await db.prepare('UPDATE brigade_briefings SET payload=?,version=version+1,updated_at=? WHERE uid=? AND version=?').bind(JSON.stringify(battleBriefing(body.profile)),now,uid,body.version).run();
      if(!result.meta?.changes)brFail(409,'Чаты изменены в другой вкладке. Откройте мессенджер заново; скопируйте неотправленный текст.');
      return brJson({version:body.version+1});
    }
    const nickname=String(body.nickname||'Комбат').trim().slice(0,32)||'Комбат';
    if(code==='create'&&request.method==='POST'){
      if(request.headers.get('x-combat-artillery-mobility')!=='1')brFail(409,'Обновите игру для свободного перемещения артиллерии');
      if(request.headers.get('x-combat-reserve-intake')!=='1')brFail(409,'Обновите игру: резерв комбрига теперь поступает партией за 10 секунд');
      if(request.headers.get('x-combat-terrain-rules')!=='2')brFail(409,'Обновите игру: теперь действуют маскировка и разведка малых групп');
      if(body.count!==9)brFail(400,'Доступен только фронт из девяти районов обороны');
      if(!['ai','people'].includes(body.officers)||!['basic','tactical','adaptive','exam'].includes(body.difficulty))brFail(400,'Проверьте параметры фронта');
      if(body.startingSectorTroops!==undefined&&![100,200,300].includes(body.startingSectorTroops)||body.startingReserve!==undefined&&![500,1000,1500].includes(body.startingReserve))brFail(400,'Проверьте начальные силы бригады');
      if(body.gameSpeed!==undefined&&![1,.75,.5].includes(body.gameSpeed)||body.speedRules!==undefined&&body.speedRules!==2)brFail(400,'Проверьте скорость игры');
      if(body.gameSpeed!==undefined&&body.gameSpeed!==1&&request.headers.get('x-combat-brigade-speed')!=='2')brFail(409,'Обновите игру для выбора скорости боя');
      const forces={};
      if(body.startingSectorTroops>100)forces.startingSectorTroops=body.startingSectorTroops;
      if(body.startingReserve>500)forces.startingReserve=body.startingReserve;
      if(Object.keys(forces).length&&request.headers.get('x-combat-brigade-forces')!=='1')brFail(409,'Обновите игру для выбора начальных сил');
      const seat=body.seat??{side:'blue',sector:-1};
      if(!brSides.includes(seat.side)||!Number.isInteger(seat.sector)||seat.sector< -1||seat.sector>=9)brFail(400,'Выберите сторону и должность');
      const active=await db.prepare("SELECT COUNT(*) AS n FROM brigade_rooms WHERE host_uid=? AND status!='finished' AND updated_at>?").bind(uid,now-7200000).first();
      if(active.n>=5)brFail(409,'Сначала завершите созданные комнаты');
      await enforceAdmission(request,env,uid,now);
      const alphabet='ABCDEFGHJKLMNPQRSTUVWXYZ23456789',bytes=crypto.getRandomValues(new Uint8Array(5));
      const roomCode='B'+Array.from(bytes,v=>alphabet[v%alphabet.length]).join('');
      const savedBriefing=await db.prepare('SELECT payload FROM brigade_briefings WHERE uid=?').bind(uid).first();
      const config={...forces,...(body.gameSpeed!==undefined&&body.gameSpeed!==1?{gameSpeed:body.gameSpeed,speedRules:2}:{}),...(request.headers.get('x-combat-tactical-rules')==='1'?{tacticalRules:1,...(['1','2'].includes(request.headers.get('x-combat-defense-rules'))?{defenseRules:Number(request.headers.get('x-combat-defense-rules'))}:{})}:{}),terrainRules:2,logisticsRules:1,reserveIntakeRules:1,artilleryRules:1,artilleryMobility:1,worldLayout:2,briefings:seat.sector===-1&&savedBriefing?{[seat.side]:battleBriefing(brParse(savedBriefing.payload))}:{},count:9,officers:body.officers,difficulty:body.difficulty,seed:crypto.getRandomValues(new Uint32Array(1))[0]};
      await db.batch([
        db.prepare("INSERT INTO brigade_rooms (code,host_uid,config,status,created_at,updated_at,version,ack) VALUES (?,?,?,'waiting',?,?,0,0)").bind(roomCode,uid,JSON.stringify(config),now,now),
        db.prepare("INSERT INTO brigade_members (room,uid,side,sector,nickname,seen) VALUES (?,?,?,?,?,?)").bind(roomCode,uid,seat.side,seat.sector,nickname,now),
        db.prepare('INSERT INTO brigade_sides (room,uid,side) VALUES (?,?,?)').bind(roomCode,uid,seat.side)
      ]);return brJson({code:roomCode});
    }
    if(!/^B[A-HJ-NP-Z2-9]{5}$/.test(code||''))brFail(404,'Комната не найдена');
    const conditionalRead=request.method==='GET'&&!action;
    const since=Number(url.searchParams.get('version')??-1);
    if(conditionalRead&&(!Number.isSafeInteger(since)||since< -1))brFail(400,'Некорректная версия комнаты');
    // Room, caller membership and irrevocable side are one consistent read.
    // Only polls/start need a roster. Commands, sync and archive uploads never
    // transfer the previous full snapshot from D1 to the Worker.
    const fields=['r.code','r.host_uid','r.config','r.status','r.created_at','r.updated_at','r.version','r.ack',
      'm.uid AS member_uid','m.side AS member_side','m.sector AS member_sector','m.nickname AS member_nickname','m.seen AS member_seen','s.side AS own_side'];
    const parameters=[];
    if(conditionalRead){
      fields.push('CASE WHEN r.version>? AND m.uid IS NOT NULL THEN r.snapshot ELSE NULL END AS snapshot');parameters.push(since);
      fields.push(`CASE WHEN r.host_uid=? AND m.uid IS NOT NULL THEN (
        CASE WHEN r.version>? AND r.snapshot IS NOT NULL THEN NULL ELSE (
        SELECT json_group_array(json_object('id',id,'side',side,'sector',sector,'payload',payload,'requestId',request_id))
        FROM (SELECT id,side,sector,payload,request_id FROM brigade_commands WHERE room=r.code AND id>max(r.ack,?) ORDER BY id LIMIT 100)
        ) END
      ) ELSE '[]' END AS commands_json`);parameters.push(uid,since,Number(url.searchParams.get('after'))||0);
    }else if(action==='replay'&&request.method==='GET'){
      fields.push("CASE WHEN m.uid IS NOT NULL AND (r.host_uid=? OR r.status='finished') THEN json_extract(r.snapshot,'$.recording.replayBlocks') ELSE NULL END AS replay_blocks");parameters.push(uid);
    }
    if(conditionalRead||action==='start')fields.push(`(
      SELECT json_group_array(json_object('uid',uid,'side',side,'sector',sector,'nickname',nickname,'seen',seen))
      FROM (SELECT uid,side,sector,nickname,seen FROM brigade_members WHERE room=r.code ORDER BY side,sector)
    ) AS members_json`);
    const room=(await db.prepare(`SELECT ${fields.join(',')} FROM brigade_rooms r
      LEFT JOIN brigade_members m ON m.room=r.code AND m.uid=?
      LEFT JOIN brigade_sides s ON s.room=r.code AND s.uid=? WHERE r.code=?`).bind(...parameters,uid,uid,code).all()).results[0];
    if(!room)brFail(404,'Комната не найдена');
    const config=brParse(room.config);
    if(config.count!==9&&['join','select-side','start','command','sync'].includes(action))brFail(409,'Этот фронт сохранён в архиве. Доступны бои на девять районов');
    if((config.startingReserve||config.startingSectorTroops)&&request.headers.get('x-combat-brigade-forces')!=='1')brFail(409,'Обновите игру для боя с выбранными начальными силами');
    if((config.speedRules===2?request.headers.get('x-combat-brigade-speed')!=='2':config.gameSpeed!==undefined&&config.gameSpeed!==1&&!['1','2'].includes(request.headers.get('x-combat-brigade-speed'))))brFail(409,'Обновите игру для выбора скорости боя');
    if(config.tacticalRules===1&&request.headers.get('x-combat-tactical-rules')!=='1'||config.defenseRules&&(!['1','2'].includes(request.headers.get('x-combat-defense-rules'))||Number(request.headers.get('x-combat-defense-rules'))<config.defenseRules))brFail(409,'Обновите игру для новых правил тактического поведения');
    if(config.artilleryMobility===1&&request.headers.get('x-combat-artillery-mobility')!=='1')brFail(409,'Обновите игру для свободного перемещения артиллерии');
    if(config.reserveIntakeRules===1&&request.headers.get('x-combat-reserve-intake')!=='1')brFail(409,'Обновите игру для новых правил ввода резерва');
    if(config.terrainRules&&!(config.terrainRules===1?['1','2']:['2']).includes(request.headers.get('x-combat-terrain-rules')))brFail(409,'Обновите игру для участия в этом бою');
    const members=room.members_json?brParse(room.members_json):[];
    let me=room.member_uid==null?undefined:{uid:room.member_uid,side:room.member_side,sector:room.member_sector,nickname:room.member_nickname,seen:room.member_seen};
    // Lazily retain a pre-migration member's side before any leave or role change.
    let team=room.own_side;
    if(me&&!team){await db.prepare('INSERT OR IGNORE INTO brigade_sides (room,uid,side) VALUES (?,?,?)').bind(code,uid,me.side).run();team=me.side;}
    if(['select-side','join'].includes(action)&&request.method==='POST'){
      if(room.status!=='waiting')brFail(409,'Бой уже начался');
      if(config.count!==9)brFail(409,'Этот фронт сохранён в архиве. Создайте бой на девять районов');
      const side=body.side,sector=body.sector;
      if(!brSides.includes(side))brFail(400,'Выберите сторону');
      if(action==='join'&&(!Number.isInteger(sector)||sector< -1||sector>=config.count))brFail(400,'Выберите доступную должность');
      if(team&&team!==side)brFail(403,'Сторона закреплена за вами на эту комнату. Можно менять должность внутри своей команды');
      if(action==='join'&&!me)await enforceAdmission(request,env,uid,now);
      // Commit the side before any occupancy lookup, including an unsuccessful join.
      await db.prepare("INSERT OR IGNORE INTO brigade_sides (room,uid,side) SELECT ?,?,? WHERE EXISTS (SELECT 1 FROM brigade_rooms WHERE code=? AND status='waiting')").bind(code,uid,side,code).run();
      team=(await db.prepare('SELECT side FROM brigade_sides WHERE room=? AND uid=?').bind(code,uid).first())?.side;
      if(team!==side)brFail(403,'Сторона закреплена за вами на эту комнату. Можно менять должность внутри своей команды');
      if(action==='select-side')return brJson({side:team});
      try{const changed=await db.prepare("INSERT INTO brigade_members (room,uid,side,sector,nickname,seen) SELECT ?,?,?,?,?,? WHERE EXISTS (SELECT 1 FROM brigade_rooms WHERE code=? AND status='waiting') ON CONFLICT(room,uid) DO UPDATE SET sector=excluded.sector,nickname=excluded.nickname,seen=excluded.seen WHERE brigade_members.side=excluded.side").bind(code,uid,side,sector,nickname,now,code).run();if(!changed.meta?.changes)brFail(409,'Бой уже начался');}
      catch{brFail(409,'Место уже занято. Выберите другое');}
      me=await db.prepare('SELECT * FROM brigade_members WHERE room=? AND uid=?').bind(code,uid).first();
      if(!me)brFail(409,'Бой уже начался');
      if(sector===-1){const saved=await db.prepare('SELECT payload FROM brigade_briefings WHERE uid=?').bind(uid).first();if(saved){config.briefings??={};config.briefings[side]=battleBriefing(brParse(saved.payload));await db.prepare("UPDATE brigade_rooms SET config=? WHERE code=? AND status='waiting'").bind(JSON.stringify(config),code).run();}}
      return brJson({joined:true});
    }
    if(!me){
      if(request.method==='GET'&&!action)return brJson({code,config:{...config,briefings:undefined,enemyProfile:undefined},status:room.status,members:members.filter(m=>m.side===team).map(({uid:_,...m})=>m),ownSide:team??null,me:null,host:false});
      if(action==='leave'&&request.method==='POST')return brJson({left:true});
      brFail(403,'Сначала займите место в комнате');
    }
    const host=room.host_uid===uid;
    if(action==='start'&&request.method==='POST'){
      if(!host)brFail(403,'Бой начинает создатель');
      if(config.count!==9)brFail(409,'Доступен только фронт из девяти районов обороны');
      if(room.status!=='waiting')brFail(409,'Бой уже начался');
      config.briefings={};for(const member of members.filter(m=>m.sector===-1)){const saved=await db.prepare('SELECT payload FROM brigade_briefings WHERE uid=?').bind(member.uid).first();
      const memory=await readCommanderMemory(db,member.uid,'brigade','friendly');
      for(const p of Object.values(memory.officers))p.recent=[];delete memory.studiedLessons;
      const operational=dependencies.academyOperational?await dependencies.academyOperational(db,member.uid):undefined;
      const academy=operational?.tacticalPlans?{...operational,tacticalPlans:operational.tacticalPlans.filter(plan=>plan.mode==='brigade')}:operational;
      config.briefings[member.side]={...(saved?battleBriefing(brParse(saved.payload)):{revision:1,group:{reservePercent:25,attackPercent:50},personal:{},plans:{},chats:{}}),memory,academy};}
      if(dependencies.academyEnemyProfile)config.enemyProfile=await dependencies.academyEnemyProfile(db,uid);
      await db.prepare("UPDATE brigade_rooms SET status='playing',config=?,updated_at=? WHERE code=? AND status='waiting'").bind(JSON.stringify(config),now,code).run();return brJson({started:true});
    }
    if(action==='command'&&request.method==='POST'){
      if(room.status!=='playing')brFail(409,'Бой ещё не идёт');
      if(!validBrigadeCommand(body.command,me,config.count)||!/^[a-zA-Z0-9-]{8,80}$/.test(body.requestId||''))brFail(400,'Недопустимая команда для вашей должности');
      const payload=JSON.stringify(body.command);
      // Return the committed id directly. Only a retry (or concurrent finish)
      // needs the scoped lookup and original payload comparison below.
      const inserted=await db.prepare("INSERT OR IGNORE INTO brigade_commands (room,uid,side,sector,payload,request_id) SELECT ?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM brigade_rooms WHERE code=? AND status='playing') RETURNING id").bind(code,uid,me.side,me.sector,payload,body.requestId,code).first();
      if(inserted)return brJson({accepted:true,id:inserted.id,requestId:body.requestId});
      const existing=await db.prepare('SELECT id,payload,side,sector FROM brigade_commands WHERE room=? AND uid=? AND request_id=?').bind(code,uid,body.requestId).first();
      if(!existing)brFail(409,'Бой уже завершён. Приказ не записан');
      if(existing.payload!==payload||existing.side!==me.side||existing.sector!==me.sector)brFail(409,'Номер приказа уже использован для другой команды');
      return brJson({accepted:true,id:existing.id,requestId:body.requestId});
    }
    if(action==='replay'){
      if(!env.REPLAYS)brFail(503,'Архив повторов временно недоступен');
      const prefix=`brigade/${code}/`;
      if(request.method==='POST'){
        if(!host)brFail(403,'Запись публикует ведущий боя');
        if(!/^[a-zA-Z0-9-]{8,80}$/.test(body.key||'')||!Number.isInteger(body.start)||body.start<0||!Array.isArray(body.frames)||body.frames.length<1||body.frames.length>100||!Array.isArray(body.events)||body.events.length>5000)brFail(400,'Неверный блок повтора');
        await env.REPLAYS.put(prefix+body.key,JSON.stringify(body),{httpMetadata:{contentType:'application/json'}});
        return brJson({saved:true});
      }
      // During play only the host can restore the full authoritative tape.
      if(!host&&room.status!=='finished')brFail(403,'Полный повтор доступен после боя');
      const manifest=room.replay_blocks?brParse(room.replay_blocks):[];
      const offset=Math.max(0,Number(url.searchParams.get('cursor'))||0),keys=manifest.slice(offset,offset+10);
      if(!keys.every(key=>/^[a-zA-Z0-9-]{8,80}$/.test(key)))brFail(400,'Неверный архив');
      const blocks=await Promise.all(keys.map(async key=>{const object=await env.REPLAYS.get(prefix+key);if(!object)brFail(503,'Блок повтора временно недоступен');return await object.json()}));
      return brJson({blocks,cursor:offset+10<manifest.length?String(offset+10):null});
    }
    if(action==='sync'&&request.method==='POST'){
      if(!host)brFail(403,'Состояние публикует ведущий боя');
      const s=restoreBrigadeSnapshot(body.snapshot,config);
      if(room.status!=='playing'||!validBrigadeSnapshot(s,config)||!Number.isInteger(body.ack)||body.ack<room.ack||!Number.isInteger(body.version))brFail(400,'Неверное состояние боя');
      if(![null,'blue','red','draw'].includes(s.winner))brFail(400,'Неверный результат');
      const checkpointState=compactBrigadeSnapshot(s,config),incomingFrames=body.snapshot?.recording?.frames;
      // restoreBrigadeSnapshot has already decoded and bounded this envelope.
      // Retain its validated rows instead of spending Worker CPU encoding the
      // same frames again; all other state/config fields remain canonical.
      if(incomingFrames?.format==='brigade-frames-v1')checkpointState.recording.frames={format:'brigade-frames-v1',rows:incomingFrames.rows};
      const checkpoint=JSON.stringify(checkpointState);
      if(reportByteLength(checkpoint)+reportByteLength(room.config)>1800000)brFail(413,'Состояние боя превышает размер сохранения');
      const changed=await db.prepare("UPDATE brigade_rooms SET snapshot=?,version=version+1,ack=?,updated_at=?,status=? WHERE code=? AND host_uid=? AND version=? AND status='playing'").bind(checkpoint,body.ack,now,s.winner?'finished':'playing',code,uid,body.version).run();
      if(!changed.meta?.changes)brFail(409,'Состояние обновлено в другой вкладке. Переподключитесь');
      return brJson({version:body.version+1});
    }
    if(action==='leave'&&request.method==='POST'){
      if(host)await db.prepare("UPDATE brigade_rooms SET status='finished',updated_at=? WHERE code=?").bind(now,code).run();
      else if(room.status==='waiting')await db.prepare('DELETE FROM brigade_members WHERE room=? AND uid=?').bind(code,uid).run();
      else await db.prepare('UPDATE brigade_members SET seen=0 WHERE room=? AND uid=?').bind(code,uid).run();
      return brJson({left:true});
    }
    if(request.method!=='GET'||action)brFail(404,'Не найдено');
    if(now-me.seen>=5000)await db.prepare('UPDATE brigade_members SET seen=? WHERE room=? AND uid=?').bind(now,code,uid).run();
    // On host recovery, do not aggregate a 100-command backlog into the same
    // D1 result row as a checkpoint approaching the 1.8MB state budget.
    const commandRows=host?(room.commands_json==null
      ?(await db.prepare('SELECT id,side,sector,payload,request_id AS requestId FROM brigade_commands WHERE room=? AND id>? ORDER BY id LIMIT 100').bind(code,Math.max(room.ack,Number(url.searchParams.get('after'))||0)).all()).results
      :brParse(room.commands_json)):[];
    const commands=commandRows.map(c=>({...c,command:brParse(c.payload),payload:undefined}));
    const configKey=room.status==='waiting'?null:Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(room.config))),n=>n.toString(16).padStart(2,'0')).join('');
    const storedSnapshot=room.snapshot&&room.version>since?brParse(room.snapshot):null,format=url.searchParams.get('snapshot');
    // Packed frames are opt-in. Cached older clients still receive their
    // original compact/expanded wire shapes and can resume the same battle.
    const snapshot=storedSnapshot?(format==='packed'?storedSnapshot:format==='compact'?compactBrigadeSnapshot(restoreBrigadeSnapshot(storedSnapshot,config),config):restoreBrigadeSnapshot(storedSnapshot,config)):null;
    return brJson({code,configKey,config:room.status==='waiting'?{...config,briefings:undefined,enemyProfile:undefined}:configKey===url.searchParams.get('configKey')?null:config,status:room.status,host,me:{side:me.side,sector:me.sector},ownSide:team,members:members.filter(m=>m.side===team).map(({uid:_,...m})=>m),
      controlledSeats:host&&room.status==='playing'?members.map(({side,sector,seen})=>({side,sector,seen})):undefined,version:room.version,ack:room.ack,updatedAt:room.updated_at,now,
      snapshot,commands});
  }catch(error){
    const status=error.status||503;
    const capacity=isAcademyStorageCapacityError(error);
    if(!error.status)console.error(JSON.stringify({event:'brigade_request_failed',requestId,route:url.pathname,errorType:error.name??'Error',failureCode:capacity?'STORAGE_CAPACITY':'UNCLASSIFIED'}));
    const reportRoute=/^\/api\/brigade\/(?:reports|enemy-reports)$/.test(url.pathname);
    const fallback=reportRoute?(request.method==='GET'?'Не удалось загрузить отчёт. Повторите попытку.':'Не удалось сохранить отчёт. Повторите попытку.'):'Не удалось связаться с комнатой. Повторите попытку';
    return brJson({error:error.status?error.message:fallback,
      ...(typeof error.accepted==='boolean'?{accepted:error.accepted}:{}),
      requestId,code:error.code??(capacity?'STORAGE_CAPACITY':status>=500?'SERVICE_UNAVAILABLE':'REQUEST_REJECTED'),
      ...(typeof error.field==='string'?{field:error.field}:{}),
      retryable:typeof error.retryable==='boolean'?error.retryable:status===408||status===409||status===429||status>=500},status);
  }
}

// One-time account-owned recovery of exact numerical commands that old chat saved only as words.
// Replay recent user instructions chronologically, including cancellations; never parse assistant claims.
export async function restoreExecutableBriefing(db,uid,now){
 let item=await db.prepare('SELECT payload,version FROM brigade_briefings WHERE uid=?').bind(uid).first();if(!item)return item;
 const profile=JSON.parse(item.payload);if(profile.executionRevision===2)return item;
 const rows=(await db.prepare("SELECT s.thread,json_extract(m.payload,'$.text') AS text,json_extract(m.payload,'$.at') AS at,json_extract(m.payload,'$.reportId') AS reportId FROM messenger_messages m JOIN messenger_sessions s ON s.uid=m.uid AND s.id=m.session WHERE m.uid=? AND s.thread LIKE 'brigade:%' AND json_extract(m.payload,'$.role')='user' ORDER BY m.seq DESC LIMIT 120").bind(uid).all()).results??[];
 profile.operations??={};
 for(const row of rows.reverse()){
  const thread=row.thread?.slice(8);if(!['group','0','1','2','3','4','5','6','7','8'].includes(thread))continue;
  for(const order of directOperationOrders(String(row.text??''),thread,profile)){
   const districts=order.district<0?Array.from({length:9},(_,i)=>i):[order.district];
   if(order.kind==='operation')for(const d of districts)profile.operations[d]={...order.operation,id:crypto.randomUUID(),issuedAt:row.at??now,intent:operationSummary(order.operation),sourceReportId:row.reportId??null};
   if(order.kind==='clear')for(const d of districts)delete profile.operations[d];
   if(order.decisionMs){const target=thread==='group'?profile.group:(profile.personal[thread]??={});target.decisionMs=order.decisionMs}
  }
 }
 profile.executionRevision=2;
 const changed=await db.prepare('UPDATE brigade_briefings SET payload=?,version=version+1,updated_at=? WHERE uid=? AND version=?').bind(JSON.stringify(battleBriefing(profile)),now,uid,item.version).run();
 if(changed.meta?.changes)return {payload:JSON.stringify(profile),version:item.version+1};
 return await db.prepare('SELECT payload,version FROM brigade_briefings WHERE uid=?').bind(uid).first();
}
