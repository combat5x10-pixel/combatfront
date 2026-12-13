import type { Side } from '../core/types'
import { buildBrigadeDebrief, brigadeFrameAt, brigadeReplayField, brigadeReplayOrders, type BrigadeRecording } from '../game/brigade/debrief'
import { troopsToTier } from '../core/mechanics/mechanic1/unit-tier'
import { renderGameState, drawTacticalOutpostMarker, releaseBattlefieldLayers } from '../core/mechanics/mechanic1/render'
import { getWorldTexture, drawWorldTerrain } from '../game/brigade/world-texture'
import { tacticalToWorld, rearAnchor, projectWorld, unprojectWorld } from '../game/brigade/world'
import { escapeHtml as esc, formatDuration as time } from './commandUi'
import { getMapSurfaceRevision } from '../core/maps/render'
import { buildBrigadeStrengthTimeline } from '../game/strengthTimeline'
import { mountStrengthChart } from './strengthChart'
import { createBrigadeReplayPresentation } from '../game/brigade/replay-presentation'
import { drawBrigadeImpacts } from '../game/brigade/artillery-effects'
import './brigadeDebrief.css'

import type {PreparedReview} from '../game/brigade/finish-review'
import { brigadeGameSpeed } from '../game/brigade/speed'
import { requireLocalePack } from '../i18n'
// Report sentences are a separate translation pack, loaded with any screen that renders a report.
void requireLocalePack('reports')

interface Options {prepared?:PreparedReview;onClose:()=>void;exitLabel?:string;archiveStatus?:string;archiveReady?:Promise<unknown>;startSeconds?:number;startSector?:number;recordingNotice?:string}
const num=(n:number)=>Math.max(0,Math.round(n))
/** Download coverage takes precedence over historic recorder capabilities. A
 * partial retrieved tape must not inherit an old claim of completeness. */
export function brigadeRecordingNoteMarkup(recordedNote:string,downloadNotice?:string):string {
 const notice=downloadNotice?.trim()
 return `<p class="${notice?'br-recording-notice':'br-replay-note'}"${notice?' role="status"':''}>${esc(notice||recordedNote)}</p>`
}

