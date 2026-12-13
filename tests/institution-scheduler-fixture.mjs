/** Synthetic RSA identity. Never contacts Google or a paid provider. Shared by
 * source-level and emitted-Worker tests so production auth is actually used. */
export const SCHEDULER_TEST_UID='scheduler-test-owner';
export async function createSchedulerIdentity({now=Date.now(),trialId='scheduler-test-trial',audience='https://scheduler.test/api/institution-scheduler/tick'}={}){
 const pair=await crypto.subtle.generateKey({name:'RSASSA-PKCS1-v1_5',modulusLength:2048,publicExponent:new Uint8Array([1,0,1]),hash:'SHA-256'},true,['sign','verify']);
 const jwk={...await crypto.subtle.exportKey('jwk',pair.publicKey),kid:'synthetic-scheduler-key',alg:'RS256',use:'sig'};
 const env={INSTITUTION_SCHEDULER_ENABLED:'true',INSTITUTION_ACCOUNT_UID:SCHEDULER_TEST_UID,INSTITUTION_SCHEDULER_TRIAL_ID:trialId,INSTITUTION_SCHEDULER_BUDGET_USD:'0.25',INSTITUTION_SCHEDULER_AUDIENCE:audience,INSTITUTION_SCHEDULER_SERVICE_ACCOUNT_EMAIL:'combat-scheduler@synthetic-project.iam.gserviceaccount.com'};
 const encode=value=>Buffer.from(JSON.stringify(value)).toString('base64url');
 const token=async(claims={},header={})=>{
  const source=encode({alg:'RS256',kid:jwk.kid,typ:'JWT',...header})+'.'+encode({iss:'https://accounts.google.com',aud:audience,sub:'123456789012345678901',email:env.INSTITUTION_SCHEDULER_SERVICE_ACCOUNT_EMAIL,email_verified:true,iat:Math.floor(now/1000)-10,exp:Math.floor(now/1000)+3600,...claims});
  const signature=await crypto.subtle.sign('RSASSA-PKCS1-v1_5',pair.privateKey,new TextEncoder().encode(source));
  return source+'.'+Buffer.from(signature).toString('base64url');
 };
 const fetcher=async url=>{
  if(String(url)!=='https://www.googleapis.com/oauth2/v3/certs')throw new Error('Unexpected scheduler fixture network request');
  return Response.json({keys:[jwk]},{headers:{'cache-control':'public, max-age=3600'}});
 };
 return {env,jwk,token,fetcher};
}
