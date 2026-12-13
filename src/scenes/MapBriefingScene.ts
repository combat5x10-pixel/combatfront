import {isWorkshopMapId} from '../core/maps/types'
import {firebaseTerrainReady,firebaseTerrainV2Ready} from '../firebase/terrainCapability'
import {projectWorld,unprojectWorld} from '../game/brigade/world'
import { brigadeMapId } from '../game/brigade/terrain'
import { drawWorldTerrain } from '../game/brigade/world-texture'
import worldSpawns from '../game/brigade/world-spawns.json'
import type { Scene, SceneCtx } from '../engine/scene'
import { DEFAULT_MAP_ID, getMapDefinition, isMapId, workshopScenarioSourceId, workshopSourceRevision } from '@core/maps/catalog'
import { mapStudyMarkup, mountMapStudy } from '../ui/mapStudy'
import { getMapBriefing } from '@core/maps/briefing'
import { getOperationalBriefing } from '@core/maps/operationalBriefing'
import type { SceneMapBriefingData } from '../types'
import { commandHeader, escapeHtml, hideCommandScreen, showCommandScreen } from '../ui/commandUi'
import { mountSavedMap, mountArtworkReviewAction } from '../ui/mapWorkshopBriefing'
import {fieldCellBriefing} from '../ui/fieldCellBriefing'
import {fieldTraversal} from '../core/mechanics/mechanic1/terrain-experiment'

type Point = ReturnType<typeof getOperationalBriefing>['allPoints'][number]
const locate = (point: Point) => `<button type="button" class="briefing-coordinate" data-study-locate="${point.index}" aria-label="Показать ${point.reference}: ${escapeHtml(point.label)}">${point.reference}</button>`
function pointRows(points: Point[],mapId:Parameters<typeof getMapDefinition>[0]): string {
  return points.map(p => `<li class="briefing-place">${locate(p)}<div><strong>${escapeHtml(p.label)}</strong><p>${p.passable ? `${fieldCellBriefing(p.index%10,Math.floor(p.index/10),mapId).normal} · защита ${p.protection}% / ${p.artilleryProtection}%` : 'Непроходимый квадрат'}<br>${p.elevation} м · обзор ${p.observation} · связь ${p.communications}</p></div></li>`).join('')
}

export class MapBriefingScene implements Scene {
  private abort: AbortController | null = null

