import test from 'node:test'
import assert from 'node:assert/strict'
import {preserveConversationScroll,showDialogueDraft} from '../src/ui/messengerStream'
function fixture(top:number){
 const article={children:[{textContent:'Штаб'},{textContent:'Начало'}]}
 const host={children:[article]}
 const list={scrollTop:0,clientHeight:1400,scrollHeight:1400}
 const root={dataset:{scrollKey:'chat'},isConnected:true,scrollTop:top,scrollHeight:2400,clientHeight:800,querySelector:(q:string)=>q==='[data-stream]'?host:q==='.br-ms-messages'?list:{}}
 return {root:root as unknown as HTMLElement,article,list}
}
test('streaming a full-page conversation preserves the position of someone reading earlier messages',()=>{
 const {root,article,list}=fixture(500)
 showDialogueDraft(root,[{officer:'Штаб',text:'Пришло продолжение ответа'}])
 assert.equal(article.children[1].textContent,'Пришло продолжение ответа')
 assert.equal(root.scrollTop,500);assert.equal(list.scrollTop,0)
})
test('streaming follows the end of the entire conversation when the reader is already there',()=>{
 const {root,list}=fixture(1600)
 showDialogueDraft(root,[{officer:'Штаб',text:'Продолжение'}])
 assert.equal(root.scrollTop,root.scrollHeight);assert.equal(list.scrollTop,0)
})
test('final render preserves reading position and changing chats starts from its own top',()=>{
 const {root}=fixture(500),restore=preserveConversationScroll(root,'chat')
 root.scrollTop=0;restore();assert.equal(root.scrollTop,500)
 preserveConversationScroll(root,'other-chat')();assert.equal(root.scrollTop,0)
})
