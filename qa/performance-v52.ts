import { performance } from 'node:perf_hooks'
import { createBrigade } from '../src/game/brigade/model'
import { ensureBrigadeRecording, recordBrigadeStep, brigadeFrameAt, brigadeReplayField, brigadeReplayOrders } from '../src/game/brigade/debrief'

// Repeatable CPU workload; this is not an FPS measurement on a user's phone.
const state = createBrigade({count:9,seed:52,difficulty:'basic',officers:'ai'})
delete state.recording
for (const [sector, {game}] of state.sectors.entries()) {
  for (let i=0;i<30;i++) game.columns.push({id:`probe-${sector}-${i}`,side:i%2?'red':'blue',x:i%10,y:5+i%8,tx:i%10,ty:16,troops:20,arrived:false,path:[{col:i%10,row:10},{col:i%10,row:11}],pathIndex:0,terrainExposure:1,connected:true,engagement:null,disengagingFromContactIds:[]})
}
const recording=ensureBrigadeRecording(state)
for(let i=1;i<=300;i++) {
  state.time=i/10
  for(const {game} of state.sectors) for(const c of game.columns) c.y+=.005
  recordBrigadeStep(state)
}
function sample(run:()=>void) {const start=performance.now();run();return performance.now()-start}
const playback=()=>{for(let i=0;i<1200;i++){const t=(i%1199)/40;brigadeFrameAt(recording,t);brigadeReplayField(recording,4,t,'blue');brigadeReplayOrders(recording,4,t,'blue')}}
playback()
const times=Array.from({length:5},()=>sample(playback)).sort((a,b)=>a-b)
console.log(JSON.stringify({environment:'Node CPU, not device FPS',sectors:9,movingGroups:270,frames:recording.frames.length,renderSteps:1200,playbackMedianMs:times[2],playbackRunsMs:times,recordingBytes:Buffer.byteLength(JSON.stringify(recording))},null,2))
