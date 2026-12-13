import { getMapDefinition } from '@core/maps/catalog'
import { COMPANY_IDS, companyNumber } from '../game/campaign/company'
import { MISSIONS, missionUnlocked, type MissionId } from '../game/campaign/catalog'
import { escapeHtml } from './commandUi'

const points=[[290,1010],[590,1110],[830,970],[640,800],[330,790],[150,590],[430,480],[800,600],[850,350],[550,260]]
/** Hand-annotated field notebook, using the actual district players revisit. */
export function companyChapterMap(selected:MissionId,completed:readonly string[]):string {
 const path=points.map(([x,y],i)=>`${i?'L':'M'}${x} ${y}`).join(' ')
 return `<div class="campaign-map-stage company-map-stage"><svg class="campaign-map" viewBox="0 0 1122 1402" preserveAspectRatio="none" aria-label="Путь ротного: десять воспоминаний в одном районе">
 <defs><linearGradient id="company-shade" x2="0" y2="1"><stop stop-color="#061517" stop-opacity=".65"/><stop offset=".45" stop-color="#0d2425" stop-opacity=".3"/><stop offset="1" stop-color="#061517" stop-opacity=".85"/></linearGradient><pattern id="company-grid" width="112" height="140" patternUnits="userSpaceOnUse"><path d="M112 0H0V140" fill="none" stroke="#b8c5a2" stroke-opacity=".16" stroke-width="1"/></pattern></defs>
 <image href="${getMapDefinition('ravines-v1').backgroundUrl}" width="1122" height="1402" preserveAspectRatio="xMidYMid slice"/>
 <rect width="1122" height="1402" fill="url(#company-shade)"/><rect width="1122" height="1402" fill="url(#company-grid)"/>
 <g class="company-cartography" aria-hidden="true"><text x="95" y="220">БАЛКА · ОДИН РАЙОН</text><path d="M990 210V130m-20 30 20-30 20 30"/><text x="980" y="110">Север</text><path class="company-route" d="${path}"/><text x="120" y="915">МЕСТО СБОРА</text><text x="610" y="440">ОБРАТНЫЙ СКЛОН</text></g>
 ${COMPANY_IDS.map((id,i)=>`<g class="campaign-marker ${id===selected?'selected':''} ${completed.includes(id)?'completed':''} ${missionUnlocked(id,completed)?'':'locked'}" data-mission="${id}" role="button" tabindex="0" aria-label="Миссия ${companyNumber(id)}, ${escapeHtml(MISSIONS[id].title)}${missionUnlocked(id,completed)?'':', пока закрыта'}" aria-pressed="${id===selected}" transform="translate(${points[i].join(' ')})"><rect class="mission-hit" x="-72" y="-66" width="144" height="132"/><path class="mission-plate" d="M-49-34H49V24L39 34H-49Z"/><text text-anchor="middle" dominant-baseline="central">${completed.includes(id)?'✓':companyNumber(id)}</text></g>`).join('')}
 </svg><span class="company-map-caption">ОДНА МЕСТНОСТЬ. ДЕСЯТЬ РЕШЕНИЙ.</span></div>`
}
