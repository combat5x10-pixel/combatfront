import type {Institution,LegacyInstitution,StoredInstitution} from '../game/academy/domain'
import staffPortrait from '../assets/institutions/staff.webp'
import academyPortrait from '../assets/institutions/academy.webp'
import servicePortrait from '../assets/institutions/service.webp'
import './institutionContact.css'

/** The single on-screen interlocutor. Battle review is a section of the
 * Academy under its own name, not a separate officer. */
export const INSTITUTION_CONTACTS:Record<Institution,{title:string;subtitle:string;prompt:string}>={
 academy:{title:'Глава Академии',subtitle:'Разбор боёв, обучение и развитие командиров',prompt:'Обсудите последний бой, подготовку командира или предложите тактический приём.'},
}
/** Battle review keeps its own name inside the Academy conversation. */
export const BATTLE_REVIEW_SECTION={title:'Разбор боя',subtitle:'Раздел Академии: завершённые бои и выводы',prompt:'Задайте вопрос по прикреплённому бою: замысел, решающий эпизод или выводы.'}
/** Retired institutions remain only as read-only archives of saved chats. */
export const LEGACY_INSTITUTION_CONTACTS:Record<LegacyInstitution,{title:string;subtitle:string}>={
 staff:{title:'Архив Генштаба',subtitle:'Прежняя переписка о разборе боёв'},
 service:{title:'Архив ВСП',subtitle:'Прежняя переписка о проверках'},
}

const portraits:Record<StoredInstitution,string>={staff:staffPortrait,academy:academyPortrait,service:servicePortrait}

/** Fictional senior officers; the same face follows each contact everywhere. */
export function institutionPortrait(role:StoredInstitution):string{
 return `<img class="institution-portrait" data-officer="${role}" src="${portraits[role]}" alt="" draggable="false">`
}

/** Small service insignia complements the character portrait. */
export function institutionIcon(role:StoredInstitution):string{
 const drawing={
  staff:'<path d="M5 18V8l7-4 7 4v10M3 20h18M9 10v6m6-6v6M12 8h.01"/>',
  academy:'<path d="m3 8 9-4 9 4-9 4-9-4Zm4 3v6c3 2 7 2 10 0v-6M21 8v8"/>',
  service:'<path d="m12 3 8 3v6c0 4-4 7-8 9-4-2-8-5-8-9V6l8-3Z"/><path d="m8.5 12 2.5 2.5 4.5-5"/>',
 }[role]
 return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${drawing}</svg>`
}
