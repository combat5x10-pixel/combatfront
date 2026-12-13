// Draft text is display-only. Commands and the durable answer still pass the
// existing validators and archive transaction after response.completed.
export function dialogueDraft(text) {
  // Linear scan of JSON strings, including an unfinished final string. Avoid
  // regex backtracking and recursive captures as nine long replies accumulate.
  const replies=[];let officer='',field='',inReplies=false,depth=0;
  for(let i=0;i<text.length;i++){
    if(text[i]==='['){if(inReplies)depth++;continue;}
    if(text[i]===']'){if(inReplies&&--depth===0)break;continue;}
    if(text[i]!=='"')continue;
    const start=++i;let closed=false;
    for(;i<text.length;i++){if(text[i]==='\\'){i++;continue;}if(text[i]==='"'){closed=true;break;}}
    let value;try{value=JSON.parse('"'+text.slice(start,i)+'"');}catch{continue;}
    let next=i+1;while(/\s/.test(text[next]??'')&&next<text.length)next++;
    if(text[next]===':'){
      field=value;if(value==='replies')inReplies=true;continue;
    }
    if(inReplies&&field==='officer')officer=value;
    if(inReplies&&field==='text'&&value&&replies.length<10)replies.push({officer,text:value.slice(0,8000)});
    field='';if(!closed)break;
  }
  return replies;
}

export async function readAIResponse(response, onDraft) {
  if (!response.headers.get('content-type')?.includes('text/event-stream')) return response.json();
  const reader=response.body.getReader(), decoder=new TextDecoder();
  let buffer='', text='', completed, last=0;
  const finish = () => {
    // Some gateways send the terminal receipt without repeating message bodies.
    // Deltas become authoritative only after this completed receipt; an interrupted
    // stream must never turn a partial JSON command into an applied order.
    const terminalText=completed?.output?.flatMap(o=>o.content??[]).filter(c=>c.type==='output_text').map(c=>c.text??'').join('');
    if(completed&&(!completed.status||completed.status==='completed')&&!terminalText&&text)return {...completed,status:'completed',output:[...(completed.output??[]),{type:'message',content:[{type:'output_text',text}]}]};
    return completed;
  };
  const line = async raw => {
    if (!raw.startsWith('data:')) return;
    const data=raw.slice(5).trim(); if(!data || data==='[DONE]')return;
    const event=JSON.parse(data);
    if(event.type==='response.output_text.delta') {
      text+=event.delta;
      if(text.length>160000)throw new Error('Ответ ИИ слишком большой');
      if(onDraft && Date.now()-last>=300){last=Date.now();await onDraft(dialogueDraft(text),{text});}
    }
    if(event.type==='response.completed')completed=event.response;
    if(['error','response.failed','response.incomplete'].includes(event.type))throw Object.assign(new Error('Ответ ИИ прерван. Приказы не изменены.'),{status:502});
  };
  try {
    while(true){const {done,value}=await reader.read();buffer+=decoder.decode(value,{stream:!done});if(buffer.length>1000000)throw new Error('Ответ ИИ слишком большой');let end;while((end=buffer.indexOf('\n'))>=0){await line(buffer.slice(0,end).replace(/\r$/,''));buffer=buffer.slice(end+1);if(completed)return finish();}if(done)break;}
    if(buffer)await line(buffer);
    if(onDraft&&text)await onDraft(dialogueDraft(text),{text});
    if(!completed)throw Object.assign(new Error('Связь с ИИ прервалась до завершения ответа.'),{status:502});
    return finish();
  } finally { void reader.cancel().catch(()=>{});reader.releaseLock(); }
}

export function streamDialogue(run, waitUntil) {
  const encoder=new TextEncoder();let connected=true;
  const stream=new ReadableStream({
    start(controller){
      const send=data=>{if(connected)try{if(data.type==='draft'&&controller.desiredSize<=0)return;controller.enqueue(encoder.encode(JSON.stringify(data)+'\n'));}catch{connected=false;}};
      send({type:'status'});
      const heartbeat=setInterval(()=>{if(connected&&controller.desiredSize>0)send({type:'status'});},10000);
      const task=(async()=>{
        try{const result=await run(replies=>send({type:'draft',replies}));send({type:'result',result});}
        catch(error){send({type:'error',status:error.status,saved:error.saved,accepted:error.accepted,error:error.status?error.message:'Связь со штабом прервалась. Полученные сообщения сохранены.'});}
        finally{clearInterval(heartbeat);if(connected)controller.close();}
      })();
      // Closing the chat must not cancel accepted orders or archive writes.
      waitUntil?.(task);
    },
    cancel(){connected=false;},
  });
  return new Response(stream,{headers:{'content-type':'application/x-ndjson; charset=utf-8','cache-control':'no-store, no-transform','x-content-type-options':'nosniff'}});
}
