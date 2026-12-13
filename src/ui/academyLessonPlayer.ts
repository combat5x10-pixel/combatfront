import {lessonContract,type LessonEdition} from '../game/academy/lesson-contract'
import {mountStrengthChart,type StrengthChartHandle} from './strengthChart'
import {buildAcademyStrengthTimeline} from '../game/strengthTimeline'
import {escapeHtml as esc} from './commandUi'
import {VISUAL_LESSONS,lessonUnitsAt,type VisualLesson} from '../game/academy/visual-lessons'
import type {AcademyLesson,AcademyState} from '../game/academy/domain'
import type {AcademyVisualTrace,VisualFrame,VisualOrder,VisualUnit} from '../game/academy/visual-trace'
import {academyVisualChoices,type VisualFilter,type VisualChoice} from '../game/academy/visual-evidence'
import {loadAcademyVisual,loadAcademyHistory} from '../game/academy/store'
import {getMapDefinition} from '../core/maps/catalog'
import {sampleVisualFrames,visualOutcomeText} from '../game/academy/visual-playback'
import {CONDITIONS,type TacticalEvent} from '../game/tactics/domain'
import './academyLessonPlayer.css'

const seconds=(n:number)=>`${Math.floor(n/60)}:${String(Math.floor(n)%60).padStart(2,'0')}`
const point=(p:[number,number])=>`${p[0]*20+10},${p[1]*20+10}`
const colors={blue:'#74c7ff',red:'#ff8d7f'}
export function visualMap(units:VisualUnit[],orders:VisualOrder[]=[],intent:Array<[number,number]>=[],mapId?:AcademyVisualTrace['mapId'],savedTerrain?:string,frame?:VisualFrame,mapRevision?:number):string{
 const map=mapId?getMapDefinition(mapId):undefined
 const authentic=map&&(!mapRevision||map.revision===mapRevision)
 const terrain=(authentic?`<image href="${esc(map.backgroundUrl)}" width="200" height="400" preserveAspectRatio="none"/><rect width="200" height="400" fill="#102018" opacity=".15"/>`:'')+Array.from({length:200},(_,i)=>{const cell=map?.cells[i],l=cell?.layers;const color=savedTerrain?.length===200?(['#243e49','#2c4643','#55544a','#24432d','#645f43','#34432e'][Number(savedTerrain[i])]??'#34432e'):l?!l.passable?'#243e49':l.water!=='none'?'#2c4643':l.structures!=='none'?'#55544a':l.vegetation==='forest'?'#24432d':l.road!=='none'?'#645f43':'#34432e':(i%31<4?'#304a32':'#273a2b');return `<rect x="${i%10*20}" y="${Math.floor(i/10)*20}" width="20" height="20" fill="${authentic?'none':color}" stroke="#92a58a" stroke-opacity=".12"/>${authentic&&l&&!l.passable?`<path d="M${i%10*20+5} ${Math.floor(i/10)*20+5} l10 10 m0 -10 l-10 10" stroke="#f3b98b" stroke-width="1" opacity=".7"/>`:""}`}).join('')
 const arrow=(pts:Array<[number,number]>,color:string,dashed=false)=>{const last=pts.at(-1)!,prev=pts.at(-2)??last,angle=Math.atan2(last[1]-prev[1],last[0]-prev[0])*180/Math.PI;return `<polyline points="${pts.map(point).join(' ')}" fill="none" stroke="${color}" stroke-width="${dashed?2:4}" ${dashed?'stroke-dasharray="5 3"':''}/><path d="M-8,-5 L0,0 L-8,5" fill="none" stroke="${color}" stroke-width="3" transform="translate(${point(last).replace(',',' ')}) rotate(${angle})"/>`}
 return `<svg class="al-map" viewBox="0 0 200 400" role="img" aria-label="Миникарта: позиции подразделений и стрелки приказов">${terrain}${frame?.shells?.map(s=>`<circle cx="${s.x*20+10}" cy="${s.y*20+10}" r="2.8" fill="#fff0a8" stroke="${colors[s.side]}"/><circle cx="${s.tx*20+10}" cy="${s.ty*20+10}" r="5" fill="none" stroke="${colors[s.side]}" stroke-dasharray="2 2"/>`).join('')??''}${intent.length>1?arrow(intent,'#ead16d'):''}${orders.map(o=>arrow([o.from,o.to],colors[o.side],true)).join('')}${units.map(u=>{const [id,side,kind,x,y,value]=u,c=colors[side];return `<g transform="translate(${x*20+10} ${y*20+10})"><title>${mapId?(side==='blue'?'Синие':'Красные'):esc(id)} · ${kind==='gun'?'орудие':kind==='base'?'база':'группа'} · ${value}</title>${kind==='base'?`<rect x="-7" y="-7" width="14" height="14" fill="#142720" stroke="${c}" stroke-width="2"/>`:kind==='gun'?`<path d="M0,-8 L8,7 L-8,7 Z" fill="${value>0?c:'#66716c'}" stroke="#142720"/>`:`<circle r="7" fill="#152b24" stroke="${c}" stroke-width="2"/>`}<text x="0" y="3" text-anchor="middle" font-size="9" fill="#fff">${kind==='gun'?(value>0?'А':'×'):mapId?Math.round(value):esc(id)}</text></g>`}).join('')}</svg>`
}
function schematicOrders(lesson:VisualLesson,index:number):VisualOrder[]{const previous=lessonUnitsAt(lesson,index,0);return lesson.steps[index].orders.flatMap(o=>{const u=previous.find(u=>u[0]===o.unit);return u?[{tick:index,seconds:index,side:u[1],type:'deploy',from:[u[3],u[4]] as [number,number],to:o.to}]:[]})}
function lessonBody(lesson:VisualLesson,index:number,fraction=1):string{
 const step=lesson.steps[index]
 return `<div class="al-layout"><div><div data-lesson-map>${visualMap(lessonUnitsAt(lesson,index,fraction),schematicOrders(lesson,index),lesson.intent)}</div><p class="al-legend">Жёлтая — замысел. Пунктир — приказ. Г — главная группа, Н — наблюдатель, Р — резерв, А — орудие, П — противник.</p></div><div><span class="al-label">Шаг ${index+1} из ${lesson.steps.length}</span><h4>${esc(step.title)}</h4><p>${esc(step.why)}</p><p class="al-condition"><strong>Условие:</strong> ${esc(step.condition)}</p><details><summary>Если обстановка изменилась</summary><p class="al-alt">${esc(step.alternative)}</p></details></div></div>`
}
export function academyLessonPlayerMarkup(lesson:AcademyLesson,edition?:LessonEdition):string{
 const contract=lessonContract(lesson.kind,edition)
 const visual=VISUAL_LESSONS[lesson.kind]
 return `<section class="al-player" data-lesson-player="${esc(lesson.kind)}"><h3>${esc(contract.title)}</h3><p><strong>Зачем:</strong> ${esc(contract.purpose)}</p><p><strong>Как выполнить:</strong> ${esc(contract.instructions)}</p><p><strong>Зачёт:</strong> ${esc(contract.criterion)}</p><details><summary>Точные определения и общие условия</summary><p>${esc(contract.definitions)}</p><p>${esc(contract.common)}</p></details><p class="al-label">Общая схема семейства · условия вашего урока указаны выше</p><h4>${esc(visual.title)}</h4><p>${esc(lesson.assignment?.objective??visual.objective)}</p><div data-lesson-body>${lessonBody(visual,0)}</div><div class="al-controls"><button type="button" data-lesson-prev aria-label="Предыдущий шаг">←</button><button type="button" data-lesson-play>▶ Показать</button><button type="button" data-lesson-next aria-label="Следующий шаг">→</button><button type="button" data-lesson-expand>Увеличить</button></div><label class="al-label">Шаг урока<input type="range" data-lesson-range min="0" max="${visual.steps.length-1}" value="0" step="1"></label><p class="al-label">Базовый пример семейства уроков. Конкретный приказ комбат выбирает по обстановке. ${esc(lesson.assignment?.successCriterion??visual.criterion)}</p>${lesson.id==='curriculum-preview'?'':`<button type="button" class="al-evidence-link" data-visual-lesson="${esc(lesson.id)}">Как выполнял комбат · до / после →</button>`}</section>`
}
function modal(title:string):HTMLDialogElement{const d=document.createElement('dialog');d.className='al-dialog';d.innerHTML=`<div class="al-player"><div class="al-dialog-header"><h3>${esc(title)}</h3><button type="button" data-visual-close aria-label="Закрыть просмотр">✕</button></div><div data-visual-body></div></div>`;document.body.append(d);d.querySelector('[data-visual-close]')!.addEventListener('click',()=>d.close());d.addEventListener('close',()=>d.remove());d.showModal();return d}
export function attachLessonPlayers(root:HTMLElement,signal:AbortSignal):()=>void{
 const disposers:Array<()=>void>=[]
 root.querySelectorAll<HTMLElement>('[data-lesson-player]').forEach(el=>{
  const lesson=VISUAL_LESSONS[el.dataset.lessonPlayer as keyof typeof VISUAL_LESSONS];let step=Math.min(lesson.steps.length-1,Math.max(0,Number(el.dataset.lessonStep??0))),playing=false,start=0,raf=0,lastPaint=0
  const range=el.querySelector<HTMLInputElement>('[data-lesson-range]')!,play=el.querySelector<HTMLButtonElement>('[data-lesson-play]')!
  const stop=()=>{playing=false;delete el.dataset.playing;cancelAnimationFrame(raf);play.textContent='▶ Показать'}
  const render=(fraction=1)=>{el.dataset.lessonStep=String(step);el.querySelector('[data-lesson-body]')!.innerHTML=lessonBody(lesson,step,fraction);range.value=String(step);el.querySelector<HTMLButtonElement>('[data-lesson-prev]')!.disabled=step===0;el.querySelector<HTMLButtonElement>('[data-lesson-next]')!.disabled=step===lesson.steps.length-1}
  const animate=(now:number)=>{if(!playing||signal.aborted||!el.isConnected||document.hidden){stop();return}const f=Math.min(1,(now-start)/1800);if(now-lastPaint>80){el.querySelector('[data-lesson-map]')!.innerHTML=visualMap(lessonUnitsAt(lesson,step,f),schematicOrders(lesson,step),lesson.intent);lastPaint=now}if(now-start>3000){if(step===lesson.steps.length-1){stop();return}step++;start=now;render(0)}raf=requestAnimationFrame(animate)}
  play.addEventListener('click',()=>{if(playing){stop();render();return}playing=true;el.dataset.playing='1';step=step===lesson.steps.length-1?0:step;start=performance.now();play.textContent='Ⅱ Пауза';render(0);raf=requestAnimationFrame(animate)},{signal})
  el.querySelector('[data-lesson-prev]')!.addEventListener('click',()=>{stop();step=Math.max(0,step-1);render()},{signal});el.querySelector('[data-lesson-next]')!.addEventListener('click',()=>{stop();step=Math.min(lesson.steps.length-1,step+1);render()},{signal})
  range.addEventListener('input',()=>{stop();step=Number(range.value);render()},{signal})
  el.querySelector('[data-lesson-expand]')?.addEventListener('click',()=>{stop();const d=modal(lesson.title),body=d.querySelector<HTMLElement>('[data-visual-body]')!;body.innerHTML=el.outerHTML;body.querySelector('[data-lesson-expand]')?.remove();body.querySelector('[data-visual-lesson]')?.remove();const control=new AbortController();const clean=attachLessonPlayers(body,control.signal);d.addEventListener('close',()=>{control.abort();clean()},{once:true});disposers.push(()=>d.close())},{signal})
  // The expanded player does not need a second expand button.
  render();disposers.push(stop)
 });const clean=()=>{signal.removeEventListener('abort',clean);disposers.splice(0).forEach(f=>f())};signal.addEventListener('abort',clean,{once:true});return clean
}

