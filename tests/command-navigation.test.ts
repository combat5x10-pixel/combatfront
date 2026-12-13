import test from 'node:test'
import assert from 'node:assert/strict'
import {commandNavigationItems,navigateCommandTab,type CommandTab} from '../src/ui/commandUi'

test('home links directly to the championship and every destination replaces itself with Lobby',()=>{
 const home=commandNavigationItems('lobby')
 assert.deepEqual(home,['championship','campaign','battles','profile'])
 for(const active of home){
  const destinations=commandNavigationItems(active)
  assert.equal(destinations.length,4)
  assert.equal(new Set(destinations).size,4)
  assert.equal(destinations.includes(active),false)
  assert.equal(destinations.filter(tab=>tab==='lobby').length,1)
  assert.equal(destinations[home.indexOf(active)],'lobby','the way home takes the current section’s former slot')
  assert.deepEqual(destinations.filter(tab=>tab!=='lobby'),home.filter(tab=>tab!==active))
 }
})

test('the championship navigation opens its actual Academy tab without an intermediate profile screen',async()=>{
 const visits:Array<{scene:string;data?:unknown}>=[]
 const manager={goTo:async(scene:string,data?:unknown)=>{visits.push({scene,data})}}
 await navigateCommandTab(manager,'championship')
 assert.deepEqual(visits,[{scene:'academy',data:{section:'championship'}}])
 for(const tab of ['lobby','campaign','battles','profile'] as Exclude<CommandTab,null>[])await navigateCommandTab(manager,tab)
 assert.deepEqual(visits.slice(1).map(visit=>visit.scene),['lobby','campaign','battles','profile'])
 assert.equal(navigateCommandTab(undefined,'championship'),undefined,'a stale unmounted view cannot navigate')
})
