import type { GameState } from '@core/mechanics/mechanic1/game-types'
import { getMapDefinition } from '@core/maps/catalog'
import { escapeHtml } from '../../ui/commandUi'
import { MISSIONS, type MissionId } from './catalog'
import { OPERATIONS } from './operations'
import { missionMinimap, renderMissionGuide, updateMissionCoach } from './guide'
import { scenarioCoach, scenarioLayout, scenarioStatus, type Point, type ScenarioId, type ScenarioRuntime } from './scenarios'
import type { CampaignRuntime } from './runtime'
import { companyChecks } from './companyLogic'
import { companyNumber } from './company'
function activeAreas(id:ScenarioId,stageIndex:number){
  const op=OPERATIONS[id],goal=op.stages[stageIndex]
  return [...new Set([...(goal.recon??[]),...(goal.smallRecon??[]),...(goal.control??[]),...(goal.searchPatrol||goal.clearPatrol?['patrol']:[])])].map(key=>({key,...op.areas[key]}))
}
export function campaignMinimap(id:MissionId,stageIndex=0):string {
  if(id==='01')return missionMinimap()
  const l=scenarioLayout(id),areas=activeAreas(id,stageIndex)
  const rings=(points:Point[],color:string,radius=l.radius)=>points.map((p,i)=>`<ellipse cx="${p.x*10+5}" cy="${p.y*10+5}" rx="${radius*10}" ry="${radius*10}" fill="${color}11" stroke="${color}" stroke-width="1.6" stroke-dasharray="40 3 14 2"/><text x="${p.x*10+5}" y="${p.y*10+7}" text-anchor="middle" fill="${color}" font-size="5">${i+1}</text>`).join('')
  return `<div class="mission-plan"><svg viewBox="0 0 100 200" role="img" aria-label="Районы текущей задачи на карте ${escapeHtml(getMapDefinition(MISSIONS[id].mapId).name)}"><image href="${getMapDefinition(MISSIONS[id].mapId).backgroundUrl}" width="100" height="200"/>${rings(areas,'#ffe169')}${rings(l.rear,'#8fdf9d')}${id==='05'||id==='09'||id==='c05'?rings([l.art],'#65d4eb',1.1):''}</svg><div>${areas.map((p,i)=>`<p><strong>${i+1}. ${escapeHtml(p.name)}</strong><small>${escapeHtml(p.value)}</small></p>`).join('')}<p><strong class="campaign-green">Зелёные районы — тыл и приём своих сил</strong></p>${id==='05'||id==='09'||id==='c05'?'<p><strong style="color:#65d4eb">Бирюзовый круг — новая позиция батареи</strong></p>':''}<small>Круг обозначает район, соседние позиции подходят. Свойства конкретного квадрата смотрите в изучении карты.</small></div></div>`
}
export function scenarioChecklist(s:GameState,r:ScenarioRuntime):string {
  const goal=OPERATIONS[r.mission].stages[r.stage],st=scenarioStatus(s,r),items:Array<[boolean,string]>=[]
  items.push(...companyChecks(s,r,goal))
  if(goal.recon)items.push([st.recon.length===goal.recon.length,`Разведка: ${st.recon.length}/${goal.recon.length} районов`])
  if(goal.control)items.push([st.controlled.length>=(goal.count??goal.control.length),`Удержание: ${st.controlled.length}/${goal.count??goal.control.length} районов, от ${goal.min??6} бойцов`])
  if(goal.rear)items.push([st.rear>=goal.rear,`Резерв: ${Math.floor(st.rear)}/${goal.rear}`])
  if(goal.relocate)items.push([st.artReady,'Батарея развёрнута на новой позиции'])
  if(goal.evacuate||r.mission==='09'&&r.stage>=1)items.push([st.aliveCohort<.1,`Принято ${Math.floor(r.evacuated)} из ${r.initialCohort}; выход уже разрешён, уцелевшее прикрытие тоже должно выйти`])
  if(goal.battery)items.push([s.redArt.hp<=0,'Вражеская батарея нейтрализована'])
  if(goal.waves.length&&!goal.ignoreWaves)items.push([st.defended,'Ответные действия противника завершены'])
  if(goal.hold)items.push([r.stageHold>=goal.hold,`Закрепление: ${Math.min(Math.floor(r.stageHold),goal.hold)}/${goal.hold} с`])
  return `<ul class="campaign-objectives">${items.map(([done,text])=>`<li class="${done?'done':''}">${done?'✓':'○'} ${escapeHtml(text)}</li>`).join('')}</ul>`
}
export function renderCampaignGuide(ctx:CanvasRenderingContext2D,s:GameState,r:CampaignRuntime,w:number,h:number):void {
  if(r.revision===2){renderMissionGuide(ctx,s,r,w,h);return}
  const l=scenarioLayout(r.mission),cw=w/10,ch=h/20,step=scenarioCoach(s,r)
  const paint=(p:Point,color:string,radius=l.radius)=>{
    ctx.strokeStyle=color;ctx.lineWidth=2;ctx.globalAlpha=.68;ctx.setLineDash([15,3,8,2]);ctx.beginPath();ctx.ellipse((p.x+.5)*cw,(p.y+.5)*ch,cw*radius,ch*radius,-.04,0,Math.PI*2);ctx.stroke();ctx.setLineDash([])
  }
  ctx.save()
  activeAreas(r.mission,r.stage).forEach((p,i)=>{paint(p,'#ffe169');ctx.fillStyle='#ffe169';ctx.font='bold 15px sans-serif';ctx.textAlign='center';ctx.fillText(String(i+1),(p.x+.5)*cw,(p.y+.5)*ch-cw*.7)})
  l.rear.forEach(p=>paint(p,'#8fdf9d'))
  if(r.mission==='05'||r.mission==='09'||r.mission==='c05')paint(l.art,'#62dcef',1.1)
  if(r.lastKnownArt&&s.redArt.hp>0&&!s.redArt.visible){paint(r.lastKnownArt,'#f2bb80',.45);ctx.fillStyle='#f2bb80';ctx.font='bold 15px sans-serif';ctx.textAlign='center';ctx.fillText('?',(r.lastKnownArt.x+.5)*cw,(r.lastKnownArt.y+.5)*ch+5)}
  const show=Number(companyNumber(r.mission))<=6||s.gameTime-r.lastHintAt<15&&r.lastHintAt>0
  if(show&&step.target&&!s.dragFrom){
    const bx=(step.target.x+.5)*cw,by=(step.target.y+.5)*ch
    ctx.globalAlpha=.65+.25*Math.sin(s.gameTime*4);ctx.strokeStyle='#bbf2c5';ctx.lineWidth=3
    if(step.source){ctx.setLineDash([9,7]);ctx.lineDashOffset=-s.gameTime*20;ctx.beginPath();ctx.moveTo((step.source.x+.5)*cw,(step.source.y+.5)*ch);ctx.lineTo(bx,by);ctx.stroke();ctx.setLineDash([])}
    ctx.beginPath();ctx.arc(bx,by,10+3*Math.sin(s.gameTime*4),0,Math.PI*2);ctx.stroke()
    if(step.tap){ctx.fillStyle='#c8f6ff';ctx.font='bold 14px sans-serif';ctx.textAlign='right';ctx.fillText('НАЖАТЬ',bx-13,by-11)}
  }
  ctx.restore()
}
export function updateCampaignCoach(s:GameState,r:CampaignRuntime):void {
  if(r.revision===2){updateMissionCoach(s,r);return}
  let el=document.getElementById('campaign-coach')
  if(!el){el=document.createElement('div');el.id='campaign-coach';el.setAttribute('role','status');el.setAttribute('aria-live','polite');document.getElementById('top-bar')!.append(el)}
  const step=scenarioCoach(s,r),text=`${step.text}\n${step.detail}`
  if(el.textContent!==text)el.textContent=text
  document.querySelectorAll<HTMLElement>('.pct-btn').forEach(b=>b.classList.toggle('campaign-hint',Number(companyNumber(r.mission))<=6&&Number(b.dataset.pct)===step.percent&&s.troopPercent!==step.percent))
}
export function scenarioEventMap(id:ScenarioId,x:number,y:number):string {
  return `<svg class="campaign-event-map" viewBox="0 0 100 200" role="img" aria-label="Место события"><image href="${getMapDefinition(MISSIONS[id].mapId).backgroundUrl}" width="100" height="200"/><circle cx="${x*10+5}" cy="${y*10+5}" r="9" fill="none" stroke="#65d4eb" stroke-width="2"/></svg>`
}
