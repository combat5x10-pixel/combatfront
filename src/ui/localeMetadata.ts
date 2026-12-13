import {getLocale,LOCALE_CHANGED,type GameLocale} from '../i18n'

/** All manifests retain the same application identity and saved game origin. */
export function appLocaleMetadata(locale:GameLocale):{title:string;shortName:string;manifest:string} {
  return locale==='en'
    ?{title:'COMBAT: Sector 5×10',shortName:'COMBAT',manifest:'/manifest-en.json'}
    :{title:'КОМБАТ: Сектор 5×10',shortName:'КОМБАТ',manifest:locale==='uk'?'/manifest-uk.json':'/manifest.json'}
}

export function installLocaleMetadata():void {
  const update=()=>{
    const metadata=appLocaleMetadata(getLocale())
    document.title=metadata.title
    document.querySelector<HTMLMetaElement>('meta[name="apple-mobile-web-app-title"]')?.setAttribute('content',metadata.shortName)
    document.querySelector<HTMLLinkElement>('link[rel="manifest"]')?.setAttribute('href',metadata.manifest)
  }
  update()
  window.addEventListener(LOCALE_CHANGED,update)
}
