import {packBrigadeFrames} from './replay-wire'
self.onmessage=event=>{
 const {id,frames}=event.data
 try{self.postMessage({id,frames:packBrigadeFrames(frames)})}
 catch{self.postMessage({id,error:true})}
}
