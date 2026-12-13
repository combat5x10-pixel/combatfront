import { localeTag } from '../i18n'
import type { CommanderId, Institution, InstitutionAction, InstitutionMessage } from '../game/academy/domain'
import { validCommander } from '../game/academy/domain'
import { TRAINING_LEVELS, type TrainingDifficulty } from '../core/training'
import { escapeHtml as esc } from './commandUi'

/** Display metadata is optional so older personal conversations remain readable. */
type CardMessage = InstitutionMessage
export type InstitutionNavigation =
  | { event: 'combat-open-report'; detail: { reportId: string; reportSource: 'reports' | 'enemy-reports' } }
  | { event: 'combat-open-academy'; detail: { section: 'learning' | 'trials' | 'history'; commander?: CommanderId; difficulty?: TrainingDifficulty; lessonId?: string;programId?:string } }
  | { event: 'combat-open-investigations'; detail: { caseId?: string } }

/** The battle date is never replaced with the message date. */
export function institutionBattleCaption(message: CardMessage): string {
  const battle = message.card?.battle
  if (!battle) return ''
  const at = battle.finishedAt
  const date = typeof at === 'number' && Number.isFinite(at) && at > 0
    ? new Date(at).toLocaleString(localeTag(), { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
    : 'дата боя не сохранилась'
  return `${battle.title} · ${date}`
}

export function institutionMessageNavigation(message: CardMessage): InstitutionNavigation | undefined {
  const card = message.card
  if (!card || message.role !== 'assistant') return undefined
  if (card.action === 'report' && message.reportId && (message.reportSource === 'reports' || message.reportSource === 'enemy-reports')) {
    return { event: 'combat-open-report', detail: { reportId: message.reportId, reportSource: message.reportSource } }
  }
  if (card.action === 'academy') return {
    event: 'combat-open-academy',
    detail: {
      section: card.section === 'trials' || card.section === 'history' ? card.section : 'learning',
      ...(validCommander(card.commander) ? { commander: card.commander } : {}),
      ...(TRAINING_LEVELS.some(level => level.id === card.difficulty) ? { difficulty: card.difficulty } : {}),
      ...(typeof card.lessonId === 'string' && card.lessonId ? { lessonId: card.lessonId } : {}),
      ...(typeof card.programId === 'string' && card.programId ? { programId: card.programId } : {}),
    },
  }
  if (card.action === 'investigations') return {
    event: 'combat-open-investigations',
    detail: typeof card.caseId === 'string' && card.caseId.trim() ? { caseId: card.caseId } : {},
  }
  return undefined
}

/** Preserve quoted source fragments inside otherwise deterministic receipts. */
function generatedBody(text:string,originals:string[]):string{
 const protectedText=[...new Set(originals.filter(value=>typeof value==='string'&&value.length))]
 let remaining=text,html=''
 while(remaining){
  const next=protectedText.map(value=>({value,at:remaining.indexOf(value)})).filter(item=>item.at>=0).sort((a,b)=>a.at-b.at||b.value.length-a.value.length)[0]
  if(!next)return html+esc(remaining)
  html+=esc(remaining.slice(0,next.at))+`<span data-no-translate>${esc(next.value)}</span>`
  remaining=remaining.slice(next.at+next.value.length)
 }
 return html
}

export function institutionMessageBody(message: CardMessage): string {
  const card = message.role === 'assistant' ? message.card : undefined
  const caption = card ? institutionBattleCaption(message) : ''
  const navigation = institutionMessageNavigation(message)
  const label = card?.actionLabel || (card?.action === 'report' ? 'Открыть разбор' : card?.action === 'academy' ? 'Посмотреть подготовку' : 'Открыть проверки')
  const clips=(card?.digestClips??[]).map((clip,i)=>`<button type="button" class="ic-card-action" data-digest-message="${esc(message.id)}" data-digest-index="${i}">${esc(clip.title)} · ${Math.floor(clip.seconds/60)}:${String(Math.floor(clip.seconds%60)).padStart(2,'0')} ›</button>`).join('')
  return `${card?.title ? `<h2 class="ic-card-title">${esc(card.title)}</h2>` : ''}${caption ? `<p class="ic-battle-caption">${esc(caption)}</p>` : message.reportId ? '<small class="ic-attachment-label">Материалы боя прикреплены</small>' : ''}<p${message.role==='assistant'&&message.presentation==='generated'?' data-i18n-system':''}>${message.role==='assistant'&&message.presentation==='generated'?generatedBody(message.text,message.presentationOriginals??[]):esc(message.text)}</p>${clips}${navigation ? `<button type="button" class="ic-card-action" data-institution-action="${esc(message.id)}">${esc(label)}<span aria-hidden="true">›</span></button>` : ''}`
}

export function institutionMessagePreview(message: CardMessage): string {
  const title = message.role === 'assistant' ? message.card?.title : undefined
  return [message.role === 'user' ? 'Вы' : title, message.text].filter(Boolean).join(' · ').replace(/\s+/g, ' ').trim()
}

/** An old rejection is history, not a permanent error on a new composer. */
export function institutionRequestFailure(role: Institution, requestId: string | undefined, actions: InstitutionAction[]): string {
  if (!requestId) return ''
  const action = actions.find(item => item.id === requestId && item.institution === role && item.type === 'chat')
  return action?.status === 'rejected' ? action.detail : ''
}
