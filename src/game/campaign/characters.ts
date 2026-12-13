import danilov from '../../assets/campaign/commander.webp'
import berehova from '../../assets/campaign/berehova.webp'
import hrin from '../../assets/campaign/hrin.webp'
import sokol from '../../assets/campaign/sokol.webp'
import kovalenko from '../../assets/campaign/kovalenko.webp'
import type { MissionId } from './catalog'
import { isCompanyMission } from './company'
const COMMANDERS=[
  {name:'Данилов',label:'Комбриг Данилов',role:'Командир бригады',portrait:danilov,portraitWidth:1400,portraitHeight:758,portraitCrop:'760 20 500 467'},
  {name:'Береговая',label:'Полковник Ирина Береговая',role:'Начальник штаба соединения',portrait:berehova,portraitWidth:1254,portraitHeight:1254,portraitCrop:'600 80 620 579'},
  {name:'Грин',label:'Бригадный генерал Лев Грин',role:'Командир тактической группы',portrait:hrin,portraitWidth:1254,portraitHeight:1254,portraitCrop:'635 155 575 537'},
  {name:'Сокол',label:'Генерал-майор Марта Сокол',role:'Командующая оперативной группой',portrait:sokol,portraitWidth:1254,portraitHeight:1254,portraitCrop:'610 85 620 579'},
  {name:'Коваленко',label:'Генерал Андрей Коваленко',role:'Представитель высшего командования',portrait:kovalenko,portraitWidth:1254,portraitHeight:1254,portraitCrop:'645 115 600 560'},
]
export const commanderFor=(id:MissionId)=>isCompanyMission(id)?{...COMMANDERS[0],label:'Комбат Данилов',role:'Командир батальона'}:COMMANDERS[Math.floor((Number(id)-1)/2)]