const actionName=(type:string)=>({deploy:'Перемещение группы',art_move:'Смена позиции орудия',artillery:'Огонь артиллерии',upgrade:'Укрепление позиции'} as Record<string,string>)[type]??'Приказ'
export function openAcademyVisuals(state:AcademyState,filter:VisualFilter,signal:AbortSignal,source={load:loadAcademyVisual,history:loadAcademyHistory},initialChoices?:Array<VisualChoice&{decisions?:TacticalEvent[]}>):()=>void{
 const d=modal(filter.tournamentId?'Повтор боя чемпионата':'Как комбат выполнял задачу'),host=d.querySelector<HTMLElement>('[data-visual-body]')!
 let choices:Array<VisualChoice&{decisions?:TacticalEvent[]}>=initialChoices??academyVisualChoices(state,filter),choice=0,frames:VisualFrame[]=[],orders:VisualOrder[]=[],at=0,token=0,raf=0,playing=false,lastNow=0,lastPaint=0,speed=1,historyCursor:string|undefined,historyDone=!!initialChoices
 let strengthChart:StrengthChartHandle|null=null
 const clearChart=()=>{strengthChart?.destroy();strengthChart=null}
 const stop=()=>{playing=false;cancelAnimationFrame(raf);const b=host.querySelector('[data-replay-play]');if(b)b.textContent='▶ Смотреть'}
 const close=()=>{token++;stop();clearChart();d.close()};signal.addEventListener('abort',close,{once:true});d.addEventListener('close',()=>{token++;stop();clearChart();signal.removeEventListener('abort',close)},{once:true})
 const toolbar=()=>`<label>Запись<select data-visual-choice>${choices.map((c,i)=>`<option value="${i}" ${i===choice?'selected':''}>${esc(c.label)}</option>`).join('')}</select></label>`
 const draw=()=>{
  if(!d.isConnected||!choices[choice])return
  const selected=choices[choice],f=sampleVisualFrames(frames,at),recent=orders.filter(o=>o.seconds<=at&&o.seconds>at-2)
  host.querySelector('[data-replay-map]')!.innerHTML=f?visualMap(f.units,recent,selected.trace.intent?[selected.trace.intent.from,selected.trace.intent.to]:[],selected.trace.mapId,selected.trace.terrain,f,selected.trace.mapRevision):'<p>Кадров позиции нет.</p>'
  strengthChart?.setTime(at)
  const end=selected.trace.outcome
  host.querySelector('[data-replay-time]')!.textContent=`${seconds(at)} / ${seconds(selected.trace.toSeconds)}${at>=selected.trace.toSeconds?' · конец записи':''}`
  host.querySelector('[data-replay-outcome]')!.innerHTML=end&&at>=end.seconds-.01?`<p class="al-outcome">${esc(visualOutcomeText(end))}</p>`:''
  host.querySelector<HTMLInputElement>('[data-replay-range]')!.value=String(at)
  host.querySelector('[data-order-list]')!.innerHTML=orders.filter(o=>o.seconds<=at&&o.seconds>at-5).slice(-8).map(o=>`<li>${seconds(o.seconds)} · ${o.side==='blue'?'Синие':'Красные'}: ${actionName(o.type)}${o.percent!==undefined?` · ${Math.round(o.percent)}%`:''}</li>`).join('')||'<li>За последние 5 секунд новых приказов нет.</li>'
 }
 const animate=(now:number)=>{
  if(!playing||signal.aborted||!d.isConnected||document.hidden){stop();return}
  at=Math.min(frames.at(-1)!.seconds,at+(now-lastNow)/1000*speed);lastNow=now
  if(now-lastPaint>=33){draw();lastPaint=now}
  if(at>=frames.at(-1)!.seconds){draw();stop();return}raf=requestAnimationFrame(animate)
 }
 const load=async()=>{
  stop();clearChart();const request=++token,selected=choices[choice];frames=[];orders=[]
  host.innerHTML=`${choices.length?toolbar():''}<div class="al-view-status" role="status">${selected?'Загружаем запись…':'Визуальная запись этих испытаний пока отсутствует. Прошлые движения не восстанавливаются по итоговым баллам.'}</div><button type="button" data-visual-history ${historyDone?'disabled':''}>Ранние попытки из архива</button>`
  bindChooser();bindHistory();if(!selected)return
  try{
   // Pages are transport units, never playback boundaries. Validate every chunk
   // before offering a complete timeline; cancellation cannot revive old views.
   const all:VisualFrame[]=[],allOrders:VisualOrder[]=[]
   for(let offset=0;offset<selected.trace.chunks;offset+=6){
    const page=await source.load(selected.trace.ref!,offset);if(request!==token||!d.isConnected)return
    const expected=Math.min(6,selected.trace.chunks-offset),chunks=page.chunks.slice(0,expected)
    if(chunks.length!==expected||chunks.some((c,i)=>c.index!==offset+i))throw new Error('Запись неполна: один из фрагментов отсутствует. Повторите загрузку.')
    all.push(...chunks.flatMap(c=>c.frames));allOrders.push(...chunks.flatMap(c=>c.orders))
    host.querySelector('.al-view-status')!.textContent=`Загружаем всю запись: ${Math.min(offset+6,selected.trace.chunks)} из ${selected.trace.chunks} фрагментов…`
   }
   all.push(...selected.trace.frames);allOrders.push(...selected.trace.orders)
   frames=[...new Map(all.map(f=>[f.tick,f])).values()].sort((a,b)=>a.seconds-b.seconds);orders=allOrders.sort((a,b)=>a.seconds-b.seconds);at=Math.max(frames[0]?.seconds??selected.trace.fromSeconds,Math.min(selected.startSeconds??0,frames.at(-1)?.seconds??selected.trace.toSeconds))
   if(!frames.length)throw new Error('В записи не сохранились кадры позиций.')
   const end=selected.trace.outcome
   host.innerHTML=`${toolbar()}<p>${esc(selected.summary)}</p><p class="al-label">${esc(getMapDefinition(selected.trace.mapId).name)} · запись движка, плавное воспроизведение по сохранённым позициям. Режим наблюдателя: видны обе стороны, в том числе ещё не обнаруженные комбатом.${selected.trace.fromSeconds>0?` Начало записи с ${seconds(selected.trace.fromSeconds)}; более ранний ход не сохранился.`:''}</p>${selected.decisions?.length?`<details class="al-decisions"><summary>Условия и фактическое исполнение · ${selected.decisions.length}</summary>${selected.decisions.map(e=>`<p><button data-decision-seek="${e.seconds}">${seconds(e.seconds)}</button> · ${esc(CONDITIONS[e.condition as keyof typeof CONDITIONS]??e.condition)} · ${esc(({applied:'Условие сработало',waiting:'Ожидание разведгруппы',ordered:'Приказ принят',reached:'Цель достигнута',blocked:'Действие недоступно'} as Record<string,string>)[e.status]??e.status)}. ${esc(e.reason)}</p>`).join('')}</details>`:''}<div class="al-layout"><div data-replay-map></div><div><strong data-replay-time></strong><div data-replay-strength></div><div data-replay-outcome aria-live="polite"></div><p class="al-legend">Квадрат — база, круг — группа, треугольник — орудие, × — потерянное орудие. ${selected.trace.intent?'Жёлтая — исходный приказ комбрига. ':''}Пунктир — приказ. Светлая точка — снаряд, кольцо — его цель. Старые записи могут не содержать снарядов и маршрутов.</p><ol class="al-order-list" data-order-list></ol></div></div><label>Весь сохранённый бой<input data-replay-range type="range" min="${at}" max="${frames.at(-1)!.seconds}" value="${at}" step="0.05"></label><div class="al-controls"><button type="button" data-replay-start>В начало</button><button type="button" data-replay-play>▶ Смотреть</button><button type="button" data-replay-end>${end?'К исходу боя':'К последнему кадру'}</button><select data-replay-speed aria-label="Скорость воспроизведения"><option value="0.5">½×</option><option value="1" selected>1×</option><option value="2">2×</option><option value="4">4×</option></select></div><p class="al-label">${end?esc(visualOutcomeText(end)):selected.trace.complete?'Упражнение завершено. Окончание упражнения само по себе не означает победу.':'Бой продолжается. Здесь показаны все уже сохранённые кадры.'}</p><button type="button" data-visual-history ${historyDone?'disabled':''}>Ранние попытки из архива</button>`
   strengthChart=mountStrengthChart(host.querySelector<HTMLElement>('[data-replay-strength]')!,buildAcademyStrengthTimeline(selected.trace,frames,orders),{seconds:at,onSeek:seconds=>{stop();at=seconds;draw()}})
   speed=1;bindChooser();bindHistory();draw()
   host.querySelectorAll<HTMLButtonElement>('[data-decision-seek]').forEach(button=>button.addEventListener('click',()=>{stop();at=Math.max(frames[0].seconds,Math.min(frames.at(-1)!.seconds,Number(button.dataset.decisionSeek)));draw()}))
   host.querySelector('[data-replay-play]')!.addEventListener('click',()=>{if(playing){stop();return}if(at>=frames.at(-1)!.seconds)at=frames[0].seconds;playing=true;lastNow=performance.now();host.querySelector('[data-replay-play]')!.textContent='Ⅱ Пауза';raf=requestAnimationFrame(animate)})
   host.querySelector('[data-replay-range]')!.addEventListener('input',e=>{stop();at=Number((e.target as HTMLInputElement).value);draw()})
   host.querySelector('[data-replay-speed]')!.addEventListener('change',e=>{speed=Number((e.target as HTMLSelectElement).value)})
   host.querySelector('[data-replay-start]')!.addEventListener('click',()=>{stop();at=frames[0].seconds;draw()})
   host.querySelector('[data-replay-end]')!.addEventListener('click',()=>{stop();at=frames.at(-1)!.seconds;draw()})
  }catch(error){if(request===token&&d.isConnected){host.innerHTML=`${toolbar()}<p role="status">${esc((error as Error).message)}</p>`;bindChooser();const retry=document.createElement('button');retry.textContent='Повторить загрузку';retry.onclick=()=>void load();host.append(retry)}}
 }
 const bindChooser=()=>host.querySelector('[data-visual-choice]')?.addEventListener('change',e=>{choice=Number((e.target as HTMLSelectElement).value);void load()})
 const bindHistory=()=>host.querySelector<HTMLButtonElement>('[data-visual-history]')?.addEventListener('click',async e=>{
  const button=e.currentTarget as HTMLButtonElement;button.disabled=true;button.textContent='Загружаем архив…';const request=token
  try{const page=await source.history('job',historyCursor);if(!d.isConnected||request!==token)return;historyCursor=page.next??undefined;historyDone=!page.next
   const archive={jobs:[],benchmarks:[],tournaments:[]} as Pick<AcademyState,'jobs'|'benchmarks'|'tournaments'>
   for(const entry of page.entries){const p=entry.payload as any;if(entry.id.startsWith('tournaments:'))archive.tournaments!.push(p);else if(entry.id.startsWith('benchmarks:'))archive.benchmarks!.push(p);else archive.jobs.push(p)}
   const seen=new Set(choices.map(c=>c.trace.ref));const added=academyVisualChoices(archive,filter).filter(c=>!seen.has(c.trace.ref)).map(c=>({...c,label:`Архив · ${c.label}`}));choices.push(...added);button.textContent=added.length?`Добавлено записей: ${added.length}`:historyDone?'Других записей нет':'В этой части архива записей нет — загрузить дальше';button.disabled=historyDone;if(added.length){const select=host.querySelector('[data-visual-choice]');if(select){select.outerHTML=toolbar().replace(/^<label>Запись|<\/label>$/g,'');bindChooser()}else void load()}
  }catch(error){if(d.isConnected){button.disabled=false;button.textContent=`${(error as Error).message} · повторить`}}
 })
 void load();return close
}
