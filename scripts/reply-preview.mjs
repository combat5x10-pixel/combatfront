// Explicit local component fixture; never installed into a production build.
import {fileURLToPath} from 'node:url';
export function replyPreview(){return {name:'local-reply-preview',apply:'serve',enforce:'pre',
 resolveId(id,importer){
  if(/firebase\/config(?:\.ts)?$/.test(id)||id==='./config'&&importer?.includes('/src/firebase/'))return '\0reply-auth';
  if(id==='firebase/auth')return '\0reply-auth-watch';
  if(/game\/academy\/store(?:\.ts)?$/.test(id))return fileURLToPath(new URL('../qa/reply-store.ts',import.meta.url));
  if(/game\/brigade\/network(?:\.ts)?$/.test(id))return fileURLToPath(new URL('../qa/reply-network.ts',import.meta.url));
 },
 load(id){
  if(id==='\0reply-auth')return "export const auth={currentUser:{uid:'local-reply-qa'}};export const db=null";
  if(id==='\0reply-auth-watch')return "export const onAuthStateChanged=()=>()=>{},getAuth=()=>({currentUser:{uid:'local-reply-qa'}}),browserLocalPersistence={},setPersistence=async()=>{},signInWithPopup=async()=>{throw Error('Local QA only')},signOut=async()=>{};export class GoogleAuthProvider{setCustomParameters(){}}";
 }
}}
