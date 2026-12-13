/** Binary bounds on the append-only recording timeline; retain the acknowledged
 * boundary because a command can replace its same-tick checkpoint. */
export function timelineFrom<T extends {seconds:number}>(items:readonly T[],seconds:number):number{
 let lo=0,hi=items.length
 while(lo<hi){const mid=(lo+hi)>>>1;if(items[mid].seconds<seconds)lo=mid+1;else hi=mid}
 return lo
}
export function timelineWindow<T extends {seconds:number}>(items:readonly T[],from:number,to=Infinity):T[]{
 const start=timelineFrom(items,from);let end=start
 while(end<items.length&&items[end].seconds<=to)end++
 return items.slice(start,end)
}
