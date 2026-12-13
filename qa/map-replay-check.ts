import {openAcademyVisuals} from '../src/ui/academyLessonPlayer'
import {emptyAcademy} from '../src/game/academy/domain'
import {createTournament,tournamentFixtures,startTournamentBout,advanceTournamentBout} from '../src/game/academy/benchmarks'
if(location.hostname!=='terminal.local')throw Error('Local QA only')
document.getElementById('auth-gate')?.remove()
const state=emptyAcademy(),t=createTournament('exam',105,4)
const bout=startTournamentBout(tournamentFixtures(105,4)[0],{},'exam'),result=advanceTournamentBout(bout,240,Infinity)
const cp=result.checkpoint,trace=cp.visual!;trace.ref='qa-visual';trace.chunks=1
t.checkpoint=cp;state.tournaments=[t]
openAcademyVisuals(state,{tournamentId:t.id},new AbortController().signal,{load:async()=>({chunks:[{index:0,frames:trace.frames,orders:trace.orders}]}) as any,history:async()=>({entries:[],next:null})})
