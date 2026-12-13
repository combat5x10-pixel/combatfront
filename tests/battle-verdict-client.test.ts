import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,readdirSync} from 'node:fs'

const read=(file:string)=>readFileSync(file,'utf8')
// Translations ship as per-screen packs of [source, translation, position] rows.
const catalog=(lang:string)=>Object.fromEntries(readdirSync('src/i18n/generated').filter(n=>n.startsWith(lang+'-')&&n.endsWith('.json')).flatMap(n=>JSON.parse(read('src/i18n/generated/'+n)).map(([source,text]:[string,string])=>[source,text])))
const uk=catalog('uk'),en=catalog('en')
const sources=['src/game/battleVerdicts.ts','src/scenes/EndScene.ts','src/scenes/BattleRegistryScene.ts','server/battle-verdicts.ts']

test('battle verdict wording is short, neutral and localized in RU/UK/EN',()=>{
 const notes=[...read('src/game/battleVerdicts.ts').matchAll(/return '([^']+)'/g)].map(m=>m[1])
 assert.ok(notes.length>=5)
 for(const text of notes){
  assert.ok(uk[text]&&en[text],`missing translation: ${text}`)
  assert.ok(text.length<=80,text)
 }
 const forbidden=/обман|наруш|жульнич|(^|[^а-яё])чит|cheat|violat|fraud|ошукан|порушен/i
 for(const file of [...sources,'src/i18n/catalogs/battle-verdicts.json']){
  const strings=[...read(file).matchAll(/'([^'\n]*[А-Яа-яЁёІіЇїЄє][^'\n]*)'|"([^"\n]*[А-Яа-яЁёІіЇїЄє][^"\n]*)"/g)].map(m=>m[1]??m[2])
  for(const text of strings)assert.doesNotMatch(text,forbidden,`${file}: ${text}`)
 }
})

test('the end screen shows the preliminary note and never a battle-time toast for verification',()=>{
 const end=read('src/scenes/EndScene.ts')
 assert.match(end,/followVerdict\(d\.roomCode/)
 assert.match(end,/verdictNote\(undefined\)/,'preliminary label first')
 const scene=read('src/scenes/GameScene.ts')
 // Journal failures are diagnostics only.
 assert.doesNotMatch(scene,/showCommandNotice\([^)]*journal/i)
 assert.match(read('src/firebase/battleJournalSync.ts'),/networkFailure\(\);console\.warn/)
})
