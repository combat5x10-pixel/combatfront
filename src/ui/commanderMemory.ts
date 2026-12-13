import { localeTag } from '../i18n'
import type {CommanderMemory} from '../core/commander-memory'
import {escapeHtml as esc} from './commandUi'
export function memoryMarkup(memory:CommanderMemory|undefined,officer?:number):string{
 const p=memory?.officers?.[officer===undefined?'staff':String(officer)]
 // Older receipts contain an LLM context summary, including omitted markers.
 // They must remain readable without letting missing fields crash the chat.
 const recent=(Array.isArray(p?.recent)?p.recent:[]).filter(r=>r&&typeof r.id==='string')
 const studies=(Array.isArray(memory?.studiedLessons)?memory.studiedLessons:[]).filter(l=>l&&typeof l.text==='string'&&(l.source==='studied:group'||l.source==='studied:'+officer))
 return `<details class="br-ms-memory"><summary>Память и опыт · ${p?.battles??0} боёв</summary>${p?`<p>Побед: ${p.wins??0}, поражений: ${p.losses??0}. Недостаточно данных: ${p.unknown??0}. Опыт сохраняется между сессиями и влияет на прикрытие, резерв, разведку и концентрацию. Темп решений остаётся вашим.</p>${recent.map(r=>`<article><strong>${esc(r.title??'Бой')} · ${new Date(r.finishedAt).toLocaleDateString(localeTag())}</strong><small> ${esc(r.id)}</small>${(Array.isArray(r.lessons)?r.lessons:[]).filter(l=>l&&typeof l.fact==='string').map(l=>`<p>${esc(l.fact)}<br>${esc(l.proposal??'')}</p>`).join('')}${!r.known?'<p>Не хватает данных для личных выводов.</p>':''}</article>`).join('')}`:'<p>Пока нет сохранённых отчётов этого командира. Завершите бой или откройте старый отчёт для синхронизации.</p>'}${studies.length?`<h3>Изученные примеры · ${studies.length}</h3><p>Выводы из боёв игрока. В личный боевой счёт не входят.</p>${studies.map(l=>`<article><strong>${esc(l.title??'Учебный пример')}</strong><p>${esc(l.text)}</p></article>`).join('')}`:''}${memory?.migrating?'<p>История прежних боёв ещё пополняется.</p>':''}</details>`
}
