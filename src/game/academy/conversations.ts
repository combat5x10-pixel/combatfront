import type {AcademyState,Institution,InstitutionMessage} from './domain'
export const sessionOf=(m:InstitutionMessage)=>m.sessionId??'main'
export function institutionSessions(state:AcademyState,role:Institution){return state.conversationSessions?.[role]??{current:'main',items:[{id:'main',at:Math.min(...state.chats[role].map(m=>m.at),Date.now()),title:'Первый разговор'}]}}
export function currentInstitutionMessages(state:AcademyState,role:Institution){const id=institutionSessions(state,role).current;return state.chats[role].filter(m=>sessionOf(m)===id)}
export function changeInstitutionSession(state:AcademyState,role:Institution,id:string,now:number,create=false){
 if(state.actions.some(a=>a.institution===role&&a.type==='chat'&&a.status==='pending'))throw Object.assign(Error('Дождитесь ответа на отправленное сообщение.'),{status:409})
 state.conversationSessions??={};const sessions=state.conversationSessions[role]??=structuredClone(institutionSessions(state,role))
 if(create&&!sessions.items.some(s=>s.id===id))sessions.items.push({id,at:now,title:`Разговор ${sessions.items.length+1}`})
 if(!sessions.items.some(s=>s.id===id))throw Object.assign(Error('Разговор не найден в этой службе.'),{status:404})
 sessions.current=id
}
