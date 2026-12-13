import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'esbuild'

const projectRoot = fileURLToPath(new URL('..', import.meta.url))
const testsDirectory = join(projectRoot, 'tests')
const legacy = process.env.TEST_LEGACY_LESSONS === '1'
// Only the retired lesson-screen presentation is outside the product. Internal
// learning, institutional APIs and their regression safeguards run in npm test.
const archivedScreens = new Set(['academy-page.test.ts', 'academy-progress.test.ts', 'academy-ecosystem-ui.test.ts', 'institution-work-controls.test.ts'])
const archiveSuite = name => archivedScreens.has(name) || name === 'institution-session-api.test.ts'
const outputDirectory = await mkdtemp(join(tmpdir(), 'combat-tests-'))

try {
  const entries = (await readdir(testsDirectory))
    .filter(name => name.endsWith('.test.ts') && (!process.env.TEST_FILTER || name.includes(process.env.TEST_FILTER)) && (process.env.TEST_FILTER ? true : legacy ? archiveSuite(name) : !archivedScreens.has(name)))
    .sort()
    .map(name => join(testsDirectory, name))
  if (!entries.length) throw new Error('No tests matched TEST_FILTER')
  await build({plugins:legacy?[{name:'archived-lesson-screen-regressions',setup(b){b.onLoad({filter:/src\/game\/tactics\/domain\.ts$/},async({path})=>({contents:(await readFile(path,'utf8')).replace('export const LESSONS_ENABLED=false','export const LESSONS_ENABLED=true'),loader:'ts'}))}}]:[],entryPoints:entries,bundle:true,platform:'node',format:'esm',
    banner:{js:"import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);"},
    loader:{'.webp':'file','.png':'file','.woff':'file','.ttf':'file'},outdir:outputDirectory})

  const outputs = entries.map(entry => join(outputDirectory, basename(entry).replace(/\.ts$/, '.js')))
  const tests = spawnSync(process.execPath, ['--import',pathToFileURL(join(testsDirectory,'no-network.mjs')).href,'--test','--test-timeout=120000', ...outputs], {
    cwd: projectRoot,
    stdio: 'inherit',
  })
  process.exitCode = tests.status ?? 1
} finally {
  await rm(outputDirectory, { recursive: true, force: true })
}
