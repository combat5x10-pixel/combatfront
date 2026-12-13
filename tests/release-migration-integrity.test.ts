import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {execFileSync} from 'node:child_process'
import {verifyMigrationIntegrity} from '../scripts/verify-migration-integrity.mjs'

test('release rejects edited or removed deployed migrations while allowing a new additive migration',()=>{
 const root=mkdtempSync(join(tmpdir(),'combat-migrations-')),file=join(root,'drizzle/0001_initial.sql'),sql='CREATE TABLE history(id TEXT PRIMARY KEY);\n'
 const git=(...args:string[])=>execFileSync('git',args,{cwd:root,stdio:'pipe'})
 try{
  mkdirSync(join(root,'drizzle'));writeFileSync(file,sql)
  git('init');git('add','drizzle');git('-c','user.name=Release fixture','-c','user.email=fixture@example.invalid','commit','-m','Initial schema')
  assert.equal(verifyMigrationIntegrity(root).immutableMigrations,1)
  writeFileSync(file,sql+'DELETE FROM history;\n');assert.throws(()=>verifyMigrationIntegrity(root),/changed/)
  rmSync(file);assert.throws(()=>verifyMigrationIntegrity(root),/removed/)
  writeFileSync(file,sql);writeFileSync(join(root,'drizzle/0002_new.sql'),'CREATE TABLE events(id TEXT PRIMARY KEY);\n')
  assert.equal(verifyMigrationIntegrity(root).immutableMigrations,1)
 }finally{rmSync(root,{recursive:true,force:true})}
})
