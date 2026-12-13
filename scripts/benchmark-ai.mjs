// Comparative simulator benchmark, no provider calls. Baseline source is compiled in a temp folder.
import {build} from 'esbuild';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {resolve,join} from 'node:path';
const root=resolve('.'),tmp=mkdtempSync(join(tmpdir(),'combat-ai-'));
try {
 const baseline=execFileSync('git',['show','f9d3a830ee49f027540293e0d9b7d8a738cfdc50:src/core/mechanics/mechanic1/bot.ts'],{encoding:'utf8'});
 await build({stdin:{contents:baseline,resolveDir:join(root,'src/core/mechanics/mechanic1'),loader:'ts'},loader:{'.webp':'file'},bundle:true,platform:'node',format:'esm',outfile:join(tmp,'baseline.mjs'),logLevel:'silent'});
 const runner=`
 import {initGameState} from '${root}/src/core/mechanics/mechanic1/init';
 import {updateGameState} from '${root}/src/core/mechanics/mechanic1/update';
 import {createMatchConfig} from '${root}/src/core/match';
 import {createBotCtx,updateBot} from '${root}/src/core/mechanics/mechanic1/bot';
 import {createBotCtx as oldCtx,updateBot as oldBot} from '${tmp}/baseline.mjs';
 const rows=[],timings=[];
 for(const map of ['flat-v1','valley-v1','mining-v1','ravines-v1','floodplain-v1'])for(const seed of [57,731])for(const newSide of ['blue','red']){
  const g=initGameState('blue',{match:createMatchConfig(map,'blue',seed)}),a=createBotCtx('exam'),b=oldCtx('exam');let choices=0;
  for(let tick=0;tick<3600&&g.phase==='playing';tick++){
   updateGameState(g,.05);const start=performance.now();updateBot(g,a,{side:newSide});timings.push(performance.now()-start);oldBot(g,b,{side:newSide==='blue'?'red':'blue'});if(a.decision?.at===g.time)choices++;
  }
  rows.push({map,seed,newSide,winner:g.winner,seconds:Math.round(g.time),blueGun:g.blueArt.hp,redGun:g.redArt.hp,blueLive:[...g.blueBases,...g.outposts.filter(p=>p.side==='blue'),...g.columns.filter(p=>p.side==='blue'&&!p.arrived)].reduce((n,p)=>n+p.troops,0),redLive:[...g.redBases,...g.outposts.filter(p=>p.side==='red'),...g.columns.filter(p=>p.side==='red'&&!p.arrived)].reduce((n,p)=>n+p.troops,0),comparisons:choices});
 }
 timings.sort((a,b)=>a-b);
 console.log(JSON.stringify({rows,wins:rows.filter(r=>r.winner===r.newSide).length,losses:rows.filter(r=>r.winner&&r.winner!==r.newSide).length,draws:rows.filter(r=>!r.winner).length,tickMs:{p95:timings[Math.floor(timings.length*.95)],p99:timings[Math.floor(timings.length*.99)],max:timings.at(-1)}},null,2));
 `;
 await build({stdin:{contents:runner,resolveDir:root,loader:'ts'},loader:{'.webp':'file'},bundle:true,platform:'node',format:'esm',outfile:join(tmp,'run.mjs'),logLevel:'silent'});
 const result=execFileSync(process.execPath,[join(tmp,'run.mjs')],{encoding:'utf8',timeout:120000});
 const out=process.argv.find(a=>a.startsWith('--output='))?.slice(9);if(out)writeFileSync(out,result);console.log(result);
}finally{rmSync(tmp,{recursive:true,force:true})}
