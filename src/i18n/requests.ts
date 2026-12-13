import {auth} from '../firebase/config'
import {onAuthStateChanged} from 'firebase/auth'
import {getLocale,hasStoredLocale,LOCALE_CHANGED,normalizeLocale,setLocale,type GameLocale} from './index'

/** Only this game's own API receives the language. Firebase, image providers
 * and external links retain their original request and headers. */
export function localizedFetch(fetcher:typeof fetch,origin:string,currentLanguage:()=>GameLocale=getLocale):typeof fetch {
  return async(input,init)=>{
    const target=new URL(typeof input==='string'?input:input instanceof URL?input.href:input.url,origin)
    if(target.origin!==origin||!target.pathname.startsWith('/api/'))return fetcher(input,init)
    const headers=new Headers(init?.headers??(input instanceof Request?input.headers:undefined))
    headers.set('X-Combat-Language',currentLanguage())
    return fetcher(input,{...init,headers})
  }
}

export function installLocaleRequests():void {
  window.fetch=localizedFetch(window.fetch.bind(window),location.origin)
}

/** Serialize saves so rapid selections cannot leave the account on an older
 * language. A failed preference save never blocks play; every live request
 * still carries the current selection and online events retry the save. */
export function installLocalePreferenceSync():()=>void {
  let generation=0,applyingRemote=false,pending=false,running=false,stopped=false
  const save=async():Promise<void>=>{
    if(running||stopped)return
    running=true
    try{
      while(pending&&!stopped){
        const user=auth.currentUser;if(!user)return
        const activation=generation,language=getLocale();pending=false
        try{
          const token=await user.getIdToken()
          if(activation!==generation||auth.currentUser?.uid!==user.uid)return
          const response=await fetch('/api/brigade/language',{method:'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify({locale:language})})
          if(!response.ok)throw Error('Preference sync unavailable')
        }catch{pending=true;return}
      }
    }finally{running=false}
  }
  // A screen pack arriving is not a language change; only a switch is saved.
  const changed=(event:Event):void=>{if((event as CustomEvent).detail?.pack)return;if(!applyingRemote){pending=true;void save()}}
  const online=():void=>{if(pending)void save()}
  window.addEventListener(LOCALE_CHANGED,changed)
  window.addEventListener('online',online)
  const unsubscribe=onAuthStateChanged(auth,user=>{
    const activation=++generation
    if(!user)return
    if(hasStoredLocale()||pending){pending=true;void save();return}
    void(async()=>{
      try{
        const token=await user.getIdToken()
        const response=await fetch('/api/brigade/language',{headers:{Authorization:`Bearer ${token}`}})
        const data=response.ok?await response.json():null
        if(activation!==generation||hasStoredLocale()||stopped)return
        const language=normalizeLocale(data?.locale)
        if(language){applyingRemote=true;try{await setLocale(language,{persist:false})}finally{applyingRemote=false}}
      }catch{/* Offline play keeps the local language. */}
    })()
  })
  return()=>{stopped=true;generation++;unsubscribe();window.removeEventListener(LOCALE_CHANGED,changed);window.removeEventListener('online',online)}
}
