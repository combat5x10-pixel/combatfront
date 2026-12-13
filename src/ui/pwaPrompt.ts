import {installLocaleMetadata} from './localeMetadata'
import {activateModalFocus} from './modalFocus'
import {t} from '../i18n'
import './pwaInstall.css'

export interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>
  readonly userChoice: Promise<{outcome:'accepted'|'dismissed'}>
}
export type InstallPlatform='ios'|'android'|'desktop'
export type InstallHelp=InstallPlatform|'installed'

/** iPads may identify themselves as desktop Macs. */
export function installPlatform(userAgent:string,platform:string,maxTouchPoints:number):InstallPlatform {
  if(/iphone|ipad|ipod/i.test(userAgent)||platform==='MacIntel'&&maxTouchPoints>1)return 'ios'
  return /android/i.test(userAgent)?'android':'desktop'
}

/** Keep the native event until an explicit tap; dismissal never reopens UI. */
export function createInstallController(options:{standalone:()=>boolean;platform:()=>InstallPlatform;showHelp:(kind:InstallHelp)=>void}) {
  let deferred:BeforeInstallPromptEvent|null=null,busy=false,installed=false
  const listeners=new Set<(installed:boolean)=>void>()
  // Keep confirmed app launch for this session, even if a battle subsequently
  // enters the DOM Fullscreen API. Do not persist a guess across uninstall.
  const isInstalled=()=>{installed=installed||options.standalone();return installed}
  const refresh=()=>{const value=isInstalled();for(const listener of listeners)listener(value)}
  const markInstalled=()=>{installed=true;deferred=null;refresh()}
  return {
    isInstalled,
    refresh,
    subscribe(listener:(installed:boolean)=>void,signal:AbortSignal):void {
      if(signal.aborted)return
      listeners.add(listener)
      signal.addEventListener('abort',()=>listeners.delete(listener),{once:true})
      listener(isInstalled())
    },
    capture(event:BeforeInstallPromptEvent):void {event.preventDefault();deferred=event},
    appInstalled:markInstalled,
    async request():Promise<void> {
      if(busy)return
      if(isInstalled()){options.showHelp('installed');return}
      const prompt=deferred
      if(!prompt){options.showHelp(options.platform());return}
      deferred=null
      busy=true
      try {
        // prompt() must run in this tap's activation, before any asynchronous work.
        await prompt.prompt()
        const choice=await prompt.userChoice
        if(choice.outcome==='accepted')markInstalled()
      } catch {
        if(!installed)options.showHelp(options.platform())
      } finally {busy=false}
    },
  }
}

export function installHelpContent(kind:InstallHelp):{title:string;intro:string;steps:string[];note:string} {
  if(kind==='installed')return {title:'Игра уже установлена',intro:'Запускайте КОМБАТ с главного экрана устройства.',steps:[],note:''}
  const title='Игра на главном экране',intro='Добавьте значок КОМБАТА, чтобы открывать игру прямо с главного экрана.'
  if(kind==='ios')return {title,intro,steps:[
    'Откройте меню «Поделиться» в браузере.',
    'Выберите «На экран „Домой“».',
    'Нажмите «Добавить».',
  ],note:'Если пункта нет, откройте combatfront.com в Safari и повторите эти шаги.'}
  if(kind==='android')return {title,intro,steps:[
    'Откройте меню браузера ⋮.',
    'Выберите «Установить приложение», «Установить и создать ярлык» или «На главный экран».',
    'Подтвердите установку.',
  ],note:'Если пункта нет, откройте combatfront.com в Chrome и повторите эти шаги.'}
  return {title,intro,steps:[
    'Откройте меню браузера.',
    'Выберите установку приложения или создание ярлыка.',
    'Подтвердите добавление игры.',
  ],note:'На смартфоне откройте combatfront.com в браузере и нажмите эту кнопку.'}
}

function showInstallHelp(kind:InstallHelp):void {
  const existing=document.getElementById('pwa-install-help')
  if(existing){existing.querySelector<HTMLButtonElement>('button')?.focus();return}
  const content=installHelpContent(kind),overlay=document.createElement('div'),card=document.createElement('section')
  overlay.id='pwa-install-help';overlay.className='pwa-install-help';card.className='pwa-install-card'
  const add=(tag:string,text:string)=>{const node=document.createElement(tag);node.textContent=t(text);card.append(node);return node}
  const title=add('h2',content.title);title.id='pwa-install-title'
  add('p',content.intro)
  if(content.steps.length){const list=document.createElement('ol');for(const text of content.steps){const item=document.createElement('li');item.textContent=t(text);list.append(item)}card.append(list)}
  if(content.note)add('p',content.note).className='pwa-install-note'
  const close=add('button','Понятно') as HTMLButtonElement;close.type='button'
  overlay.append(card);document.body.append(overlay)
  let release=()=>{}
  const dismiss=()=>{release();overlay.remove()}
  close.addEventListener('click',dismiss)
  overlay.addEventListener('click',event=>{if(event.target===overlay)dismiss()})
  release=activateModalFocus(overlay,{label:t(content.title),onClose:dismiss})
  overlay.setAttribute('aria-labelledby',title.id)
}

export function isInstalledDisplay():boolean {
  // The manifest requests fullscreen. A normal browser's Fullscreen API must
  // not be mistaken for installation merely because the battlefield fills it.
  return (window.matchMedia('(display-mode: fullscreen)').matches&&!document.fullscreenElement)||
    window.matchMedia('(display-mode: standalone)').matches||window.matchMedia('(display-mode: minimal-ui)').matches||
    (navigator as Navigator&{standalone?:boolean}).standalone===true
}
const controller=createInstallController({standalone:isInstalledDisplay,platform:()=>installPlatform(navigator.userAgent,navigator.platform,navigator.maxTouchPoints),showHelp:showInstallHelp})
let initialized=false
export function init():void {
  if(initialized)return
  initialized=true
  installLocaleMetadata()
  // Capture before authentication can wait. This never displays promotional UI.
  window.addEventListener('beforeinstallprompt',event=>controller.capture(event as BeforeInstallPromptEvent))
  window.addEventListener('appinstalled',()=>controller.appInstalled())
  for(const mode of ['standalone','fullscreen','minimal-ui'])window.matchMedia(`(display-mode: ${mode})`).addEventListener('change',controller.refresh)
  document.addEventListener('fullscreenchange',controller.refresh)
  window.addEventListener('pageshow',controller.refresh)
}
export function requestGameInstall():Promise<void> {init();return controller.request()}

/** No persistent guess: iOS reveals installation only when opened as an app. */
export function bindGameInstallVisibility(control:HTMLElement,signal:AbortSignal):void {
  init()
  controller.subscribe(installed=>{
    control.hidden=installed
    // Explicitly override any authored flex/grid display on this control.
    control.style.display=installed?'none':''
  },signal)
}
