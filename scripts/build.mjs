import { mkdir, readFile, writeFile, copyFile } from 'node:fs/promises'
import { readAssets } from './assets.mjs'

// The worker is a self-contained ES module. Keep the sources readable and
// serve the small set of static files without a storage or CDN dependency.
const [assets, providers, handler] = await Promise.all([
  readAssets(), readFile('src/providers.js', 'utf8'), readFile('src/handler.js', 'utf8'),
])
const source = [
  providers.replace(/^export /gm, ''),
  handler.replace(/^import .* from '\.\/providers\.js'\s*/, '').replace(/^export /gm, ''),
  'const assets = ' + JSON.stringify(assets),
  'export default { fetch(request) { return handle(request, assets) } }',
].join('\n\n')
await mkdir('dist/server', { recursive: true })
await mkdir('dist/.openai', { recursive: true })
await copyFile('.openai/hosting.json', 'dist/.openai/hosting.json')
await writeFile('dist/server/index.js', source)
const { default: worker } = await import('../dist/server/index.js')
const page = await worker.fetch(new Request('https://spinback.test/'))
if (!page.ok || !(await page.text()).includes('Spinback')) throw new Error('Invalid worker build')
console.log('Built and checked dist/server/index.js (' + Math.round(source.length / 1024) + ' KiB)')
