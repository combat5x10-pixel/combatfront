// Shipped-artwork budget (TZ 2026-12-13, task 1). No image libraries here, so
// the unit test and the build can check it without native dependencies.
import {readFileSync,readdirSync} from 'node:fs'
import {join,relative,resolve,sep} from 'node:path'

export const ASSET_BUDGET={totalBytes:15_000_000,fileBytes:1_500_000}
const walk=directory=>readdirSync(directory,{withFileTypes:true}).flatMap(entry=>entry.isDirectory()?walk(join(directory,entry.name)):[join(directory,entry.name)])

export function verifyAssetBudget(directory=resolve(import.meta.dirname,'../src/assets')){
  const failures=[],files=walk(directory),name=path=>relative(directory,path).split(sep).join('/')
  let total=0
  for(const path of files){
    const bytes=readFileSync(path);total+=bytes.length
    if(bytes.length>ASSET_BUDGET.fileBytes)failures.push(`${name(path)} is ${bytes.length} bytes`)
    // C2PA manifests carry generator provenance; none may ship to players.
    if(bytes.includes(Buffer.from('c2pa'))||bytes.includes(Buffer.from('C2PA')))failures.push(`${name(path)} carries C2PA metadata`)
    if(path.endsWith('.png'))failures.push(`${name(path)} is an unoptimised PNG`)
  }
  if(total>ASSET_BUDGET.totalBytes)failures.push(`src/assets is ${total} bytes, budget ${ASSET_BUDGET.totalBytes}`)
  return {files:files.length,total,failures}
}
