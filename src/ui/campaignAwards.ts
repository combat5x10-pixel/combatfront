import { AWARDS, MISSIONS, type AwardId, type MissionId } from '../game/campaign/catalog'
import trident1 from '../assets/campaign/awards/thumbnails/trident@1x.webp'
import trident2 from '../assets/campaign/awards/thumbnails/trident@2x.webp'
import trident3 from '../assets/campaign/awards/thumbnails/trident@3x.webp'
import silver1 from '../assets/campaign/awards/thumbnails/silver@1x.webp'
import silver2 from '../assets/campaign/awards/thumbnails/silver@2x.webp'
import silver3 from '../assets/campaign/awards/thumbnails/silver@3x.webp'
import defender1 from '../assets/campaign/awards/thumbnails/defender@1x.webp'
import defender2 from '../assets/campaign/awards/thumbnails/defender@2x.webp'
import defender3 from '../assets/campaign/awards/thumbnails/defender@3x.webp'
import iron1 from '../assets/campaign/awards/thumbnails/iron@1x.webp'
import iron2 from '../assets/campaign/awards/thumbnails/iron@2x.webp'
import iron3 from '../assets/campaign/awards/thumbnails/iron@3x.webp'
import steel1 from '../assets/campaign/awards/thumbnails/steel@1x.webp'
import steel2 from '../assets/campaign/awards/thumbnails/steel@2x.webp'
import steel3 from '../assets/campaign/awards/thumbnails/steel@3x.webp'
import war1 from '../assets/campaign/awards/thumbnails/war@1x.webp'
import war2 from '../assets/campaign/awards/thumbnails/war@2x.webp'
import war3 from '../assets/campaign/awards/thumbnails/war@3x.webp'
import merit1 from '../assets/campaign/awards/thumbnails/merit@1x.webp'
import merit2 from '../assets/campaign/awards/thumbnails/merit@2x.webp'
import merit3 from '../assets/campaign/awards/thumbnails/merit@3x.webp'

const ART: Record<AwardId,readonly [string,string,string]> = {trident:[trident1,trident2,trident3],silver:[silver1,silver2,silver3],defender:[defender1,defender2,defender3],iron:[iron1,iron2,iron3],steel:[steel1,steel2,steel3],war:[war1,war2,war3],merit:[merit1,merit2,merit3]}
/** Cropped derivatives preserve the original framing and attribution at each display density. */
export function awardImage(id: AwardId): string {
  const [one,two,three]=ART[id]
  return `<img class="campaign-award-art" src="${one}" srcset="${one} 1x, ${two} 2x, ${three} 3x" width="92" height="108" alt="${AWARDS[id].name}" decoding="async" loading="lazy">`
}
export function missionReward(id: MissionId): string {
  const mission=MISSIONS[id]
  if(mission.award){const a=AWARDS[mission.award];return `<div class="campaign-reward-preview">${awardImage(mission.award)}<div><small>${a.kind}</small><strong>${a.name}</strong><p>${a.reason}</p></div></div>`}
  if(!mission.promotion)return '<p class="campaign-small">После выполнения — запись в журнале главы и следующая миссия.</p>'
  return `<div class="campaign-promotion-preview"><span aria-hidden="true">↗</span><div><small>Присвоение звания</small><strong>${mission.promotion}</strong></div></div>`
}
export const AWARD_CREDIT = `<details class="campaign-award-credit"><summary>О наградах и изображениях</summary><p>Названия и изображения: Министерство обороны Украины — <a href="https://mod.gov.ua/explanation/zaohochuvalni-vidznaki-ministerstva-oboroni" target="_blank" rel="noopener noreferrer">медали</a> и <a href="https://mod.gov.ua/explanation/pochesni-nagrudni-znaki-golovnokomanduvacha-zbrojnih-sil-ukrayini" target="_blank" rel="noopener noreferrer">нагрудные знаки</a>. <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener noreferrer">CC BY 4.0</a>. Изображения показаны крупным планом. Условия получения в игре привязаны к миссиям.</p></details>`