  mount(ctx: SceneCtx, data: unknown): void | Promise<void> {
    this.abort = new AbortController()
    const signal = this.abort.signal
    if ((data as Partial<SceneMapBriefingData>)?.workshop) return mountSavedMap(ctx, data as SceneMapBriefingData, signal)
    if((data as Partial<SceneMapBriefingData>)?.brigade){this.mountBrigade(ctx,data as SceneMapBriefingData,signal);return}
    const candidate = (data as Partial<SceneMapBriefingData> | null)?.mapId
    const mapId = isMapId(candidate) ? candidate : DEFAULT_MAP_ID
    const backTo = (data as Partial<SceneMapBriefingData> | null)?.returnTo === 'campaign' ? 'campaign' : 'lobby'
    const backLabel = backTo === 'campaign' ? 'В кампанию' : 'В лобби'
    const map = getMapDefinition(mapId)
    const terrainSpeed=(a:Point,b:Point)=>Math.round(fieldTraversal(mapId,{col:a.index%10,row:Math.floor(a.index/10)},{col:b.index%10,row:Math.floor(b.index/10)}).speedMultiplier*100)
    const briefing = getMapBriefing(mapId)
    const legend = getOperationalBriefing(mapId)
    ctx.app.resizeViewport(540, 960)
    ctx.app.showDom()
    document.body.classList.add('scene-map-briefing')

    const shell = showCommandScreen(`
      ${commandHeader('БРИФИНГ · КАРТА', '5×10 КМ')}
      ${(mapId==='mining-v1'||mapId.startsWith('brigade-'))?'<nav class="briefing-mode-tabs"><button data-mode-battalion>Комбат</button><button data-mode-brigade>Режим комбриг</button></nav>':''}
      <button id="briefing-back" class="briefing-back" type="button">← ${backLabel}</button>
      <h1 class="command-title compact briefing-title" ${isWorkshopMapId(mapId)?'data-no-translate':''}>${escapeHtml(map.name)}</h1>
      <p class="briefing-lead">${escapeHtml(legend.story)}</p>

      <div data-artwork-review-slot></div>
      <section class="battlefield-card briefing-map">
        ${mapStudyMarkup()}
        <div class="briefing-map-meta">10 × 20 квадратов · 500 × 500 м каждый · высоты ${briefing.elevationMin}–${briefing.elevationMax} м</div>
      </section>
      <p class="briefing-intel">Нажмите координату в брифинге — на карте откроются свойства этого квадрата. Фланговые коридоры артиллерии: ${legend.artilleryFlanks}.</p>
      ${mapId.startsWith('brigade-')?`<section class="command-card briefing-section"><h2>Базы и артиллерия</h2>${(['blue','red'] as const).map(side=>{const spawn=worldSpawns[Number(mapId.split('-')[1])][side],ref=(p:{col:number;row:number})=>`${String.fromCharCode(65+p.col)}${p.row+1}`;return `<p>${side==='blue'?'Синие':'Красные'}: база ${spawn.bases.map(ref).join(', ')}; артиллерия ${ref(spawn.artillery)}. Артиллерия перемещается по заднему ряду за шириной базы.</p>`}).join('')}</section>`:''}
      <h2 class="briefing-heading">Особенности этой карты</h2>
      ${legend.priorities.map((feature, i) => `<section class="command-card briefing-section">
        <h2>${escapeHtml(feature.title)}</h2><p>${escapeHtml(feature.meaning)}</p>
        <div class="briefing-coordinates">${feature.points.map(locate).join('')}</div>
        <details class="briefing-detail" ${i === 0 ? 'open' : ''}><summary>Свойства этих квадратов</summary><ul class="briefing-places">${pointRows(feature.points,mapId)}</ul></details>
      </section>`).join('')}
      <section class="command-card briefing-section">
        <h2>Переправы и закрытые направления</h2>
        ${legend.crossings.length ? `<p>Скорость указана в порядке: первая клетка → вторая / обратно. Поправка за подъём уже учтена.</p>
        <ul class="briefing-crossings">${legend.crossings.map(c => `<li><div>${locate(c.a)} ↔ ${locate(c.b)} · ${c.name}</div><p>Скорость ${terrainSpeed(c.a,c.b)}% / ${terrainSpeed(c.b,c.a)}% · входящий урон +${c.exposure}%</p></li>`).join('')}</ul>` : '<p>Открытых переправ через водные преграды нет. Используйте сухие маршруты.</p>'}
        ${legend.blocked.length ? `<h3>Полностью непроходимы</h3><div class="briefing-coordinates">${legend.blocked.map(locate).join('')}</div>` : ''}
        <details class="briefing-detail"><summary>Все закрытые переходы · ${legend.closedEdges.length}</summary><div class="briefing-edge-list">${legend.closedEdges.map(e => `<span>${locate(e.a)} ↔ ${locate(e.b)}</span>`).join('')}</div></details>
      </section>
      <details class="command-card briefing-section"><summary>Все особые места карты</summary>
        ${legend.groups.map(g => `<details class="briefing-detail"><summary>${escapeHtml(g.title)} · ${g.points.length} кв.</summary><div class="briefing-coordinates">${g.points.map(locate).join('')}</div></details>`).join('')}
        <details id="briefing-inventory" class="briefing-detail"><summary>Все 200 квадратов и их характеристики</summary><ul class="briefing-places"></ul></details>
      </details>
      <details class="command-card briefing-section briefing-faq"><summary>Справка и общие правила · FAQ</summary>
        <h3>Как работают малые группы и маскировка?</h3><p>Группа до 7 бойцов автоматически маскируется в подходящих укрытиях, в том числе при движении, и продолжает наблюдение. Отдельный приказ не нужен. Вход противника в её квадрат раскрывает группу; готовая позиция также сама открывает огонь по обнаруженному врагу на соседней клетке, включая диагональ, и тем самым демаскируется. Огонь зависит от готовности, дальности и препятствий; скрытый враг не становится видимым из-за соседства.</p>
        <h3>Где действуют эти правила?</h3><p data-terrain-scope>Маскировка и новые правила местности действуют в учебных боях, кампании и районах «Комбрига». Сетевой бой использует версию правил своей комнаты.</p>
        <h3>Как читать свойства?</h3><p>Движение — игровое время входа с учётом местности, подъёма и переправы. Густой лес, руины, заболоченные участки и овраги замедляют движение; малые группы легче проходят трудные участки. Защита — снижение прямого / артиллерийского урона. Обзор и связь — поправки в клетках к свойствам позиции. Отметки высот и проценты заданы игровой моделью; это не измерения по фотографии.</p>
        <h3>Что дают высота и укрытия?</h3><p>Позиция минимум на ${briefing.heightThresholdM} м выше цели получает +${briefing.heightFirePercent - 100}% к прямому огню и высотную поправку наблюдения. Лес, здания и рельеф могут закрыть линию видимости. У смешанных квадратов эффекты различаются: ориентируйтесь на конкретные значения, а не только на слово «лес» или «руины».</p>
        <h3>Что означает туман войны?</h3><p>Местность видна целиком. Затемнение означает отсутствие наблюдения. Своя группа видит по прежним правилам, в том числе без связи. Малая группа противника в укрытии раскрывается при столкновении в её квадрате или собственном выстреле. За пределами наблюдения скрыты подразделения и их численность; известное положение базы не раскрывает её гарнизон.</p>
        <h3>Как работают манёвр и отход?</h3><p>Скованную наземную позицию нельзя вывести целиком: можно отправить 25%, 50% или 75%, оставив прикрытие. Автоматических потерь за сам приказ нет; оставшаяся группа продолжает бой. Артиллерия при соседнем наземном контакте не может двигаться.</p>
        <h3>Как изучать карту?</h3><p>Буквы A–J обозначают столбцы, числа 1–20 — ряды сверху вниз. В брифинге доступны свойства каждого квадрата и его входов. Открытая сухая часть клетки не означает возможность пересечь воду в любом направлении.</p>
      </details>
      <button id="briefing-back-bottom" class="command-button" type="button">${backLabel}</button>
    `, null)

    shell.querySelector('[data-mode-brigade]')?.addEventListener('click',()=>void ctx.manager.goTo('map-briefing',{mapId:'mining-v1',brigade:true}),{signal})
    shell.querySelector('[data-mode-battalion]')?.addEventListener('click',()=>void ctx.manager.goTo('map-briefing',{mapId:'mining-v1'}),{signal})
    void Promise.all([firebaseTerrainReady(),firebaseTerrainV2Ready()]).then(([v1,v2])=>{if(!signal.aborted){const note=shell.querySelector('[data-terrain-scope]');if(note&&v2)note.textContent='Новые бои во всех режимах используют единые правила местности и пополнения. Уже начатые бои сохраняют свою версию правил.';else if(note&&v1)note.textContent='Маскировка действует также в онлайне один на один. Уточнённые правила огня баз и новая логистика действуют в учебных боях, кампании и «Комбриге»; онлайн-комнаты сохраняют свою версию правил.'}})
    const sourceId=workshopScenarioSourceId(mapId),revision=workshopSourceRevision(mapId)
    if(sourceId&&revision)void mountArtworkReviewAction(shell.querySelector<HTMLElement>('[data-artwork-review-slot]')!,ctx,signal,sourceId,revision)
    mountMapStudy(shell, mapId, signal)
    const inventory = shell.querySelector<HTMLDetailsElement>('#briefing-inventory')!
    inventory.addEventListener('toggle', () => {
      const list = inventory.querySelector('ul')!
      if (inventory.open && !list.childElementCount) list.innerHTML = pointRows(legend.allPoints,mapId)
    }, { signal })
    const goBack = () => void ctx.manager.goTo(backTo, backTo === 'campaign' ? { selectedMission: (data as Partial<SceneMapBriefingData> | null)?.campaignMission } : undefined)
    shell.querySelector('#briefing-back')!.addEventListener('click', goBack, { signal })
    shell.querySelector('#briefing-back-bottom')!.addEventListener('click', goBack, { signal })
  }

