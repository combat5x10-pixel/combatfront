import { localeTag, requireLocalePack } from '../i18n'
import {mountBattlePerformancePanel} from '../ui/battlePerformancePanel'
import type { Scene, SceneCtx } from '../engine/scene'
import { getCombatProfile } from '../firebase/battles'
import { signOut } from '../firebase/auth'
import { getRankProgress, rankTargetLabel } from '@core/ranks'
import { commandHeader, escapeHtml, hideCommandScreen, pluralRu, showCommandScreen, navigateCommandTab } from '../ui/commandUi'
import { clearSession, getSession, getTrainingSession } from '../game/session'
import { auth } from '../firebase/config'
import { mountPlayerRegistry, playerRegistryMarkup } from '../ui/playerRegistry'
import { mountServiceInvestigations } from '../ui/serviceInvestigations'
import { serviceCaseRoute } from '../ui/serviceCaseRoute'
import { mountCommandMessenger, institutionEntryMarkup, bindInstitutionEntries } from '../ui/commandContacts'

const workshopTitle = 'Конструктор карт и сценариев'

function signOutMarkup(): string {
  return `
    <button id="profile-sign-out" class="command-button quiet" type="button" aria-describedby="profile-sign-out-status" style="margin-top:18px;justify-content:center;text-align:center">Выйти из аккаунта</button>
    <div id="profile-sign-out-status" class="command-error" role="status" aria-live="polite"></div>
  `
}


function profileSectionsMarkup(): string {
  return `<nav class="profile-section-links" aria-label="Разделы личного дела">
    <button type="button" class="profile-section-link" data-open-academy><span class="profile-link-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M12 5v15M12 5C9 3 5 3 2 4v15c3-1 7-1 10 1 3-2 7-2 10-1V4c-3-1-7-1-10 1Z"/></svg></span><strong>Академия</strong><span aria-hidden="true">›</span><small>Тактики, командиры, чемпионат</small></button>
    <button type="button" class="profile-section-link" data-profile-section="workshop"><span class="profile-link-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="m2 6 6-3 8 3 6-3v15l-6 3-8-3-6 3ZM8 3v15M16 6v15"/></svg></span><strong>${workshopTitle}</strong><span aria-hidden="true">›</span><small>Карты, расстановка сил и условия победы</small></button>
    <button type="button" class="profile-section-link" data-profile-section="registry"><span class="profile-link-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M3 21v-8h6v8M9 21V4h6v17M15 21V9h6v12M1 21h22"/></svg></span><strong>Рейтинг командиров</strong><span aria-hidden="true">›</span><small>Результаты всех игроков</small></button>
    <button type="button" class="profile-section-link" data-profile-section="investigations"><span class="profile-link-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="m12 2 9 3v7c0 5-4 8-9 10-5-2-9-5-9-10V5Z"/><path d="M8 10h8M8 14h5"/></svg></span><strong>Служебные проверки</strong><span aria-hidden="true">›</span><small>ВСП · дела и ваши пояснения</small></button>
    <button type="button" class="profile-section-link" data-profile-section="performance"><span class="profile-link-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M2 16h4l3-10 4 14 3-8h6"/></svg></span><strong>Плавность боя</strong><span aria-hidden="true">›</span><small>Замер на вашем устройстве</small></button>
  </nav>`
}
function profileWorkspaceMarkup(): string {
  return `<section id="profile-workspace" class="profile-section-view" hidden><header class="profile-section-header"><button type="button" class="profile-section-back" data-profile-back><span aria-hidden="true">‹</span> Личное дело</button><h1 id="profile-section-title" tabindex="-1"></h1><p id="profile-section-description"></p></header><div id="profile-section-content"></div></section>`
}

export class ProfileScene implements Scene {
  private abort: AbortController | null = null

