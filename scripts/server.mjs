import { createServer } from 'node:http'
import { readAssets } from './assets.mjs'
import { handle } from '../src/handler.js'

const port = Number(process.env.PORT ?? 3000)
const assets = await readAssets()
const server = createServer(async (req, res) => {
  try {
    const init = { headers: req.headers, method: req.method }
    if (req.method !== 'HEAD' && req.method !== 'GET') {
      init.body = req
      init.duplex = 'half'
    }
    const response = await handle(new Request('http://localhost' + req.url, init), assets)
    res.writeHead(response.status, Object.fromEntries(response.headers))
    res.end(Buffer.from(await response.arrayBuffer()))
  } catch {
    if (!res.headersSent) res.writeHead(500)
    res.end()
  }
})
server.listen(port, process.env.HOST || '0.0.0.0', () => console.log('Spinback listening on port ' + port))
