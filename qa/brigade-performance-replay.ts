import {createBrigade,tickBrigade} from '../src/game/brigade/model'
import {ensureBrigadeRecording} from '../src/game/brigade/debrief'
import {openBrigadeDebrief} from '../src/ui/brigadeDebrief'
if(location.hostname!=='terminal.local'&&location.hostname!=='localhost')throw Error('Local QA only')
document.getElementById('auth-gate')?.remove()
const state=createBrigade({count:9,seed:729,difficulty:'basic',officers:'ai'})
const humans=new Set(Array.from({length:9},(_,i)=>[`blue:${i}`,`red:${i}`]).flat())
for(let i=0;i<200;i++)tickBrigade(state,.05,humans,[])
openBrigadeDebrief(ensureBrigadeRecording(state),'blue',{onClose:()=>location.reload()})