  async mount(ctx: SceneCtx, data?: unknown): Promise<void> {
    this.abort = new AbortController()
    const signal = this.abort.signal
    const mountUid = auth.currentUser?.uid
    const requestedSection = (data as {section?: string} | undefined)?.section
    const requestedCase = serviceCaseRoute(data, mountUid)?.caseId
    ctx.app.resizeViewport(540, 960)
    ctx.app.showDom()
    document.body.classList.add('scene-profile')

    const loadingShell = showCommandScreen(`
      ${commandHeader('КОМБАТ', 'ЛИЧНОЕ ДЕЛО')}
      <h1 class="command-title compact">Личное дело</h1>
      <section class="command-card replay-status">Загружаем личное дело…</section>
      ${signOutMarkup()}
    `, 'profile', tab => {
      void navigateCommandTab(ctx.manager,tab)
    })
    this.bindSignOut(loadingShell, signal)
    mountCommandMessenger(loadingShell, signal)

    const profile = await getCombatProfile().catch(error => {
      console.error('[ProfileScene] Failed to load profile', error)
      return null
    })
    if (signal.aborted || auth.currentUser?.uid !== mountUid) return
    if (!profile) {
      const shell = showCommandScreen(`
        <div id="profile-home">
        ${commandHeader('КОМБАТ', 'ЛИЧНОЕ ДЕЛО')}
        <h1 class="command-title compact">Личное дело</h1>
        <section class="command-card replay-status">Не удалось загрузить статистику. Проверьте связь и повторите.</section>
        <button id="profile-retry" class="command-button" type="button" style="margin-top:14px">Повторить</button>
        ${profileSectionsMarkup()}
        ${signOutMarkup()}
        </div>${profileWorkspaceMarkup()}
      `, 'profile', tab => {
        void navigateCommandTab(ctx.manager,tab)
      })
      shell.querySelector<HTMLButtonElement>('#profile-retry')!.addEventListener('click', () => {
        void ctx.manager.goTo('profile')
      }, { signal })
      this.bindSignOut(shell, signal)
      mountCommandMessenger(shell, signal)
      this.bindSections(shell, ctx, signal, requestedCase, requestedSection)
      shell.querySelector('[data-open-academy]')?.addEventListener('click',()=>void ctx.manager.goTo('academy'),{signal})
      return
    }
    const rank = getRankProgress(profile.victories)
    const winRate = profile.battles > 0 ? profile.victories / profile.battles * 100 : 0
    const averageLosses = profile.battles > 0 ? profile.ownLosses / profile.battles : 0
    const nextLabel = rank.next ? `До ${rankTargetLabel(rank.next)}` : 'Высшее звание достигнуто'
    const progressLabel = rank.next ? `${profile.victories} / ${rank.next.minVictories} побед` : `${profile.victories} побед`

    const shell = showCommandScreen(`
      <div id="profile-home">
      ${commandHeader('КОМБАТ', 'ЛИЧНОЕ ДЕЛО')}
      <h1 class="command-title compact">Личное дело</h1>
      <div class="profile-name">${escapeHtml(profile.displayName)}</div>
      <div class="profile-rank">${escapeHtml(rank.current.title)}</div>

      <section class="command-card career-card">
        <div class="career-head"><span>${escapeHtml(nextLabel)}</span><span>${escapeHtml(progressLabel)}</span></div>
        <div class="career-track"><div class="career-fill" style="width:${Math.round(rank.progress * 100)}%"></div></div>
        <div class="career-foot">${rank.next ? `Осталось ${rank.remaining} ${pluralRu(rank.remaining, 'победа', 'победы', 'побед')}` : 'Вы достигли вершины командования'}</div>
      </section>

      ${profileSectionsMarkup()}
      <div class="section-rule"></div>
      <h2 class="section-heading">Боевая статистика<small>За всё время</small></h2>
      <section class="command-card stat-grid">
        <div><strong>${profile.battles}</strong><span>Боёв</span></div>
        <div><strong>${profile.victories}</strong><span>Побед</span></div>
        <div><strong>${profile.defeats}</strong><span>Поражений</span></div>
      </section>

      <h2 class="section-heading" style="margin-top:22px">Ответственность</h2>
      <section class="command-card">
        <div class="responsibility">
          <div class="own"><strong>${Math.round(profile.ownLosses)}</strong><span>Погибло<br>своих</span></div>
          <div><strong>${Math.round(profile.enemyLosses)}</strong><span>Убито<br>противников</span></div>
        </div>
        ${profile.draws > 0 ? `<div class="metric-row"><span>Ничьи</span><strong>${profile.draws}</strong></div>` : ''}
        ${profile.battles > profile.victories + profile.defeats + profile.draws ? `<div class="metric-row"><span>Исход не записан</span><strong>${profile.battles - profile.victories - profile.defeats - profile.draws}</strong></div>` : ''}
        <div class="metric-row"><span>Победы</span><strong>${winRate.toLocaleString(localeTag(), { maximumFractionDigits: 1 })}%</strong></div>
        <div class="metric-row"><span>Средние потери своих за бой</span><strong>${averageLosses.toLocaleString(localeTag(), { maximumFractionDigits: 1 })}</strong></div>
      </section>

      <p class="result-note">Личная боевая статистика выше не включает учебные бои.</p>
      <button id="profile-registry" class="command-button quiet" type="button" style="margin-top:16px"><span>Мои бои и повторы</span><span class="command-chevron">›</span></button>
      ${signOutMarkup()}
      </div>${profileWorkspaceMarkup()}
    `, 'profile', tab => {
      void navigateCommandTab(ctx.manager,tab)
    })
    shell.querySelector<HTMLButtonElement>('#profile-registry')!.addEventListener('click', () => {
      void ctx.manager.goTo('battles')
    }, { signal })
    this.bindSignOut(shell, signal)
    mountCommandMessenger(shell, signal)
    this.bindSections(shell, ctx, signal, requestedCase, requestedSection)
      shell.querySelector('[data-open-academy]')?.addEventListener('click',()=>void ctx.manager.goTo('academy'),{signal})
  }