/** Post-battle review only: playback never mutates or resumes the live match. */
export function openBrigadeDebrief(recording:BrigadeRecording,side:Side,options:Options):()=>void {
 const projectionCount=!recording.config.worldLayout&&recording.config.count<7?7:recording.config.count
 const ro=(n:number)=>String(n+1+(9-recording.config.count)/2).padStart(2,'0')
 let archiveStatus=options.archiveStatus??(options.archiveReady?'Запись сохраняется на этом устройстве…':'Запись доступна в разделе «Бои → Фронты» на этом устройстве.')
 const report=options.prepared?.report??buildBrigadeDebrief(recording,side),root=document.createElement('section')
 const recordingNotice=options.recordingNotice?.trim(),recordingNote=brigadeRecordingNoteMarkup(report.recordingNote,recordingNotice)
 const strengthTimeline=options.prepared?.timeline??buildBrigadeStrengthTimeline(recording)
 let strengthChart:ReturnType<typeof mountStrengthChart>|null=null
 let reportSeconds=recording.startSeconds
 root.className='br-review';root.setAttribute('data-i18n-system','');root.setAttribute('data-i18n-report','');root.setAttribute('role','dialog');root.setAttribute('aria-modal','true');root.setAttribute('aria-label','Разбор боя бригады');document.body.append(root)
 let mode:'report'|'replay'='report',sector=recording.lostSectors[0]??0,seconds=recording.startSeconds,playing=false,speed=1,last=0,raf=0,destroyed=false
 const presentation=createBrigadeReplayPresentation(recording,side)
 let terrain:HTMLCanvasElement|null=null,terrainKey='',paintKey='',controlTime=-1
 let layoutKey='',viewport:{w:number;h:number;dpr:number}|null=null
 let immersive=false,pointerStart:{id:number;x:number;y:number;scroll:number;mouse:boolean;swipe:boolean}|null=null,dragged=false
 let field:ReturnType<typeof brigadeReplayField>=null,fieldKey='',lastFrame=-1
 const stop=()=>{playing=false;pointerStart=null;if(raf)cancelAnimationFrame(raf);raf=0}
 const clearStrengthChart=()=>{strengthChart?.destroy();strengthChart=null}
 const close=()=>{stop();clearStrengthChart();destroyed=true;terrain=null;releaseBattlefieldLayers();resize.disconnect();root.remove()}
 const resize=new ResizeObserver(()=>{paintKey='';viewport=null;if(mode==='replay')draw()});resize.observe(root)
 const exit=()=>{close();options.onClose()}
 function showReport():void{
  stop();clearStrengthChart();mode='report'
  const brigadeActions=report.brigadeRecommendations??[],battalionActions=report.battalionRecommendations??[]
  const nextActions=[{role:'Комбригу',text:brigadeActions[0]},{role:'Комбатам',text:battalionActions[0]},...brigadeActions.slice(1).map(text=>({role:'Комбригу',text})),...battalionActions.slice(1).map(text=>({role:'Комбатам',text}))].filter((item,index,all)=>!!item.text&&all.findIndex(other=>other.text===item.text)===index).slice(0,3)
  root.innerHTML=`<div class="br-review-sheet">
   <header class="br-review-head"><span>РАЗБОР ФРОНТА · ${recording.config.count} РО</span><b>${time(report.durationSeconds)}</b></header>
   <main class="br-review-scroll">
    <h1 class="${recording.winner===side?'won':'lost'}">${esc(report.title)}</h1>${recordingNotice?recordingNote:''}<p class="br-review-lead">${esc(report.conclusion)}</p>
    ${presentation.ending?`<p class="br-review-ending">${esc(presentation.ending)} <button class="br-review-textbutton" data-ending>Решающий момент ↗</button></p>`:''}
    <div class="br-review-stats"><div><b>${num(report.live+report.reserve+report.inTransit)}</b><span>Осталось своих</span></div><div><b>${num(report.casualties)}</b><span>Наши потери</span></div><div><b>${num(report.reserve)}</b><span>Резерв в тылу</span></div><div><b>${num(report.inTransit)}</b><span>В пути</span></div></div>
    <button class="br-review-textbutton" data-discuss="-1">Обсудить бой со штабом</button>
    ${(report.turningPoints??[]).length?`<h2>Что изменило ход боя</h2>${report.turningPoints!.slice(0,4).map((p,i)=>`<article class="br-review-insight ${recording.lostSectors.includes(p.sector)?'critical':''}">
      <div class="br-review-eyebrow">${time(p.seconds)} · РО ${ro(p.sector)}</div><h3>${esc(p.significance)}</h3>
      <p>${esc(p.consequence)}</p><button data-turn="${i}" class="br-review-textbutton">Смотреть этот момент ↗</button>
      <details><summary>Подробности эпизода</summary><p><b>Обстановка.</b> ${esc(p.situation)}</p><p><b>Действия.</b> ${esc(p.decision)}</p><ul>${p.evidence.map(e=>`<li>${esc(e)}</li>`).join('')}</ul></details>
    </article>`).join('')}`:''}
    ${nextActions.length?`<section class="br-review-next"><h2>В следующем бою</h2><ol>${nextActions.map(item=>`<li><b>${item.role}.</b> ${esc(item.text)}</li>`).join('')}</ol></section>`:''}
    ${report.strategicArtillery&&report.strategicArtillery.shots>0?`<details class="br-review-districts"><summary>Бригадная огневая поддержка</summary><p>Поражено бойцов противника: ${num(report.strategicArtillery.troopCasualties)}. Выстрелов: ${report.strategicArtillery.shots}, с попаданием: ${report.strategicArtillery.effectiveShots}.</p></details>`:''}
    <details class="br-review-districts"><summary>Итоги по районам</summary><table><thead><tr><th>РО</th><th>Осталось</th><th>Потери</th><th>Прибыло</th></tr></thead><tbody>${report.sectors.map(s=>`<tr class="${s.artilleryLost?'lost':''}"><th>${ro(s.sector)}</th><td>${num(s.live)}</td><td>${num(s.casualties)}</td><td>${num(s.received)}</td></tr>`).join('')}</tbody></table></details>
    <p class="br-review-footnote">${esc(archiveStatus)}</p>
   </main><footer class="br-review-actions"><button class="primary" data-replay>Смотреть повтор</button><button data-exit>${esc(options.exitLabel??'В лобби')}</button></footer></div>`
  const graph=document.createElement('div');root.querySelector('.br-review-stats')!.after(graph)
  strengthChart=mountStrengthChart(graph,strengthTimeline,{side,seconds:reportSeconds,onSeek:at=>{reportSeconds=at},onMomentSeek:at=>showReplay(at,-1)})
  const graphHint=document.createElement('p');graphHint.className='strength-data-note';graphHint.textContent='Выберите время на графике или ползунком. «Смотреть повтор» откроет запись с выбранного момента.';graph.querySelector('.strength-range')?.after(graphHint)
  root.querySelectorAll<HTMLButtonElement>('[data-turn]').forEach(b=>b.onclick=()=>{const p=report.turningPoints![Number(b.dataset.turn)];showReplay(p.seconds,p.sector)})
  root.querySelectorAll<HTMLButtonElement>('[data-discuss]').forEach(b=>b.onclick=()=>{const local=Number(b.dataset.discuss);void import('./brigadeMessenger').then(({openBrigadeMessenger})=>openBrigadeMessenger({recording,side,thread:local<0?'group':String(local+(9-recording.config.count)/2)}))})
  root.querySelector('[data-replay]')!.addEventListener('click',()=>showReplay(reportSeconds,-1))
  root.querySelector('[data-exit]')!.addEventListener('click',exit)
  root.querySelector('[data-ending]')?.addEventListener('click',()=>showReplay(Math.max(recording.startSeconds,recording.durationSeconds-3),recording.lostSectors[0]??-1))
 }
 function showReplay(at:number,index:number):void{
  stop();clearStrengthChart();mode='replay';seconds=Math.max(recording.startSeconds,Math.min(recording.durationSeconds,at));sector=index;field=null;fieldKey='';lastFrame=-1;paintKey='';controlTime=-1;viewport=null;layoutKey=''
  root.innerHTML=`<div class="br-review-playback"><header class="br-play-head"><button data-report>‹ Разбор</button><select data-replay-area aria-label="Район повтора"><option value="-1">Весь фронт</option>${Array.from({length:recording.config.count},(_,i)=>`<option value="${i}">РО ${ro(i)}</option>`).join('')}</select><span class="br-replay-time"></span></header>${recordingNotice?recordingNote:''}<div class="br-play-canvas-wrap"><canvas aria-label="Записанный ход боя"></canvas><button type="button" class="br-sector-nav previous" data-sector-prev hidden><span aria-hidden="true">‹</span><small></small></button><button type="button" class="br-sector-nav next" data-sector-next hidden><span aria-hidden="true">›</span><small></small></button><span class="br-replay-perspective">Обе стороны</span><button class="br-map-expand" data-expand aria-label="Развернуть карту">⛶</button></div><div class="br-play-controls"><div class="br-play-transport"><button data-step="-1" aria-label="Предыдущий записанный кадр">‹</button><button data-play aria-label="Воспроизвести">▶</button><button data-step="1" aria-label="Следующий записанный кадр">›</button><select data-replay-speed aria-label="Скорость повтора" title="1× повторяет исходный темп боя"><option value="1">1×</option><option value="2">2×</option><option value="4">4×</option></select><span data-frame-time></span></div><input data-replay-range aria-label="Время повтора" type="range" min="${recording.startSeconds}" max="${Math.max(recording.startSeconds+1,recording.durationSeconds)}" step="0.1" value="${seconds}"><select data-replay-moment aria-label="Ключевой момент"><option value="">Ключевые моменты</option>${report.keyEvents.map((event,i)=>`<option value="${i}">${time(event.seconds)} · ${event.sector>=0?'РО '+ro(event.sector)+' · ':''}${esc(event.label)}</option>`).join('')}</select><p class="br-replay-command" role="status"></p>${recordingNotice?'':recordingNote}</div></div>`
  const graph=document.createElement('div');root.querySelector('.br-play-controls')!.prepend(graph)
  strengthChart=mountStrengthChart(graph,strengthTimeline,{side,seconds,compact:true,onSeek:at=>{seconds=Math.max(recording.startSeconds,Math.min(recording.durationSeconds,at));playing=false;draw()}})
  graph.addEventListener('toggle',()=>{paintKey='';draw()},true)
  const area=root.querySelector<HTMLSelectElement>('[data-replay-area]')!
  const previousSector=root.querySelector<HTMLButtonElement>('[data-sector-prev]')!,nextSector=root.querySelector<HTMLButtonElement>('[data-sector-next]')!
  function updateSectorButtons():void{
   for(const [button,direction] of [[previousSector,-1],[nextSector,1]] as const){
    const target=sector+direction,available=sector>=0&&target>=0&&target<recording.config.count
    button.hidden=sector<0||recording.config.count<2;button.disabled=!available
    button.querySelector('small')!.textContent=available?`РО ${ro(target)}`:''
    button.setAttribute('aria-label',available?`${direction<0?'Предыдущий':'Следующий'} район: РО ${ro(target)}`:direction<0?'Первый район':'Последний район')
   }
  }
  function selectSector(selected:number):void{
   if(!Number.isInteger(selected)||selected< -1||selected>=recording.config.count)return
   pointerStart=null;sector=selected;area.value=String(sector);fieldKey='';paintKey='';updateSectorButtons();draw()
  }
  function stepSector(direction:number):void{
   const target=sector+direction
   if(sector>=0&&target>=0&&target<recording.config.count)selectSector(target)
  }
  area.value=String(sector);area.onchange=()=>selectSector(Number(area.value));updateSectorButtons()
  previousSector.addEventListener('click',()=>stepSector(-1));nextSector.addEventListener('click',()=>stepSector(1))
  root.querySelector('[data-report]')!.addEventListener('click',showReport)
  root.querySelector('[data-play]')!.addEventListener('click',()=>{if(seconds>=recording.durationSeconds)seconds=recording.startSeconds;playing=!playing;last=performance.now();updateControls()})
  root.querySelector<HTMLInputElement>('[data-replay-range]')!.oninput=e=>{seconds=Number((e.target as HTMLInputElement).value);playing=false;draw()}
  root.querySelector<HTMLSelectElement>('[data-replay-speed]')!.onchange=e=>speed=Number((e.target as HTMLSelectElement).value)
  root.querySelector<HTMLSelectElement>('[data-replay-moment]')!.onchange=e=>{const value=(e.target as HTMLSelectElement).value;if(value==='')return;const event=report.keyEvents[Number(value)];seconds=event.seconds;playing=false;selectSector(event.sector)}
  root.querySelectorAll<HTMLButtonElement>('[data-step]').forEach(b=>b.onclick=()=>{const times=recording.frames.map(f=>f.seconds),direction=Number(b.dataset.step);seconds=direction<0?[...times].reverse().find(t=>t<seconds-.01)??times[0]:times.find(t=>t>seconds+.01)??times.at(-1)!;playing=false;draw()})
  root.querySelector('canvas')!.addEventListener('click',e=>{if(sector!==-1||dragged)return;const rect=(e.target as HTMLCanvasElement).getBoundingClientRect();const x=unprojectWorld({x:e.clientX-rect.left,y:e.clientY-rect.top},projectionCount,rect.width,rect.height).x;if(x<.54||x>1)return;const wp=unprojectWorld({x:e.clientX-rect.left,y:e.clientY-rect.top},projectionCount,rect.width,rect.height),selected=Math.floor(wp.y*9-(9-recording.config.count)/2);if(selected<0||selected>=recording.config.count)return;selectSector(selected)})
  const canvas=root.querySelector('canvas')!,wrap=root.querySelector<HTMLElement>('.br-play-canvas-wrap')!
  resize.disconnect();resize.observe(root);resize.observe(wrap)
  canvas.addEventListener('pointerdown',e=>{
   if(!e.isPrimary){pointerStart=null;dragged=true;return}
   if(e.button!==0)return
   const mouse=e.pointerType==='mouse'
   pointerStart={id:e.pointerId,x:e.clientX,y:e.clientY,scroll:wrap.scrollLeft,mouse,swipe:sector>=0&&!immersive&&!mouse};dragged=false
   if(pointerStart.swipe||(immersive&&mouse)){try{canvas.setPointerCapture(e.pointerId)}catch{pointerStart=null}}
  })
  canvas.addEventListener('pointermove',e=>{
   if(!pointerStart||pointerStart.id!==e.pointerId)return
   const dx=e.clientX-pointerStart.x,dy=e.clientY-pointerStart.y
   if(Math.hypot(dx,dy)>8){dragged=true;if(immersive&&pointerStart.mouse)wrap.scrollLeft=pointerStart.scroll-dx}
   if(Math.abs(dy)>12&&Math.abs(dy)>Math.abs(dx))pointerStart.swipe=false
  })
  canvas.addEventListener('pointerup',e=>{
   const start=pointerStart;if(!start||start.id!==e.pointerId)return
   pointerStart=null
   const dx=e.clientX-start.x,dy=e.clientY-start.y
   if(Math.hypot(dx,dy)>8)dragged=true
   if(start.swipe&&sector>=0&&!immersive&&Math.abs(dx)>=48&&Math.abs(dx)>Math.abs(dy)*1.5)stepSector(dx<0?1:-1)
   if(canvas.hasPointerCapture(e.pointerId))canvas.releasePointerCapture(e.pointerId)
  })
  const cancelPointer=(e:PointerEvent)=>{if(pointerStart?.id===e.pointerId){pointerStart=null;dragged=true}}
  canvas.addEventListener('pointercancel',cancelPointer);canvas.addEventListener('lostpointercapture',cancelPointer)
  root.querySelector('[data-expand]')!.addEventListener('click',()=>{pointerStart=null;immersive=!immersive;draw();requestAnimationFrame(()=>wrap.scrollLeft=Math.max(0,(wrap.scrollWidth-wrap.clientWidth)/2))})
  const tick=(now:number)=>{if(destroyed||mode!=='replay')return;if(document.hidden||document.querySelector('.br-messenger')){last=now;raf=requestAnimationFrame(tick);return}if(playing){seconds=Math.min(recording.durationSeconds,seconds+Math.min(.1,(now-last)/1000)*speed*brigadeGameSpeed(recording.config));if(seconds>=recording.durationSeconds)playing=false}last=now;draw();raf=requestAnimationFrame(tick)}
  draw();last=performance.now();raf=requestAnimationFrame(tick)
 }
 function updateControls():void{
  const play=root.querySelector<HTMLButtonElement>('[data-play]');if(!play)return
  play.textContent=playing?'Ⅱ':'▶';play.setAttribute('aria-label',playing?'Пауза':'Воспроизвести')
  const next=Math.floor(seconds*10);if(next===controlTime)return;controlTime=next
  strengthChart?.setTime(seconds)
  root.querySelector('.br-replay-time')!.textContent=time(seconds)
  root.querySelector<HTMLInputElement>('[data-replay-range]')!.value=String(seconds)
 }
 function draw():void{
  const canvas=root.querySelector('canvas');if(!canvas||mode!=='replay')return
  const revision=sector<0?String(getWorldTexture().revision):getMapSurfaceRevision(recording.mapIds[sector])
  const painted=`${sector}:${seconds}:${immersive}:${revision}`
  if(paintKey===painted){updateControls();return}
  paintKey=painted
  const frame=brigadeFrameAt(recording,seconds);if(!frame)return
  const nextLayout=`${sector<0}:${immersive}`
  if(nextLayout!==layoutKey){
   layoutKey=nextLayout;viewport=null
   root.querySelector('.br-review-playback')?.classList.toggle('world',sector<0)
   root.querySelector('.br-review-playback')?.classList.toggle('immersive',immersive)
  }
  const dpr=Math.min(devicePixelRatio||1,3)
  if(!viewport||viewport.dpr!==dpr){
   if(sector<0&&!immersive){const playback=root.querySelector<HTMLElement>('.br-review-playback')!,head=root.querySelector<HTMLElement>('.br-play-head')!,controls=root.querySelector<HTMLElement>('.br-play-controls')!,wrap=root.querySelector<HTMLElement>('.br-play-canvas-wrap')!;wrap.style.width=`${Math.max(120,Math.min(playback.clientWidth,playback.clientHeight-head.offsetHeight-controls.offsetHeight))}px`}else{root.querySelector<HTMLElement>('.br-play-canvas-wrap')!.style.width=''}
   const rect=canvas.getBoundingClientRect();viewport={w:rect.width,h:rect.height,dpr}
  }
  const {w,h}=viewport
  if(!w||!h)return
  if(canvas.width!==Math.round(w*dpr)||canvas.height!==Math.round(h*dpr)){canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr);fieldKey=''}
  const c=canvas.getContext('2d')!;c.setTransform(dpr,0,0,dpr,0,0);c.clearRect(0,0,w,h);c.imageSmoothingQuality='high'
  if(sector>=0){
   const key=`${sector}:${frame.seconds}`
   if(key!==fieldKey){field=brigadeReplayField(recording,sector,seconds,side);fieldKey=key;if(field){field.blueArt.visible=true;field.redArt.visible=true}}
   if(field){c.save();c.scale(w/540,h/1080);renderGameState(c,field,540,1080,{revealAll:true});c.restore();drawOrders(c,w,h,frame)}
   drawBrigadeImpacts(c,presentation.strikesAt(seconds,sector),seconds,(_sector,col,row)=>({x:(col+.5)*w/10,y:((side==='red'?19-row:row)+.5)*h/20}),w/10,h/20)
  }else{
   const n=recording.config.count
   const backgroundKey=`${w}:${h}:${dpr}:${projectionCount}:${revision}`
   if(!terrain||terrainKey!==backgroundKey){terrain??=document.createElement('canvas');terrain.width=canvas.width;terrain.height=canvas.height;const tc=terrain.getContext('2d')!;tc.scale(dpr,dpr);drawWorldTerrain(tc,w,h,projectionCount,'full');terrainKey=backgroundKey}
   c.drawImage(terrain,0,0,w,h)
   const point=(x:number,y:number)=>projectWorld({x,y},projectionCount,w,h),right=point(1,(9-n)/18).x
   c.strokeStyle='#dae8e1a0';c.lineWidth=1;c.setLineDash([5,3,1,3]);for(let i=0;i<n;i++){const a=point(.54,((9-n)/2+i)/9),b=point(1,((9-n)/2+i+1)/9);c.strokeRect(a.x,a.y,b.x-a.x,b.y-a.y)}c.setLineDash([])
   frame.forces.forEach((units,index)=>{for(const unit of units){if(unit[4]<=0)continue;const wp=tacticalToWorld(index,unit[2]/100,unit[3]/100,n),p=point(wp.x,wp.y);c.beginPath();c.arc(p.x,p.y,2.2,0,Math.PI*2);c.fillStyle=unit[0]===0?'#76cdff':'#ff7b70';c.fill();c.strokeStyle='#061418';c.lineWidth=.7;c.stroke()}
    c.font='600 15px Oswald,sans-serif';c.textAlign='right';c.fillStyle='#e2f0ed';c.fillText(ro(index),right-6,point(1,((9-n)/2+index+1)/9).y-8)
   })
   for(const own of [0,1])for(let i=0;i<n;i++){const amount=frame.reserve[own]?.[i]??0;if(amount){const p=rearAnchor(i,n,own===0?'blue':'red',recording.config.worldLayout??1),q=point(p.x,p.y);drawReserve(c,q.x,q.y,amount/100,own)}}
   for(const convoy of frame.convoys){const route=frame.convoyRoutes?.[String(convoy[5])];if(!route?.length)continue;c.strokeStyle=convoy[0]===0?'#7cccff99':'#ff887799';c.lineWidth=1.5;c.setLineDash([4,3]);c.beginPath();route.forEach((p,i)=>{const q=point(p.x,p.y);if(i)c.lineTo(q.x,q.y);else c.moveTo(q.x,q.y)});c.stroke();c.setLineDash([])}
   for(const convoy of frame.convoys){const p=point(convoy[1]/10000,convoy[2]/10000);drawReserve(c,p.x,p.y,convoy[3]/100,convoy[0])}
   const origin=tacticalToWorld(0,0,0,n),diagonal=tacticalToWorld(0,1,1,n),a=point(origin.x,origin.y),b=point(diagonal.x,diagonal.y)
   drawBrigadeImpacts(c,presentation.strikesAt(seconds,-1),seconds,(index,col,row)=>{const p=tacticalToWorld(index,col,row,n);return point(p.x,p.y)},Math.abs(b.x-a.x),Math.abs(b.y-a.y))
  }
  if(lastFrame!==frame.seconds){root.querySelector('[data-frame-time]')!.textContent=`Запись ${time(frame.seconds)}`;lastFrame=frame.seconds}
  const caption=root.querySelector('.br-replay-command');if(caption){const text=presentation.captionAt(seconds,sector);if(caption.textContent!==text){caption.textContent=text;caption.scrollTop=0}}
  updateControls()
 }
 function drawOrders(c:CanvasRenderingContext2D,w:number,h:number,frame:ReturnType<typeof brigadeFrameAt>):void{
  if(!frame)return
  const orders=brigadeReplayOrders(recording,sector,seconds,side)
  const point=(p:{col:number;row:number})=>({x:(p.col+.5)*w/10,y:((side==='red'?19-p.row:p.row)+.5)*h/20})
  for(const order of Object.values(orders)){
   if(!order)continue;const a=point(order.from),b=point(order.to);c.strokeStyle=order.kind==='defend'?'#ff8178':order.kind==='reserve'?'#9bdfa3':'#f4d475';c.lineWidth=2;c.setLineDash(order.kind==='defend'?[9,4]:order.kind==='reserve'?[6,3]:[]);c.beginPath()
   if(order.kind==='reserve'||order.shape==='area')c.ellipse(b.x,b.y,(order.radius??1.4)*w/10,(order.radius??1.4)*h/20,0,0,Math.PI*2)
   else{c.moveTo(a.x,a.y);for(const p of order.path??[order.to]){const q=point(p);c.lineTo(q.x,q.y)}}c.stroke();c.setLineDash([])
  }
 }
 function drawReserve(c:CanvasRenderingContext2D,x:number,y:number,amount:number,color:number):void{
  c.save();c.translate(x,y);c.scale(.55,.55);drawTacticalOutpostMarker(c,0,0,troopsToTier(amount),amount,color===0?'#61b7ff':'#ff6b67',color===0?'rgba(18,79,128,.72)':'rgba(137,38,37,.72)',true,.6);c.restore()
 }
 if(typeof options.startSeconds==='number'&&Number.isFinite(options.startSeconds)&&options.startSeconds>=0)showReplay(options.startSeconds,Number.isInteger(options.startSector)&&options.startSector!>=0&&options.startSector!<recording.config.count?options.startSector!:-1)
 else showReport()
 if(options.archiveReady)void options.archiveReady.then(()=>{archiveStatus='Запись сохранена. Раздел «Бои → Фронты» на этом устройстве.'},()=>{archiveStatus='Не удалось сохранить запись на устройстве. Разбор и повтор доступны, пока этот экран открыт.'}).then(()=>{const foot=root.querySelector('.br-review-footnote');if(foot)foot.textContent=archiveStatus})
 return close
}
