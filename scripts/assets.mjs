import { readdir, readFile } from 'node:fs/promises'
import { extname, join, sep } from 'node:path'

const types = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.webp': 'image/webp',
  '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8',
}
export async function readAssets() {
  const assets = {}
  for (const name of (await readdir('public', { recursive: true })).sort()) {
    const mime = types[extname(name)]
    if (!mime) continue
    const base64 = await readFile(join('public', name), 'base64')
    assets['/' + name.split(sep).join('/')] = { mime, base64 }
  }
  return assets
}