  private bindSections(shell: HTMLElement, ctx: SceneCtx, signal: AbortSignal, initialCaseId?: string, initialSection?: string): void {
    let requestedCaseId = initialCaseId
    const home = shell.querySelector<HTMLElement>('#profile-home')!
    const workspace = shell.querySelector<HTMLElement>('#profile-workspace')!
    const content = shell.querySelector<HTMLElement>('#profile-section-content')!
    const scroll = shell.querySelector<HTMLElement>('.command-scroll')!
    let panelAbort: AbortController | null = null, homeScroll = 0, origin: HTMLButtonElement | null = null
    const back = () => {
      panelAbort?.abort(); panelAbort = null
      content.innerHTML = ''
      workspace.hidden = true; home.hidden = false
      scroll.scrollTop = homeScroll
      origin?.focus({ preventScroll: true })
    }
    shell.querySelectorAll<HTMLButtonElement>('[data-profile-section]').forEach(button => {
      button.addEventListener('click', () => {
        panelAbort?.abort()
        panelAbort = new AbortController()
        const localAbort = panelAbort
        const abortPanel = () => localAbort.abort()
        signal.addEventListener('abort', abortPanel, { once: true })
        localAbort.signal.addEventListener('abort', () => signal.removeEventListener('abort', abortPanel), { once: true })
        homeScroll = scroll.scrollTop; origin = button
        home.hidden = true; workspace.hidden = false
        const registry = button.dataset.profileSection === 'registry'
        const title = shell.querySelector<HTMLElement>('#profile-section-title')!
        if (button.dataset.profileSection === 'workshop') {
          title.textContent = workshopTitle
          shell.querySelector<HTMLElement>('#profile-section-description')!.textContent = ''
          scroll.scrollTop = 0; title.focus({ preventScroll: true })
          void Promise.all([import('../ui/mapWorkshopBriefing'),requireLocalePack('workshop')]).then(([{mountWorkshopEntry}]) => {
            if (!localAbort.signal.aborted) mountWorkshopEntry(content, ctx, localAbort.signal)
          }).catch(() => {
            if (!localAbort.signal.aborted) content.textContent = 'Не удалось загрузить конструктор. Откройте раздел ещё раз.'
          })
          return
        }
        if (button.dataset.profileSection === 'performance') {
          title.textContent = 'Плавность боя'
          shell.querySelector<HTMLElement>('#profile-section-description')!.textContent = 'Кадры и отклик управления'
          mountBattlePerformancePanel(content, localAbort.signal)
          scroll.scrollTop = 0; title.focus({ preventScroll: true })
          return
        }
        title.textContent = registry ? 'Рейтинг командиров' : 'Служебные проверки'
        shell.querySelector<HTMLElement>('#profile-section-description')!.textContent = registry ? 'Результаты игроков по выбранному режиму' : 'Военная служба правопорядка'
        content.innerHTML = registry ? playerRegistryMarkup() : `${institutionEntryMarkup('service', 'Обсудить проверку и основания выводов')}<section id="profile-investigations"></section>`
        if (registry) mountPlayerRegistry(content, localAbort.signal)
        else {
          bindInstitutionEntries(content, localAbort.signal)
          mountServiceInvestigations(content.querySelector<HTMLElement>('#profile-investigations')!, localAbort.signal, {caseId:requestedCaseId})
          requestedCaseId = undefined
        }
        scroll.scrollTop = 0; title.focus({ preventScroll: true })
      }, { signal })
    })
    if (initialSection === 'investigations' || initialSection === 'workshop') {
      shell.querySelector<HTMLButtonElement>(`[data-profile-section="${initialSection}"]`)?.click()
    }
    shell.querySelector<HTMLButtonElement>('[data-profile-back]')!.addEventListener('click', back, { signal })
  }

  private bindSignOut(shell: HTMLElement, signal: AbortSignal): void {
    const button = shell.querySelector<HTMLButtonElement>('#profile-sign-out')
    const status = shell.querySelector<HTMLElement>('#profile-sign-out-status')
    if (!button || !status) return
    button.addEventListener('click', () => {
      if (button.disabled) return
      const uid = auth.currentUser?.uid
      if (getSession(uid) || getTrainingSession(uid)) {
        status.textContent = 'Сначала завершите или прервите активный бой.'
        return
      }
      button.disabled = true
      button.textContent = 'Выходим…'
      status.textContent = ''
      void (async () => {
        try {
          await signOut()
          clearSession(uid)
          window.location.reload()
        } catch (error) {
          console.error('[ProfileScene] Failed to sign out', error)
          if (signal.aborted) return
          button.disabled = false
          button.textContent = 'Выйти из аккаунта'
          status.textContent = 'Не удалось выйти из аккаунта. Попробуйте ещё раз.'
        }
      })()
    }, { signal })
  }

  unmount(): void {
    this.abort?.abort()
    this.abort = null
    document.body.classList.remove('scene-profile')
    hideCommandScreen()
  }
}
