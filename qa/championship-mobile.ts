// Local visual fixture. Uses the production renderer, never accounts or APIs.
import '../src/ui/academy.css'
import {showCommandScreen} from '../src/ui/commandUi'
import {academyChampionshipMarkup} from '../src/ui/academyChampionship'
import {createTournament,tournamentFixtures,type TournamentBout,type TournamentParticipantId} from '../src/game/academy/benchmarks'
import type {TrialMetric} from '../src/game/academy/domain'
const metric=(losses:number,artilleryCasualties?:number):TrialMetric=>({score:50,losses,artilleryCasualties,gunHp:9,actions:1,errors:0,won:0,defeats:0,gunLost:0,scenarios:1})
const run=createTournament('exam',99,4)
run.results=tournamentFixtures(99,4).slice(0,23).map((fixture,i):TournamentBout=>({fixture,seconds:125+i*13,winner:i%2?'red':'blue',matchRules:'objective-v1',endReason:'destroyed',blue:metric(119.5+i,i%3?24+i:undefined),red:metric(219.3+i,i%3?12+i:undefined),completedAt:Date.UTC(2026,9,23,9,i)}))
run.completed=run.results.length;run.status='running'
let limit=10,fixtureLimit=5,commander:TournamentParticipantId|undefined
const render=()=>{
 const shell=showCommandScreen(`<div class="academy-page"><p class="ac-caption">Проверка интерфейса · тестовый сезон</p>${academyChampionshipMarkup(run,{busy:false,running:true,limit,fixtureLimit,commander})}</div>`,'profile')
 shell.querySelectorAll<HTMLButtonElement>('[data-championship-jump]').forEach(button=>button.addEventListener('click',()=>{const section=shell.querySelector(`#ac-championship-${button.dataset.championshipJump}`);section?.scrollIntoView({block:'start'});(section?.querySelector('h3') as HTMLElement)?.focus({preventScroll:true})}))
 shell.querySelector('[data-more-matches]')?.addEventListener('click',()=>{limit+=10;render()})
 shell.querySelector('[data-more-fixtures]')?.addEventListener('click',()=>{fixtureLimit+=10;render()})
 shell.querySelector<HTMLSelectElement>('[data-match-commander]')?.addEventListener('change',event=>{commander=(event.target as HTMLSelectElement).value as TournamentParticipantId||undefined;render()})
}
render()
