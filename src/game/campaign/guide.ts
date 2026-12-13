import type { GameState } from '@core/mechanics/mechanic1/game-types'
import { getMapDefinition } from '@core/maps/catalog'
import { defenseStatus, SCOUT_SPOTS, REAR_SPOTS, type Mission01Runtime } from './mission01'

export function missionMinimap():string {
  const circles=(spots:typeof SCOUT_SPOTS,color:string)=>spots.map(p=>`<ellipse cx="${p.x*10+5}" cy="${p.y*10+5}" rx="7" ry="6" fill="none" stroke="${color}" stroke-width="1.8" transform="rotate(-12 ${p.x*10+5} ${p.y*10+5})"/><ellipse cx="${p.x*10+5.5}" cy="${p.y*10+5.5}" rx="7" ry="6.5" fill="none" stroke="${color}" stroke-opacity=".4" stroke-width="1"/>`).join('')
  return `<div class="mission-plan"><svg viewBox="0 0 100 200" role="img" aria-label="Четыре жёлтых круга ближе к центру; две зелёные зоны за ними"><image href="${getMapDefinition('flat-v1').backgroundUrl}" width="100" height="200"/><path d="M0 100H100" stroke="#ffffff55" stroke-dasharray="2 3"/>${circles(SCOUT_SPOTS,'#ffe169')}${circles(REAR_SPOTS,'#8fdf9d')}</svg><div><p><i class="paint-key yellow"></i><strong>Четыре опорника</strong><br>По 5–10 человек.<br>Ближе к центру поля.</p><p><i class="paint-key green"></i><strong>Вторая линия</strong><br>Основные силы в тылу.<br>Готовы поддержать рубеж.</p><small>Круги обозначают районы.<br>Соседние позиции подходят.</small></div></div>`
}
export function guideStep(s:GameState,r:Mission01Runtime){
  const status=defenseStatus(s,r.phase==='reconstitution'||r.phase==='withdrawal')
  const field=s.outposts.filter(o=>o.side==='blue')
  const missing=SCOUT_SPOTS.find(p=>!field.some(o=>Math.abs(o.x-p.x)<=1&&o.y>=8&&o.y<=12&&o.troops<=19)&&!s.columns.some(c=>c.side==='blue'&&Math.abs(c.tx-p.x)<=1&&c.ty>=8&&c.ty<=12))
  const bases=[...s.blueBases].filter(o=>o.troops>=8).sort((a,b)=>b.troops-a.troops)
  const heavy=field.filter(o=>o.y<13&&o.troops>((r.phase==='withdrawal'||r.phase==='reconstitution')?12:19)&&!o.withdrawalLocked).sort((a,b)=>b.troops-a.troops)[0]
  if(r.phase==='deployment'||(r.phase==='reconstitution'&&!status.scouts&&!heavy)){
    const source=bases[0]??field.filter(o=>o.y>=12&&o.troops>=12).sort((a,b)=>b.troops-a.troops)[0]
    const target=missing
    const percent=r.phase==='deployment'||!source||source.troops>=20?25:source.troops>=10?50:100
    const moving=s.columns.some(c=>c.side==='blue'&&c.ty>=8&&c.ty<=12)
    return {source:target?source:undefined,target,percent,text:target?`Опорники ${status.count}/4 · ${percent}%: тяните войска к жёлтому кругу`:`Опорники ${status.count}/4 · группы занимают позиции`,detail:!target?'Дождитесь завершения развёртывания — задача сменится автоматически.':moving?'Группа выдвигается. Подготовьте следующий опорник.':'По 5–10 человек. Соседние позиции тоже подходят.'}
  }
  if(r.phase==='reserve'){
    const target=REAR_SPOTS.find(p=>!field.some(o=>o.x===p.x&&o.y===p.y))??REAR_SPOTS[0]
    return {source:bases[0],target,percent:100,text:`Опорники готовы · 100%: соберите резерв в зелёной зоне`,detail:`Вторая линия: ${Math.floor(status.rearTroops)} бойцов · нужно хотя бы 24.`}
  }
  if(r.phase==='assault'){
    const source=field.filter(o=>o.y>=12&&o.troops>=10).sort((a,b)=>r.target?Math.hypot(a.x-r.target.x,a.y-r.target.y)-Math.hypot(b.x-r.target.x,b.y-r.target.y):0)[0]
    const warning=r.firstContactAt!==null
    return {source:warning?source:undefined,target:r.target??undefined,percent:100,text:warning?'Контакт! 100% резерва — к атакованному опорнику':'Рубеж готов. Наблюдайте за передним краем.',detail:r.supportIssuedAt!==null?'Поддержка выдвигается. Следите за боем.':'Основные силы остаются за разведывательным рубежом.'}
  }
  const source=heavy??(!status.reserve?bases[0]:undefined)
  return {source,target:REAR_SPOTS[0],percent:source&&s.blueBases.some(b=>b.id===source.id)?100:75,text:'Не преследовать! 75% усиления верните в зелёную зону',detail:`Рубеж ${status.count}/4 · в тылу ${Math.floor(status.rearTroops)} бойцов. Оставьте малые опорники.`}
}
export function renderMissionGuide(ctx:CanvasRenderingContext2D,s:GameState,r:Mission01Runtime,w:number,h:number){
  const cw=w/10,ch=h/20,step=guideStep(s,r)
  ctx.save()
  const circle=(p:{x:number;y:number},color:string,i:number)=>{
    const x=(p.x+.5)*cw,y=(p.y+.5)*ch
    ctx.strokeStyle=color;ctx.lineWidth=3;ctx.globalAlpha=.76;ctx.beginPath();ctx.ellipse(x,y,cw*.48,ch*.41,-.18+i*.12,.15,Math.PI*2-.08);ctx.stroke()
    ctx.lineWidth=1.4;ctx.globalAlpha=.4;ctx.beginPath();ctx.ellipse(x+2,y-1,cw*.47,ch*.46,.13,0,Math.PI*2);ctx.stroke();ctx.globalAlpha=1
  }
  SCOUT_SPOTS.forEach((p,i)=>circle(p,'#ffe169',i));REAR_SPOTS.forEach((p,i)=>circle(p,'#8fdf9d',i))
  if(r.phase==='assault'&&r.firstContactAt!==null&&r.target)circle(r.target,'#ff745e',0)
  if(step.source&&step.target&&!s.dragFrom){
    const ax=(step.source.x+.5)*cw,ay=(step.source.y+.5)*ch,bx=(step.target.x+.5)*cw,by=(step.target.y+.5)*ch
    const dx=bx-ax,dy=by-ay,len=Math.hypot(dx,dy),ux=dx/len,uy=dy/len
    ctx.strokeStyle=r.phase==='deployment'?'#ffe169':'#a5f2be';ctx.fillStyle=ctx.strokeStyle
    ctx.globalAlpha=.65+.25*Math.sin(s.gameTime*4);ctx.lineWidth=3;ctx.setLineDash([9,8]);ctx.lineDashOffset=-s.gameTime*22
    ctx.beginPath();ctx.moveTo(ax+ux*22,ay+uy*22);ctx.lineTo(bx-ux*25,by-uy*25);ctx.stroke();ctx.setLineDash([])
    ctx.beginPath();ctx.moveTo(bx-ux*19,by-uy*19);ctx.lineTo(bx-ux*33+uy*7,by-uy*33-ux*7);ctx.lineTo(bx-ux*33-uy*7,by-uy*33+ux*7);ctx.closePath();ctx.fill()
    const t=(s.gameTime*.45)%1
    ctx.lineWidth=2;ctx.beginPath();ctx.arc(ax+dx*t,ay+dy*t,9,0,Math.PI*2);ctx.stroke()
  }
  ctx.restore()
}
export function updateMissionCoach(s:GameState,r:Mission01Runtime){
  let el=document.getElementById('campaign-coach')
  if(!el){el=document.createElement('div');el.id='campaign-coach';el.setAttribute('role','status');el.setAttribute('aria-live','polite');document.getElementById('top-bar')!.append(el)}
  const step=guideStep(s,r),text=`${step.text}\n${step.detail}`
  if(el.textContent!==text)el.textContent=text
  document.querySelectorAll<HTMLElement>('.pct-btn').forEach(b=>b.classList.toggle('campaign-hint',Number(b.dataset.pct)===step.percent&&s.troopPercent!==step.percent))
}
