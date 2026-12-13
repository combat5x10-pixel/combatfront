import {activateModalFocus} from './modalFocus'
import './brigade.css'
import { sectorTroopChoices, brigadeReserveChoices, type BrigadeConfig, type BrigadeSeat } from '../game/brigade/model'
import type { TrainingDifficulty } from '../core/training'
import { brigadeSpeedChoices, type BrigadeSpeedChoice } from '../game/brigade/speed'
const speedLabels:Record<BrigadeSpeedChoice,string>={1:'1× · Обычная',0.75:'0,75× · 75% обычного темпа',0.5:'0,5× · В 2 раза медленнее'}
const speedHints:Record<BrigadeSpeedChoice,string>={1:'Движение и бой — в обычном темпе.',0.75:'Темп боя: 75%. Резервные колонны: 90%. Полёт снарядов батальонной артиллерии: 100%.',0.5:'Темп боя: 50%. Резервные колонны: 75%. Полёт снарядов батальонной артиллерии: 100%.'}
export interface BrigadeSelection {config:Omit<BrigadeConfig,'seed'>;seat:BrigadeSeat}
export function chooseBrigade(offline:boolean,difficulty:TrainingDifficulty,signal?:AbortSignal):Promise<BrigadeSelection|null>{
 if(signal?.aborted)return Promise.resolve(null)
 return new Promise(resolve=>{
  const wrap=document.createElement('div');wrap.className='brigade-modal';wrap.setAttribute('role','dialog');wrap.setAttribute('aria-modal','true');wrap.setAttribute('aria-label','Создание боя комбрига')
  wrap.innerHTML=`<div class="brigade-dialog"><h2>КОМБРИГ · 9 РО</h2><p>Шахтная окраина</p><div class="br-options br-starting-forces"><label>Бойцов в каждом РО<select id="br-sector-troops">${sectorTroopChoices.map(n=>`<option value="${n}">${n}</option>`).join('')}</select></label><label>Резерв бригады<select id="br-start-reserve">${brigadeReserveChoices.map(n=>`<option value="${n}">${n}</option>`).join('')}</select></label></div><div class="br-speed-setting"><label for="br-game-speed">Скорость игры</label><select id="br-game-speed" aria-describedby="br-speed-hint">${brigadeSpeedChoices.map(speed=>`<option value="${speed}">${speedLabels[speed]}</option>`).join('')}</select><p id="br-speed-hint">${speedHints[1]}</p></div><label for="br-player-side">Ваша сторона</label><select id="br-player-side"><option value="blue">Синие</option><option value="red">Красные</option></select><label for="br-player-seat">Ваша должность</label><select id="br-player-seat"><option value="-1">Комбриг · весь фронт</option>${Array.from({length:9},(_,i)=>`<option value="${i}">Комбат · РО-${i+1}</option>`).join('')}</select><p>Свободные должности занимают ИИ.${offline?'':' Другие игроки смогут занять места по коду комнаты.'}</p>${offline?'':'<p>Противник не видит ваш выбор в комнате. После создания сторону нельзя сменить; должность внутри команды можно.</p>'}<p>Потеря артиллерии любого РО — поражение.</p><div class="br-dialog-actions"><button data-cancel>Назад</button><button data-start class="br-primary">${offline?'Начать бой':'Создать'}</button></div></div>`
  const speedSelect=wrap.querySelector<HTMLSelectElement>('#br-game-speed')!
  const selectedSpeed=()=>brigadeSpeedChoices[speedSelect.selectedIndex]??1
  speedSelect.onchange=()=>{wrap.querySelector('#br-speed-hint')!.textContent=speedHints[selectedSpeed()]}
  let settled=false,release=()=>{}
  const cancel=()=>done(null)
  const done=(v:BrigadeSelection|null)=>{if(settled)return;settled=true;signal?.removeEventListener('abort',cancel);release();wrap.remove();resolve(v)}
  wrap.querySelector<HTMLButtonElement>('[data-cancel]')!.onclick=()=>done(null)
  wrap.querySelector<HTMLButtonElement>('[data-start]')!.onclick=()=>done({config:{count:9,...(selectedSpeed()===1?{}:{gameSpeed:selectedSpeed()}),startingSectorTroops:sectorTroopChoices[wrap.querySelector<HTMLSelectElement>('#br-sector-troops')!.selectedIndex],startingReserve:brigadeReserveChoices[wrap.querySelector<HTMLSelectElement>('#br-start-reserve')!.selectedIndex],officers:offline?'ai':'people',difficulty},seat:{side:wrap.querySelector<HTMLSelectElement>('#br-player-side')!.value as BrigadeSeat['side'],sector:Number(wrap.querySelector<HTMLSelectElement>('#br-player-seat')!.value)}})
  document.body.append(wrap);release=activateModalFocus(wrap,{label:'Создание боя комбрига',onClose:cancel});signal?.addEventListener('abort',cancel,{once:true})
 })
}
export function brigadeJoinCode(signal?:AbortSignal):Promise<string|null>{
 if(signal?.aborted)return Promise.resolve(null)
 return new Promise(resolve=>{
  const wrap=document.createElement('div');wrap.className='brigade-modal';wrap.innerHTML='<div class="brigade-dialog"><h2>ВОЙТИ В БОЙ</h2><label>Код комнаты комбрига</label><input maxlength="6" placeholder="BXXXXX" autocapitalize="characters" autocomplete="off"><div class="br-dialog-actions"><button data-cancel>Назад</button><button data-join class="br-primary">Войти</button></div><div class="br-error"></div></div>'
  let settled=false,release=()=>{}
  const cancel=()=>finish(null)
  const finish=(value:string|null)=>{if(settled)return;settled=true;signal?.removeEventListener('abort',cancel);release();wrap.remove();resolve(value)}
  wrap.querySelector<HTMLButtonElement>('[data-cancel]')!.onclick=()=>finish(null)
  wrap.querySelector<HTMLButtonElement>('[data-join]')!.onclick=()=>{const value=wrap.querySelector('input')!.value.trim().toUpperCase();if(/^B[A-HJ-NP-Z2-9]{5}$/.test(value))finish(value);else wrap.querySelector('.br-error')!.textContent='Введите шесть символов кода'}
  document.body.append(wrap);release=activateModalFocus(wrap,{label:'Вход в бой комбрига',onClose:cancel});signal?.addEventListener('abort',cancel,{once:true});wrap.querySelector('input')!.addEventListener('keydown',e=>{if(e.key==='Enter')wrap.querySelector<HTMLButtonElement>('[data-join]')!.click()})
 })
}
