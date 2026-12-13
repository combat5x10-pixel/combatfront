import test from 'node:test'
import assert from 'node:assert/strict'
import {brigadeRecordingNoteMarkup} from '../src/ui/brigadeDebrief'

test('download gaps replace historic full-recording claims with a visible escaped notice',()=>{
 const old='Полная запись всех районов: 10 кадров/с, приказы без сокращения.'
 const html=brigadeRecordingNoteMarkup(old,'Неполная запись: <кадры> выбранного эпизода недоступны.')
 assert.match(html,/class="br-recording-notice" role="status"/)
 assert.match(html,/Неполная запись: &lt;кадры&gt; выбранного эпизода недоступны/)
 assert.doesNotMatch(html,/Полная запись|10 кадров|br-replay-note/)
 assert.match(brigadeRecordingNoteMarkup(old),/Полная запись всех районов/)
})
