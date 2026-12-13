import {createHash} from 'node:crypto'

export {FIXTURE} from './fixture-config.mjs'
export const DEFAULT_SLO=Object.freeze({maxErrorRate:0.01,maxSkippedRate:0.05,httpP95Ms:1200,serverP95Ms:250,maxSchedulerLagP95Ms:100,minDeliveryRate:1})
export function fingerprint(value){return createHash('sha256').update(JSON.stringify(value)).digest('hex')}
export function positiveNumber(value,label,min,max){const n=Number(value);if(!Number.isFinite(n)||n<min||n>max)throw Error(`${label} must be ${min}..${max}`);return n}
export function assertStagingOrigin(value){const url=new URL(value);if(url.protocol!=='https:'||url.port||url.username||url.password||url.pathname!=='/'||url.search||url.hash||!/^kombat-capacity-[a-z0-9-]+\.nickolafeldman\.chatgpt\.site$/.test(url.hostname))throw Error('Only dedicated kombat-capacity-*.nickolafeldman.chatgpt.site HTTPS origins are allowed');return url.origin}
// Fixed-size deterministic reservoir bounds memory during multi-hour runs.
// Count/mean/max remain exact. Percentiles use at most 16384 uniformly sampled values.
export class Samples {
 constructor(limit=16384){this.values=[];this.count=0;this.sum=0;this.maximum=0;this.limit=limit;this.random=0x1932026}
 push(value){if(!Number.isFinite(value))return;this.count++;this.sum+=value;this.maximum=Math.max(this.maximum,value);if(this.values.length<this.limit)this.values.push(value);else{this.random=(Math.imul(this.random,1664525)+1013904223)>>>0;const i=Math.floor(this.random/4294967296*this.count);if(i<this.limit)this.values[i]=value}}
 summary(){const a=[...this.values].sort((a,b)=>a-b);return{samples:this.count,retained:a.length,approximate:this.count>a.length,p50:a[Math.floor((a.length-1)*.5)]??null,p95:a[Math.floor((a.length-1)*.95)]??null,p99:a[Math.floor((a.length-1)*.99)]??null,max:this.count?this.maximum:null,mean:this.count?this.sum/this.count:null}}
}
export function evaluateSlo(result,thresholds=DEFAULT_SLO){
 const schedules=Object.values(result.scheduling??{}),due=schedules.reduce((s,v)=>s+v.due,0),skipped=schedules.reduce((s,v)=>s+v.skipped,0)
 const submitted=result.correctness?.submitted??0,delivered=result.correctness?.delivered??0
 const actual={errorRate:result.load.failed/Math.max(1,result.load.started),skippedRate:skipped/Math.max(1,due),httpP95Ms:result.timing.handlerOrHttpMs.p95,serverP95Ms:result.timing.serverMs.p95,schedulerLagP95Ms:result.timing.schedulerLagMs.p95,deliveryRate:submitted?delivered/submitted:1}
 const failures=[]
 for(const[key,limit]of[['errorRate','maxErrorRate'],['skippedRate','maxSkippedRate'],['httpP95Ms','httpP95Ms'],['serverP95Ms','serverP95Ms'],['schedulerLagP95Ms','maxSchedulerLagP95Ms']])if(actual[key]!==null&&actual[key]>thresholds[limit])failures.push(key)
 if(actual.deliveryRate<thresholds.minDeliveryRate)failures.push('deliveryRate')
 if(result.config?.transport==='http'&&actual.serverP95Ms===null)failures.push('missingServerTiming')
 if(result.correctness?.errors?.length)failures.push('semanticErrors')
 if(result.load.stopReason!=='duration-complete')failures.push('earlyStop')
 return{passed:failures.length===0,thresholds,actual,failures,serverTimingAvailable:actual.serverP95Ms!==null,scope:'backend route acceptance, not certified real-player CCU'}
}
export async function boundedMap(items,concurrency,fn){let cursor=0,failure;const results=new Array(items.length);await Promise.all(Array.from({length:Math.min(concurrency,items.length)},async()=>{while(cursor<items.length&&!failure){const i=cursor++;try{results[i]=await fn(items[i],i)}catch(error){failure=error}}}));if(failure)throw failure;return results}
