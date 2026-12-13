// One fail-closed release entrypoint. Hosted publication must use this command
// before packaging; no network/model calls are made by the test harness.
import {spawnSync,execFileSync} from 'node:child_process'
import {writeFileSync,readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
// Runtime equivalence and performance are part of the same fail-closed receipt;
// a successful build alone must never be mistaken for permission to publish.
const steps=[['node','scripts/verify-migration-integrity.mjs'],['npm','test'],['npm','run','build'],['node','scripts/verify-built-worker.mjs'],['node','scripts/verify-performance-build.mjs'],['npm','run','verify:runtime']]
// This generated receipt is committed with the checked source. Excluding only
// the receipt avoids a self-referential digest; all implementation/docs/tests
// remain covered. Sites binds the receipt and artifact to the final commit.
const receipt='verification/release-latest.json'
const result={baseCommit:execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),startedAt:new Date().toISOString(),checks:[],passed:false}
const snapshot=()=>{
 const files=execFileSync('git',['ls-files','--cached','--others','--exclude-standard','-z'],{encoding:'utf8'}).split('\0').filter(file=>file&&file!==receipt).sort()
 const hash=createHash('sha256');for(const file of files){hash.update(file+'\0');hash.update(readFileSync(file))}return hash.digest('hex')
}
result.sourceDigest=snapshot()
for(const args of steps){
 const start=Date.now(),child=spawnSync(args[0],args.slice(1),{stdio:'inherit'})
 result.checks.push({command:args.join(' '),exitCode:child.status,durationMs:Date.now()-start})
 if(child.error||child.status!==0){writeFileSync(receipt,JSON.stringify(result,null,2)+'\n');process.exit(child.status??1)}
}
result.finishedAt=new Date().toISOString();result.passed=result.sourceDigest===snapshot()
writeFileSync(receipt,JSON.stringify(result,null,2)+'\n')
if(!result.passed)throw Error('Source changed during verification. Verify the final source before publication.')
console.log('Release gate passed for source digest '+result.sourceDigest)
