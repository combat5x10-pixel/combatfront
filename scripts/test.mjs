import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises'
import { readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build, stop } from 'esbuild'

const projectRoot = fileURLToPath(new URL('..', import.meta.url))
const testsDirectory = join(projectRoot, 'tests')
const legacy = process.env.TEST_LEGACY_LESSONS === '1'
// Only the retired lesson-screen presentation is outside the product. Internal
// learning, institutional APIs and their regression safeguards run in npm test.
const archivedScreens = new Set(['academy-page.test.ts', 'academy-progress.test.ts', 'academy-ecosystem-ui.test.ts', 'institution-work-controls.test.ts'])
const archiveSuite = name => archivedScreens.has(name) || name === 'institution-session-api.test.ts'
// Bundling and running every file at once exhausts a 4 GB machine. Each batch
// is bundled, executed in its own Node process and deleted before the next;
// the esbuild service is stopped between batches so its memory is returned.
const batchSize = Math.max(1, Number(process.env.TEST_BATCH_SIZE) || 50)
// --import needs a URL: a bare C:\ path is rejected on Windows.
const noNetwork = pathToFileURL(join(testsDirectory, 'no-network.mjs')).href

const entries = (await readdir(testsDirectory))
  .filter(name => name.endsWith('.test.ts') && (!process.env.TEST_FILTER || name.includes(process.env.TEST_FILTER)) && (process.env.TEST_FILTER ? true : legacy ? archiveSuite(name) : !archivedScreens.has(name)))
  .sort()
  .map(name => join(testsDirectory, name))
if (!entries.length) throw new Error('No tests matched TEST_FILTER')

// A batch lasts as long as its slowest file, so files run slowest first: the
// long simulation suites share the first batch and run side by side instead of
// each holding up a different batch. Durations (seconds per file) come from
// scripts/test-durations.json; refresh it with TEST_RECORD_DURATIONS=1 npm test.
// Unknown files count as one second. Ties keep alphabetical order.
const durationsFile = join(projectRoot, 'scripts', 'test-durations.json')
let knownDurations = {}
try { knownDurations = JSON.parse(readFileSync(durationsFile, 'utf8')) } catch {}
const expected = entry => knownDurations[basename(entry)] ?? 1
entries.sort((a, b) => expected(b) - expected(a))
const batches = Array.from({ length: Math.ceil(entries.length / batchSize) }, (_, index) => entries.slice(index * batchSize, (index + 1) * batchSize))
const measured = {}

const plugins = legacy ? [{ name: 'archived-lesson-screen-regressions', setup(b) { b.onLoad({ filter: /src\/game\/tactics\/domain\.ts$/ }, async ({ path }) => ({ contents: (await readFile(path, 'utf8')).replace('export const LESSONS_ENABLED=false', 'export const LESSONS_ENABLED=true'), loader: 'ts' })) } }] : []
const totals = { tests: 0, pass: 0, fail: 0, cancelled: 0, skipped: 0, todo: 0 }
const failedBatches = []
const started = performance.now()

for (const [index, batch] of batches.entries()) {
  const outputDirectory = await mkdtemp(join(tmpdir(), 'combat-tests-'))
  const label = `Batch ${index + 1}/${batches.length} (${batch.length} files)`
  try {
    console.log(`\n=== ${label} ===`)
    await build({ plugins, entryPoints: batch, bundle: true, platform: 'node', format: 'esm',
      banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
      loader: { '.webp': 'file', '.png': 'file', '.woff': 'file', '.ttf': 'file' }, outdir: outputDirectory })
    await stop()
    const outputs = batch.map(entry => join(outputDirectory, basename(entry).replace(/\.ts$/, '.js')))
    const tap = join(outputDirectory, 'results.tap')
    const timing = join(outputDirectory, 'durations.json')
    const tests = spawnSync(process.execPath, ['--import', noNetwork, '--test', '--test-timeout=120000',
      '--test-reporter=spec', '--test-reporter-destination=stdout', '--test-reporter=tap', `--test-reporter-destination=${tap}`,
      `--test-reporter=${pathToFileURL(join(projectRoot, 'scripts', 'test-file-durations.mjs')).href}`, `--test-reporter-destination=${timing}`, ...outputs], {
      cwd: projectRoot,
      stdio: 'inherit',
    })
    let summary = ''
    try { summary = readFileSync(tap, 'utf8') } catch {}
    for (const key of Object.keys(totals)) {
      const match = summary.match(new RegExp(`^# ${key} (\\d+)$`, 'm'))
      if (match) totals[key] += Number(match[1])
    }
    try { for (const [file, ms] of Object.entries(JSON.parse(readFileSync(timing, 'utf8')))) measured[basename(file).replace(/\.js$/, '.ts')] = Math.round(ms / 100) / 10 } catch {}
    if (tests.status !== 0) failedBatches.push(`${label}: exit ${tests.status ?? tests.signal}`)
  } catch (error) {
    failedBatches.push(`${label}: ${error.message}`)
    await stop()
  } finally {
    await rm(outputDirectory, { recursive: true, force: true })
  }
}

const seconds = ((performance.now() - started) / 1000).toFixed(1)
console.log(`\n=== ${entries.length} files in ${batches.length} batches, ${seconds} s: ${totals.tests} tests, ${totals.pass} pass, ${totals.fail} fail, ${totals.cancelled} cancelled, ${totals.skipped} skipped ===`)
for (const failure of failedBatches) console.log(`FAILED ${failure}`)
if (process.env.TEST_RECORD_DURATIONS === '1') {
  const merged = { ...knownDurations, ...measured }
  writeFileSync(durationsFile, JSON.stringify(Object.fromEntries(Object.keys(merged).sort().map(name => [name, merged[name]])), null, 1) + '\n')
  console.log(`Recorded durations of ${Object.keys(measured).length} files in scripts/test-durations.json`)
}
process.exitCode = failedBatches.length ? 1 : 0
