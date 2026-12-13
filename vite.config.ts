import { defineConfig, type Plugin } from 'vite'
import { execSync } from 'child_process'
import { resolve } from 'path'
import pkg from './package.json'
import {existsSync} from 'node:fs'
import {build as bundlePreview} from 'esbuild'
import {replyPreview} from './scripts/reply-preview.mjs'

const gitHash = (() => {
  try { return execSync('git rev-parse --short HEAD').toString().trim() } catch { return 'unknown' }
})()

const buildInfo = {
  version: pkg.version,
  hash: gitHash,
  date: new Date().toISOString().slice(0, 10),
}

// Compile the optional server-side fixture separately: its game imports include
// images, which Vite's configuration loader cannot resolve. No QA middleware or
// synthetic authentication is loaded by ordinary development/production builds.
async function loadMessengerPreview() {
  const result = await bundlePreview({entryPoints:[resolve('scripts/messenger-preview.mjs')],bundle:true,write:false,format:'esm',platform:'node',target:'node22',loader:{'.webp':'empty','.png':'empty'}})
  return (await import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].text).toString('base64'))).messengerPreview()
}
// Build the report worker in the application's module graph so the offline
// installation only stores one copy of the map catalogue and report code.
function shareReviewWorker(): Plugin {
  const urlModule = resolve('src/game/brigade/review-worker-url.ts')
  return {
    name: 'brigade-review-worker',
    apply: 'build',
    transform(_code, id) {
      if (id !== urlModule) return null
      const reference = this.emitFile({ type: 'chunk', id: resolve('src/game/brigade/review-worker.ts') })
      return {code: `export default import.meta.ROLLUP_FILE_URL_${reference}`, map: null}
    },
  }
}
export default defineConfig(async ({ mode }) => ({
  plugins: [shareReviewWorker(), ...(existsSync('.qa-reply.local') ? [replyPreview()] : (process.env.COMBAT_QA === '1' || existsSync('.qa-preview.local')) ? [await loadMessengerPreview()] : [])],
  define: {
    __CAMPAIGN_PREVIEW__: JSON.stringify(mode === 'campaign-preview'),
    __BUILD_INFO__: JSON.stringify(buildInfo),
  },
  resolve: {
    alias: {
      '@core': resolve(__dirname, 'src/core'),
    },
  },
  build: {
    target: 'es2022',
    outDir: 'dist',
  },
  server: {
    port: 3000,
    host: true, // exposes on local network IP (shown in terminal on startup)
    allowedHosts: ['terminal.local'],
  },
}))
