/** A room code is a navigation hint. Opening it never joins a match. */
const KEY='combat:pending-room-invite:1'
export function validInviteCode(code:unknown):code is string {return typeof code==='string'&&(/^[A-HJ-KM-NP-Z2-9]{4}$/.test(code)||/^S[A-HJ-KM-NP-Z2-9]{5}$/.test(code)||/^B[A-HJ-NP-Z2-9]{5}$/.test(code))}
export function roomInviteUrl(base:string,code:string):string {if(!validInviteCode(code))throw new Error('Неверный код боя');const url=new URL(base);url.search='';url.hash='';url.searchParams.set('battle',code);return url.href}
type InviteStorage=Pick<Storage,'getItem'|'setItem'|'removeItem'>
export function captureRoomInvite(href:string,storage?:InviteStorage,now=Date.now()):string|null {
  const code=new URL(href).searchParams.get('battle')?.toUpperCase()
  if(!validInviteCode(code))return null
  try{storage?.setItem(KEY,JSON.stringify({code,at:now}))}catch{}
  return code
}
export function takeRoomInvite(storage?:InviteStorage,now=Date.now()):string|null {
  try{const raw=storage?.getItem(KEY);storage?.removeItem(KEY);if(!raw)return null;const invite=JSON.parse(raw);return validInviteCode(invite.code)&&Number.isFinite(invite.at)&&now>=invite.at&&now-invite.at<30*60_000?invite.code:null}catch{return null}
}
