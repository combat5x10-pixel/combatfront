import { setLocalizedText } from '../engine/ui'
import {t} from '../i18n'
import {roomInviteUrl} from '../game/roomInvite'
import type { Text } from 'pixi.js'
import type { Scene, SceneCtx } from '../engine/scene'
import { makeText } from '../engine/ui'
import { getRoomRuntime, onPlayerConnection, onRoomStatus, deleteRoom } from '../firebase/rooms'
import type { Unsubscribe } from 'firebase/database'
import type { SceneWaitingData, SceneGameData } from '../types'
import { hide as hideQrOverlay, showButton, hideButton } from '../ui/qrOverlay'
import { showButton as showFsBtn, hideButton as hideFsBtn } from '../ui/fullscreenBtn'
import { mechanic1 } from '@core/mechanics/mechanic1/index'
import { getMapDefinition } from '@core/maps/catalog'
import { clearSessionIfRoom } from '../game/session'
import { auth } from '../firebase/config'

const W = 540
const H = 960

export class WaitingScene implements Scene {
  private codeLabel!: Text
  private statusLabel!: Text
  private roomCode = ''
  private unsubscribe: Unsubscribe | null = null
  private unsubscribeConnection: Unsubscribe | null = null
  private transitioning = false
  private controls:HTMLElement|null=null
  private abort:AbortController|null=null

  mount(ctx: SceneCtx, data: unknown): void {
    const d = data as SceneWaitingData
    const activation=this.abort=new AbortController()
    const active=()=>this.abort===activation&&!activation.signal.aborted
    const invite=roomInviteUrl(location.href,d.roomCode)
    this.transitioning = false

    ctx.app.resizeViewport(W, H)
    ctx.app.showPixi()

    document.body.classList.add('scene-waiting')
    hideQrOverlay()
    showButton(invite)
    showFsBtn()

    this.roomCode = d.roomCode
    this.unsubscribeConnection = onPlayerConnection(
      d.roomCode,
      d.side,
      d.nickname,
      error => console.error('[WaitingScene] Failed to restore waiting presence', error),
    )
    const cx = W / 2
    const cy = H / 2

    ctx.stage.addChild(
      makeText({ text: 'Код боя', x: cx, y: cy - 110, size: 22, color: 0x888888 })
    )

    this.codeLabel = makeText({
      text: d.roomCode,
      translate: false,
      x: cx,
      y: cy - 40,
      size: 80,
      color: 0x4aaeff,
      family: 'monospace',
    })
    ctx.stage.addChild(this.codeLabel)

    this.statusLabel = makeText({ text: 'Ожидаем соперника…', x: cx, y: cy + 60, size: 24, color: 0xffffff })
    ctx.stage.addChild(this.statusLabel)

    ctx.stage.addChild(
      makeText({
        text: `Карта: ${getMapDefinition(d.config.mapId).name}`,
        x: cx,
        y: cy + 104,
        size: 17,
        color: 0x6f8496,
      })
    )

    const cancel = () => {
        if (this.transitioning) return
        this.transitioning = true
        setLocalizedText(this.statusLabel, 'Отменяем бой…')
        void deleteRoom(this.roomCode).then(() => {
          if(!active())return
          this.cleanup()
          clearSessionIfRoom(this.roomCode, auth.currentUser?.uid)
          void ctx.manager.goTo('lobby')
        }).catch(error => {
          if(!active())return
          console.error('[WaitingScene] Failed to cancel room', error)
          // A guest may have joined between the tap and the delete transaction.
          // The room is then already playing; recover that committed state
          // instead of missing the only status event while `transitioning`.
          void getRoomRuntime(this.roomCode).then(room => {
            if(!active())return
            if (room?.status === 'playing') {
              this.cleanup()
              void ctx.manager.goTo('game', {
                roomCode: d.roomCode,
                side: d.side,
                nickname: d.nickname,
                mechanic: mechanic1,
                config: room.config,
                isHost: true,
              } satisfies SceneGameData)
              return
            }
            this.transitioning = false
            setLocalizedText(this.statusLabel, 'Не удалось отменить. Проверьте связь и повторите.')
          }).catch(readError => {
            if(!active())return
            console.error('[WaitingScene] Failed to verify room after cancellation', readError)
            this.transitioning = false
            setLocalizedText(this.statusLabel, 'Не удалось отменить. Проверьте связь и повторите.')
          })
        })
    }
    const controls=this.controls=document.createElement('section')
    controls.setAttribute('aria-label','Ожидание соперника. Код боя '+d.roomCode)
    controls.style.cssText='position:fixed;left:var(--game-frame-left);top:var(--game-frame-top);width:540px;height:960px;transform:scale(var(--game-frame-scale));transform-origin:0 0;pointer-events:none;z-index:10'
    const button=(label:string,y:number,action:()=>void)=>{const b=document.createElement('button');b.type='button';b.textContent=label;b.style.cssText=`position:absolute;left:170px;top:${y-24}px;width:200px;height:48px;border:0;background:#1e1e1e;color:#888;font:18px sans-serif;pointer-events:auto`;b.addEventListener('click',action,{signal:activation.signal});controls.append(b);return b}
    button('Отменить',cy+178,cancel)
    const notice=document.createElement('p');notice.setAttribute('role','status');notice.style.cssText='position:absolute;top:820px;left:30px;width:480px;color:#aaa;text-align:center;font:16px sans-serif';controls.append(notice)
    const copy=async(value:string)=>{try{await navigator.clipboard.writeText(value);if(active())notice.textContent='Скопировано'}catch{if(active()){notice.textContent='Копирование недоступно. Выделите текст:';const input=document.createElement('input');input.readOnly=true;input.value=value;input.style.cssText='width:100%;pointer-events:auto';notice.append(input);input.focus();input.select()}}}
    button('Копировать код',cy+246,()=>void copy(d.roomCode))
    button('Поделиться боем',cy+304,()=>{if(navigator.share)void navigator.share({title:t('КОМБАТ')+' · '+t('Код боя')+' '+d.roomCode,text:t('Приглашение в бой')+' '+d.roomCode,url:invite}).catch(error=>{if(active()&&(error as Error).name!=='AbortError')void copy(invite)});else void copy(invite)})
    document.body.append(controls)

    this.unsubscribe = onRoomStatus(this.roomCode, (status) => {
      if (this.transitioning || status === 'waiting') return
      this.transitioning = true
      this.cleanup()
      if (status === 'playing') {
        const gameData: SceneGameData = {
          roomCode: d.roomCode,
          side: d.side,
          nickname: d.nickname,
          mechanic: mechanic1,
          config: d.config,
          isHost: true,
        }
        void ctx.manager.goTo('game', gameData)
      } else {
        clearSessionIfRoom(this.roomCode, auth.currentUser?.uid)
        void ctx.manager.goTo('lobby')
      }
    })
  }

  unmount(): void {
    this.abort?.abort();this.abort=null
    this.controls?.remove();this.controls=null
    document.body.classList.remove('scene-waiting')
    hideButton()
    hideQrOverlay()
    hideFsBtn()
    this.cleanup()
  }

  private cleanup(): void {
    this.unsubscribe?.()
    this.unsubscribe = null
    this.unsubscribeConnection?.()
    this.unsubscribeConnection = null
  }
}
