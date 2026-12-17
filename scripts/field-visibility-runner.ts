/** One worker of scripts/field-visibility-bench.mjs: plays the tasks of the
 * JSON file in argv[2] and prints the results as a JSON array. */
import {readFileSync} from 'node:fs'
import {playVisibilityBattle,type VisibilityTask} from './field-visibility-core'

const tasks=JSON.parse(readFileSync(process.argv[2],'utf8')) as VisibilityTask[]
process.stdout.write(JSON.stringify(tasks.map(playVisibilityBattle)))
