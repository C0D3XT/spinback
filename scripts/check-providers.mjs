import { readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
import { handle } from '../src/handler.js'
import { fetchTracks } from '../src/providers.js'

const html = await readFile('public/index.html', 'utf8')
const urls = [...html.matchAll(/data-link="([^"]+)"/g)].map(match => match[1])
assert.equal(urls.length, 3)
for (const url of urls) {
  const request = new Request('https://spinback.test/api/playlist', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url }),
  })
  const response = await handle(request, {})
  const playlist = await response.json()
  assert.equal(response.status, 200, playlist.error)
  assert.ok(playlist.tracks?.length > 0)
  const first = playlist.tracks[0]
  const lookup = await fetchTracks({ service: playlist.service, country: playlist.country, ids: [first.id] })
  assert.equal(lookup.tracks[0]?.id, first.id)
  const audio = await fetch(lookup.tracks[0].preview, {
    headers: { Origin: 'https://spinback.test' },
    signal: AbortSignal.timeout(15000),
  })
  assert.ok(audio.ok)
  assert.match(audio.headers.get('content-type'), /audio\//)
  const bytes = await audio.arrayBuffer()
  assert.ok(bytes.byteLength > 1024)
  console.log(playlist.service, '—', playlist.name, '—', playlist.tracks.length, 'of', playlist.total, 'listed tracks, first preview', bytes.byteLength, 'bytes')
}
