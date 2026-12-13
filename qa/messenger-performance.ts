// Loaded only by the explicitly enabled, synthetic Vite preview.
const frames:number[]=[],inputs:number[]=[]
let last=0,longTasks=0,worstTask=0
const badge=document.createElement('output');badge.id='qa-performance'
badge.style.cssText='position:fixed;bottom:0;left:0;z-index:999999;background:#081c29;color:white;font:11px monospace;pointer-events:none;max-width:75%'
document.body.append(badge)
const percentile=(list:number[],p:number)=>{const v=[...list].sort((a,b)=>a-b);return Math.round((v[Math.floor(v.length*p)]??0)*10)/10}
try{new PerformanceObserver(list=>{for(const entry of list.getEntries()){longTasks++;worstTask=Math.max(worstTask,entry.duration)}}).observe({entryTypes:['longtask']})}catch{}
document.addEventListener('input',()=>{const start=performance.now();requestAnimationFrame(()=>{inputs.push(performance.now()-start);if(inputs.length>200)inputs.shift()})},true)
function frame(now:number){if(last&&document.visibilityState==='visible'){frames.push(now-last);if(frames.length>900)frames.shift()}last=now;requestAnimationFrame(frame)}
requestAnimationFrame(frame)
setInterval(()=>{badge.textContent=JSON.stringify({frames:frames.length,frameP95:percentile(frames,.95),inputSamples:inputs.length,inputP95:percentile(inputs,.95),longTasks,worstTask:Math.round(worstTask)})},1000)