  private mountBrigade(ctx:SceneCtx,_data:SceneMapBriefingData,signal:AbortSignal):void {
    const count=9,start=0
    ctx.app.resizeViewport(540,960);ctx.app.showDom();document.body.classList.add('scene-map-briefing')
    const shell=showCommandScreen(`${commandHeader('БРИФИНГ · КОМБРИГ',`${count} РО`)}
      <nav class="briefing-mode-tabs"><button data-mode-battalion>Комбат</button><button aria-current="page">Режим комбриг</button></nav>
      <button class="briefing-back" data-lobby>← В лобби</button><h1 class="command-title compact">Шахтный фронт</h1>
      <p class="briefing-lead">Единая местность, два тыла и девять постоянных районов обороны.</p>

      <canvas class="briefing-world" aria-label="Общая карта комбрига: нажмите район"></canvas>

      <h2 class="briefing-heading">Районы обороны · подробный разбор</h2>
      ${Array.from({length:9},(_,i)=>{const m=getMapDefinition(brigadeMapId(i,9)),b=getOperationalBriefing(m.id);return `<section class="command-card briefing-section"><h2>РО ${String(i+1).padStart(2,'0')} · ${escapeHtml(m.name)}</h2><p>${escapeHtml(b.story)}</p><p>${i>=start&&i<start+count?'Входит в выбранный фронт':'За пределами выбранного фронта'} · ${b.blocked.length} непроходимых клеток · ${b.crossings.length} открытых переходов</p><button class="command-button" data-district="${i}">Изучить карту, особые места и FAQ</button></section>`}).join('')}
      <details class="command-card briefing-section briefing-faq"><summary>FAQ комбрига</summary><h3>Как работают укрытия?</h3><p>Группы до 7 бойцов автоматически маскируются в подходящей местности и продолжают наблюдение. Вход противника в их квадрат или собственный выстрел раскрывает группу. Готовая позиция автоматически стреляет по обнаруженному соседнему врагу, включая диагонали, с учётом дальности и препятствий. Трудная местность замедляет движение.</p><h3>Как планировать пополнение?</h3><p>Резерв идёт по тыловым дорогам, прибывает на базы района и затем развёртывается комбатом. Соседние районы связаны проходами: ближайший на экране резерв не обязательно придёт первым. Кружки разведки показывают сосредоточение и ввод противника. Учитывайте время пути и сохраняйте артиллерию во всех своих районах.</p><h3>Что означают цвета?</h3><p>Красная линия — предел продвижения, оборона строится внутри него по местности. Зелёная область — место и численность резерва. Жёлтая линия — прорыв к конечной цели с обходом промежуточных боёв; жёлтая замкнутая область — бой за выбранную позицию.</p><h3>Кто управляет переданными войсками?</h3><p>После ввода в другой район — его комбат. По тыловым дорогам резервом управляет комбриг. Нельзя одновременно считать один отряд местным резервом и свободным подкреплением соседу.</p><h3>Почему нельзя ждать критического сигнала?</h3><p>Приказ, путь по дороге и развёртывание требуют времени. Заранее определите главное направление, угрожаемые районы и запасной план. В отчёте сравниваются эти моменты.</p><h3>Как читать карту с другой стороны?</h3><p>Обе стороны используют одну местность. В бою красная сторона видит поле с обратного направления; в учебном брифинге координаты A–J / 1–20 постоянны. Базы и артиллерия обеих сторон указаны в каждом районе.</p></details>`,null)
    shell.querySelector('[data-lobby]')!.addEventListener('click',()=>void ctx.manager.goTo('lobby'),{signal})
    shell.querySelector('[data-mode-battalion]')!.addEventListener('click',()=>void ctx.manager.goTo('map-briefing',{mapId:'mining-v1'}),{signal})

    const open=(i:number)=>void ctx.manager.goTo('map-briefing',{mapId:brigadeMapId(i,9)})
    shell.querySelectorAll<HTMLButtonElement>('[data-district]').forEach(b=>b.addEventListener('click',()=>open(Number(b.dataset.district)),{signal}))
    const canvas=shell.querySelector('canvas')!,paint=canvas.getContext('2d')!
    const draw=()=>{const size=canvas.clientWidth;if(!size)return;const dpr=Math.min(3,devicePixelRatio||1);canvas.width=canvas.height=Math.round(size*dpr);paint.setTransform(dpr,0,0,dpr,0,0);drawWorldTerrain(paint,size,size,count,'full');paint.strokeStyle='#d9e6ddaa';paint.font='bold 15px sans-serif';paint.fillStyle='#fff';for(let i=0;i<count;i++){const a=projectWorld({x:.54,y:(start+i)/9},count,size,size),b=projectWorld({x:1,y:(start+i+1)/9},count,size,size);paint.strokeRect(a.x,a.y,b.x-a.x,b.y-a.y);paint.fillText(String(start+i+1).padStart(2,'0'),b.x-25,a.y+(b.y-a.y)*.65)}}
    canvas.addEventListener('click',e=>{const rect=canvas.getBoundingClientRect(),x=unprojectWorld({x:e.clientX-rect.left,y:e.clientY-rect.top},count,rect.width,rect.height).x;if(x>=.54&&x<=1)open(start+Math.min(count-1,Math.floor((e.clientY-rect.top)/rect.height*count)))},{signal})
    const timer=setInterval(draw,500);signal.addEventListener('abort',()=>clearInterval(timer),{once:true});draw()
  }

  unmount(): void {
    this.abort?.abort()
    this.abort = null
    document.body.classList.remove('scene-map-briefing')
    hideCommandScreen()
  }
}
