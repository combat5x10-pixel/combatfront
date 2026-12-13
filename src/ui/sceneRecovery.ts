export interface SceneRecoveryView { remove():void }
export function showSceneRecovery(retry:()=>void,lobby:()=>void):SceneRecoveryView {
  const root=document.createElement('section');root.setAttribute('role','alert');root.dataset.sceneRecovery='true'
  root.style.cssText='position:fixed;inset:0;z-index:1001;display:grid;place-content:center;gap:16px;padding:24px;text-align:center;background:#0a0f0f;color:#eee;font:16px system-ui'
  const message=document.createElement('p');message.textContent='Не удалось открыть экран. Ваши сохранённые данные остаются на месте.'
  const make=(text:string,action:()=>void)=>{const b=document.createElement('button');b.type='button';b.textContent=text;b.style.cssText='padding:14px 24px;font:inherit';b.onclick=action;return b}
  const again=make('Повторить открытие',retry);root.append(message,again,make('В лобби',lobby));document.body.append(root);again.focus()
  return {remove(){root.remove()}}
}
