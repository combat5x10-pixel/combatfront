import {execFileSync} from 'node:child_process'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'

/** A deployed migration must never be silently rewritten in a later release. */
export function verifyMigrationIntegrity(root=process.cwd()){
 const git=args=>execFileSync('git',args,{cwd:root,encoding:'utf8'})
 const published=git(['ls-tree','-r','--name-only','HEAD','--','drizzle']).split('\n').filter(p=>/^drizzle\/\d+[^/]*\.sql$/.test(p))
 const failures=[]
 for(const file of published){
  let current;try{current=readFileSync(resolve(root,file),'utf8')}catch{failures.push(`${file}: removed`);continue}
  if(current!==git(['show',`HEAD:${file}`]))failures.push(`${file}: changed; use a new additive migration`)
 }
 if(failures.length)throw Error('Published migration integrity failed:\n'+failures.join('\n'))
 return {immutableMigrations:published.length}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 try{console.log(JSON.stringify(verifyMigrationIntegrity()))}catch(error){console.error(error.message);process.exitCode=1}
}
