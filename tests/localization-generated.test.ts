import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { registerLocaleCatalog, translate } from '../src/i18n'
import { translateGeneratedText } from '../src/i18n/messages'
import { emptyAcademy } from '../src/game/academy/domain'
import { applyInstitutionSettings } from '../src/game/academy/preferences'
import { institutionProgramMessage, parseInstitutionProgram, registerInstitutionProgram } from '../src/game/academy/programs'

const rows: string[][] = readdirSync('src/i18n/catalogs').filter(name => name.endsWith('.json')).flatMap(name => JSON.parse(readFileSync(`src/i18n/catalogs/${name}`, 'utf8')))
registerLocaleCatalog('en', Object.fromEntries(rows.map(row => [row[0], row[2]])))
registerLocaleCatalog('uk', Object.fromEntries(rows.map(row => [row[0], row[1]])))

test('no-model settings receipts use complete translated sentences without changing saved preferences', () => {
  const state = emptyAcademy()
  const source = applyInstitutionSettings(state, 'academy', { scope: 'all', settings: { notifications: 'off', responseStyle: 'brief', instructions: 'Лобби · Бои' } }, 1)
  const snapshot = structuredClone(state)
  const en = translateGeneratedText(source, text => translate(text, 'en'))
  const uk = translateGeneratedText(source, text => translate(text, 'uk'))
  assert.doesNotMatch(en, /[\u0400-\u04ff]/u, en)
  assert.doesNotMatch(uk, /[ыэъё]/iu, uk)
  assert.notEqual(uk, source)
  assert.deepEqual(state, snapshot)
  assert.equal(state.institutionPolicies?.academy?.instructions, 'Лобби · Бои')
})

test('saved program confirmation translates the generated description while retaining the original player order', () => {
  const state = emptyAcademy(), original = 'Проверь у всех сохранение артиллерии и подбери соперника'
  const program = registerInstitutionProgram(state, { id: 'localized-program', institution: 'academy', text: original, intent: parseInstitutionProgram(original, 'academy')!, at: 1 })
  const message = institutionProgramMessage(state, program, 2, true)!
  const source = message.text
  assert.equal(message.presentation, 'generated')
  const en = translateGeneratedText(source, text => translate(text, 'en'))
  const uk = translateGeneratedText(source, text => translate(text, 'uk'))
  assert.doesNotMatch(en, /[\u0400-\u04ff]/u, en)
  assert.doesNotMatch(uk, /[ыэъё]/iu, uk)
  assert.notEqual(uk, source)
  assert.equal(message.text, source)
  assert.equal(program.text, original)
  // Coalesced outer placeholders can leave a translated heading followed by
  // canonical comma-separated values. Each complete skill name still resolves.
  const skills = translateGeneratedText('Practice topics: сохранение артиллерии, прикрытие флангов.', text => translate(text, 'en'))
  assert.doesNotMatch(skills, /[\u0400-\u04ff]/u, skills)
})
