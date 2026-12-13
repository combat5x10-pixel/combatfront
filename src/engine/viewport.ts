/** Canonical Combat field and HUD geometry, shared by district battles. */
export const COMBAT_VIEW = { width:540, height:1188, fieldHeight:1080, topHeight:108, bottomHeight:58 } as const
export function fitCombatViewport(width:number,height:number,safe={top:0,right:0,bottom:0,left:0}) {
 const scale=Math.min((width-safe.left-safe.right)/COMBAT_VIEW.width,(height-safe.top-safe.bottom-COMBAT_VIEW.bottomHeight)/COMBAT_VIEW.height)
 const frameWidth=COMBAT_VIEW.width*scale,frameHeight=COMBAT_VIEW.height*scale+COMBAT_VIEW.bottomHeight+safe.bottom
 return {scale,width:frameWidth,height:frameHeight,left:safe.left+(width-safe.left-safe.right-frameWidth)/2,top:safe.top+Math.max(0,(height-safe.top-frameHeight)/2)}
}
