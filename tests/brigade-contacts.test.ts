import { test } from 'node:test'
import assert from 'node:assert/strict'
import { initGameState } from '../src/core/mechanics/mechanic1/init'
import { createMatchConfig } from '../src/core/match'
import { frontContacts } from '../src/game/brigade/contacts'
import type { Outpost } from '../src/core/mechanics/mechanic1/game-types'
const post=(id:string,side:'blue'|'red',x:number,y:number):Outpost=>({id,side,x,y,troops:12,level:1,range:1,size:1,ready:true,buildTimer:0,buildDuration:0,connected:true,withdrawalLocked:false})
test('front intelligence shows ordinary friendly positions before any assembly order, but not unseen enemies',()=>{
 const g=initGameState('blue',{match:createMatchConfig('flat-v1','blue',42)})
 g.outposts.push(post('friend','blue',5,12),post('seen','red',5,11),post('hidden','red',0,0))
 const contacts=frontContacts(g,'blue')
 assert.ok(contacts.some(p=>p.id==='friend'&&p.friendly))
 assert.ok(contacts.some(p=>p.id==='seen'&&!p.friendly))
 assert.ok(!contacts.some(p=>p.id==='hidden'))
 assert.equal(contacts.filter(p=>g.blueBases.some(b=>b.id===p.id)).length,4)
})
