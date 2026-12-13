import {escapeHtml} from './commandUi'
import type {MapPlayabilityIssue} from '../core/maps/workshopDiagnostics'
export function showWorkshopPlayabilityWarning(issues:MapPlayabilityIssue[],signal:AbortSignal):Promise<'continue'|'edit'|'cancel'> {
 if(signal.aborted)return Promise.resolve('cancel')
 const dialog=document.createElement('dialog');dialog.className='battle-objective';dialog.setAttribute('aria-labelledby','workshop-warning-title')
 dialog.innerHTML=`<div class="battle-objective-content"><h1 id="workshop-warning-title">Проверка наземных проходов</h1><p>Карта может затруднять старт или передвижение. Это рекомендация; вы можете продолжить бой.</p><ul>${issues.map(i=>`<li>${escapeHtml(i.label)}</li>`).join('')}</ul><button data-continue>Продолжить бой</button><button data-edit>В конструктор</button><button data-cancel>Назад</button></div>`
 return new Promise(resolve=>{let settled=false;const finish=(value:'continue'|'edit'|'cancel')=>{if(settled)return;settled=true;signal.removeEventListener('abort',cancel);dialog.close();dialog.remove();resolve(value)};const cancel=()=>finish('cancel');signal.addEventListener('abort',cancel,{once:true});dialog.addEventListener('cancel',e=>{e.preventDefault();cancel()});for(const value of ['continue','edit','cancel'] as const)dialog.querySelector<HTMLButtonElement>('[data-'+value+']')!.onclick=()=>finish(value);document.body.append(dialog);dialog.showModal()})
}
