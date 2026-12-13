import { drawMapGrid, drawMapSurface, getMapTexture, getMapSurfaceRevision } from '@core/maps/render'
import type { MapId } from '@core/maps/types'
import { escapeHtml } from './commandUi'
import {fieldCellBriefing} from './fieldCellBriefing'

export function mapStudyMarkup(): string {
  return `<div class="map-study-toolbar" role="group" aria-label="Разметка карты">
    <button type="button" data-study-grid="on" aria-pressed="true">С разметкой</button>
    <button type="button" data-study-grid="off" aria-pressed="false">Без разметки</button>
  </div><p class="map-study-hint">Нажмите на квадрат, чтобы изучить его свойства.</p>
  <div class="map-study-board">
    <canvas class="map-study-canvas" aria-hidden="true"></canvas>
    <div class="map-study-cells" role="group" aria-label="Квадраты карты">
      ${Array.from({length:200},(_,i)=>`<button type="button" data-study-cell="${i}" tabindex="${i===0?'0':'-1'}" aria-label="Квадрат ${String.fromCharCode(65+i%10)}${Math.floor(i/10)+1}" aria-pressed="false"></button>`).join('')}
    </div>
    <svg class="map-study-link" aria-hidden="true"><path /></svg>
    <section class="map-study-popup" aria-label="Характеристики квадрата" aria-live="polite" hidden></section>
  </div>`
}

/** Position adjacent to the selected square and inside the full map. */
export function placeCellPopup(w:number,h:number,col:number,row:number,pw:number,ph:number) {
  const cx=(col+.5)*w/10, top=row*h/20, bottom=(row+1)*h/20
  const below=h-bottom >= top
  const left=Math.max(8,Math.min(w-pw-8,cx-pw/2))
  const y=below ? Math.min(h-ph-8,bottom+12) : Math.max(8,top-ph-12)
  return {left,top:y,fromX:cx,fromY:below?bottom:top,toX:Math.max(left+12,Math.min(left+pw-12,cx)),toY:below?y:y+ph}
}

export function mountMapStudy(root: HTMLElement, mapId: MapId, signal: AbortSignal,
  authoredSurface?: (ctx: CanvasRenderingContext2D, width: number, height: number) => void): void {
  const board=root.querySelector<HTMLElement>('.map-study-board')!
  const canvas=board.querySelector<HTMLCanvasElement>('canvas')!
  const popup=board.querySelector<HTMLElement>('.map-study-popup')!
  const link=board.querySelector<SVGSVGElement>('.map-study-link')!
  const cells=Array.from(board.querySelectorAll<HTMLButtonElement>('[data-study-cell]'))
  const paint=canvas.getContext('2d')!
  let selected:number|null=null, grid=true
  const position=()=>{
    if(selected===null||popup.hidden) return
    const w=board.clientWidth,h=board.clientHeight
    popup.style.maxHeight=`${Math.max(140,h/2-h/20-24)}px`
    const p=placeCellPopup(w,h,selected%10,Math.floor(selected/10),popup.offsetWidth,popup.offsetHeight)
    popup.style.left=`${p.left}px`;popup.style.top=`${p.top}px`
    link.setAttribute('viewBox',`0 0 ${w} ${h}`)
    link.querySelector('path')!.setAttribute('d',`M ${p.fromX} ${p.fromY} L ${p.toX} ${p.toY}`)
  }
  const draw=()=>{
    if(signal.aborted) return
    const w=board.clientWidth,h=board.clientHeight
    if(!w||!h) return
    const scale=Math.min(2,window.devicePixelRatio||1)
    canvas.width=Math.round(w*scale);canvas.height=Math.round(h*scale)
    paint.setTransform(scale,0,0,scale,0,0)
    if (authoredSurface) authoredSurface(paint,w,h)
    else drawMapSurface(paint,mapId,w,h)
    if(grid) drawMapGrid(paint,w,h)
    if(selected!==null){
      paint.strokeStyle='#ffe066';paint.lineWidth=2.5;paint.setLineDash([8,4,2,4])
      paint.strokeRect((selected%10)*w/10+2,Math.floor(selected/10)*h/20+2,w/10-4,h/20-4)
      paint.setLineDash([])
    }
    position()
  }
  const select=(index:number)=>{
    selected=index;cells.forEach((button,i)=>{button.setAttribute('aria-pressed',String(i===index));button.tabIndex=i===index?0:-1})
    const detail=fieldCellBriefing(index%10,Math.floor(index/10),mapId)
    popup.innerHTML=`<header><strong>${detail.reference}</strong><button type="button" data-study-close aria-label="Закрыть характеристики">×</button></header>
      <p class="map-study-terrain">${escapeHtml(detail.title)}</p>
      <dl>${detail.rows.map(r=>`<div><dt>${escapeHtml(r.label)}</dt><dd>${escapeHtml(r.value)}</dd></div>`).join('')}</dl>
      <p class="map-study-approaches">${escapeHtml(detail.approaches)}</p><p class="map-study-note">${escapeHtml(detail.note)}</p>`
    popup.hidden=false;link.style.display='block';draw()
  }
  const close=()=>{
    if(selected!==null){cells[selected].setAttribute('aria-pressed','false');cells[selected].focus({preventScroll:true})}
    selected=null;popup.hidden=true;link.style.display='none';draw()
  }
  root.addEventListener('click',event=>{
    const target=(event.target as Element).closest<HTMLButtonElement>('button')
    if(!target) return
    if(target.dataset.studyLocate!==undefined) {
      const index=Number(target.dataset.studyLocate)
      if(Number.isInteger(index)&&index>=0&&index<cells.length) {
        board.scrollIntoView({block:'start',behavior:'auto'})
        select(index)
        cells[index].focus({preventScroll:true})
      }
      return
    }
    if(target.hasAttribute('data-study-close')) {close();return}
    if(target.dataset.studyCell!==undefined) {select(Number(target.dataset.studyCell));return}
    if(target.dataset.studyGrid){
      grid=target.dataset.studyGrid==='on'
      root.querySelectorAll<HTMLButtonElement>('[data-study-grid]').forEach(b=>b.setAttribute('aria-pressed',String((b.dataset.studyGrid==='on')===grid)))
      draw()
    }
  },{signal})
  board.addEventListener('keydown',event=>{
    if(event.key==='Escape'){close();return}
    const target=(event.target as Element).closest<HTMLButtonElement>('[data-study-cell]')
    if(!target) return
    const index=Number(target.dataset.studyCell),col=index%10,row=Math.floor(index/10)
    const next=event.key==='ArrowLeft'?row*10+Math.max(0,col-1):event.key==='ArrowRight'?row*10+Math.min(9,col+1)
      :event.key==='ArrowUp'?Math.max(0,row-1)*10+col:event.key==='ArrowDown'?Math.min(19,row+1)*10+col:null
    if(next===null) return
    event.preventDefault();select(next);cells[next].focus({preventScroll:true})
  },{signal})
  const observer=new ResizeObserver(draw);observer.observe(board)
  signal.addEventListener('abort',()=>observer.disconnect(),{once:true})
  if (!authoredSurface) {
    getMapTexture(mapId).addEventListener('load',draw,{signal})
    let surfaceRevision=''
    const textureTimer=setInterval(()=>{const revision=getMapSurfaceRevision(mapId);if(revision!==surfaceRevision){surfaceRevision=revision;draw()}},250)
    signal.addEventListener('abort',()=>clearInterval(textureTimer),{once:true})
  }
  draw()
}
