#!/usr/bin/env node
// Provisioning is explicit. Never link billing, create keys, change an existing
// job, or enable a ChatGPT automation. Requires an authenticated official gcloud.
import {execFileSync} from 'node:child_process';

const project='combat-sector-5x10',location='europe-west1';
const account='combat-academy-scheduler',email=`${account}@${project}.iam.gserviceaccount.com`;
const job='combat-academy-trial',uri='https://combatfront.com/api/institution-scheduler/tick';
const args=process.argv.slice(2);
if(args.some(arg=>arg!=='--apply'))throw Error('Usage: node scripts/provision-academy-scheduler.mjs [--apply]');
const plan={project,location,job,uri,serviceAccount:email,schedule:'0-7 * * * *',timeZone:'Etc/UTC',
  retryAttempts:0,attemptDeadline:'60s',authentication:'Google OIDC; no downloadable service-account key',
  trial:'24 hours from first accepted tick; maximum 192 starts; API budget <= USD 0.25',
  prerequisite:'Existing billing and enabled Cloud Scheduler/IAM APIs; server remains disabled until configured',
  pricing:'https://cloud.google.com/scheduler/pricing'};
console.log(JSON.stringify(plan,null,2));
if(!args.includes('--apply'))process.exit(0);

const gcloud=(...command)=>JSON.parse(execFileSync('gcloud',[...command,`--project=${project}`,'--format=json','--quiet'],{encoding:'utf8'}));
const active=JSON.parse(execFileSync('gcloud',['auth','list','--filter=status:ACTIVE','--format=json'],{encoding:'utf8'}));
if(active.length!==1)throw Error('Authenticate gcloud with the project owner before applying this plan. No credentials were changed.');
if(!gcloud('billing','projects','describe',project)?.billingEnabled)throw Error('Billing is not enabled. This helper never links or upgrades billing.');
const services=gcloud('services','list','--enabled');
for(const name of ['cloudscheduler.googleapis.com','iam.googleapis.com']){
  if(!services.some(service=>service.config?.name===name))throw Error(`Enable ${name} in the reviewed project before applying. No services were enabled.`);
}
const jobs=gcloud('scheduler','jobs','list',`--location=${location}`);
if(jobs.some(item=>item.name?.endsWith('/'+job)))throw Error('The named job already exists. Inspect it before changing or running it; this helper does not replace existing jobs.');
const accounts=gcloud('iam','service-accounts','list');
if(!accounts.some(item=>item.email===email))gcloud('iam','service-accounts','create',account,'--display-name=Combat Academy scheduler');
// The target is external to Google Cloud; this dedicated identity receives no
// project data/admin roles. The normal Scheduler service agent mints its OIDC.
gcloud('scheduler','jobs','create','http',job,`--location=${location}`,
  '--schedule=0-7 * * * *','--time-zone=Etc/UTC',`--uri=${uri}`,'--http-method=POST',
  `--oidc-service-account-email=${email}`,`--oidc-token-audience=${uri}`,
  '--headers=Content-Type=application/json','--message-body={}',
  '--attempt-deadline=60s','--max-retry-attempts=0','--max-retry-duration=0s',
  '--description=Bounded Combat Academy 24-hour trial; server ledger enforces expiry and budget');
const result=gcloud('scheduler','jobs','describe',job,`--location=${location}`);
console.log(JSON.stringify({name:result.name,state:result.state,schedule:result.schedule,timeZone:result.timeZone,
  uri:result.httpTarget?.uri,authentication:'OIDC',nextStep:'Configure and deploy the reviewed server trial, then verify its first saved receipt. Job creation alone is not proof of Academy progress.'},null,2));
