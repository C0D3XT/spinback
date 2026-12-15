import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fetchPlaylist, identify, PlaylistError } from '../src/providers.js'
import { handle } from '../src/handler.js'
import { readAssets } from '../scripts/assets.mjs'

const spotify = 'https://open.spotify.com/playlist/37i9dQZF1DX4o1oenSJRJd'
const apple = 'https://music.apple.com/se/playlist/test/pl.u-abcXY'
const track = {
  title: 'Song', subtitle: 'A,\u00a0B', uri: 'spotify:track:1234567890123456789012',
  audioPreview: { url: 'https://p.scdn.co/mp3-preview/sample' },
}
function spotifyPage(trackList) {
  const entity = { type: 'playlist', name: 'Mix', trackList }
  const initial = { props: { pageProps: { state: { data: { entity } } } } }
  return new Response('<script id="__NEXT_DATA__" type="application/json">' + JSON.stringify(initial) + '</script>')
}
function applePage(ids) {
  const schema = { name: 'Tunes', track: ids.map(id => ({ url: 'https://music.apple.com/se/song/test/' + id })) }
  return new Response('<script id=schema:music-playlist type="application/ld+json">' + JSON.stringify(schema) + '</script>')
}

test('normalizes links while discarding share parameters and fragments', () => {
  assert.equal(identify(spotify.replace('.com/', '.com/intl-de/') + '/?si=test#1').url, spotify)
  assert.equal(identify('spotify:playlist:' + spotify.split('/').at(-1)).url, spotify)
  assert.equal(identify(apple.replace('https://', '') + '?l=en').url, apple)
})

test('blocks local URLs, lookalike domains, link credentials and non-playlist input before contacting a service', async () => {
  const forbidden = ['http://localhost:3000/foo', spotify.replace('spotify.com', 'spotify.com.test'),
    spotify.replace('https://', 'https://me:password@'), spotify.replace('playlist', 'album'), 'file:///etc/hosts',
    apple.replace('/playlist/', '/album/'), 'https://example.com/?url=' + apple, '', null, {}, 'x'.repeat(2049)]
  let calls = 0
  for (const input of forbidden) {
    await assert.rejects(() => fetchPlaylist(input, () => calls++), PlaylistError)
  }
  assert.equal(calls, 0)
})

test('Spotify keeps unique tracks with valid provider audio only', async () => {
  const result = await fetchPlaylist(spotify + '?si=test', async url => {
    assert.equal(url, spotify.replace('/playlist/', '/embed/playlist/'))
    return spotifyPage([track, track, { ...track, audioPreview: null },
      { ...track, uri: 'spotify:episode:1234567890123456789012' },
      { ...track, audioPreview: { url: 'https://example.org/ad.mp3' } }])
  })
  assert.equal(result.tracks.length, 1)
  assert.equal(result.tracks[0].artist, 'A, B')
  assert.equal(result.tracks[0].title, 'Song')
  assert.equal(result.service, 'Spotify')
})

test('Apple Music uses the playlist storefront, follows a canonical redirect and accepts only included song IDs', async () => {
  const results = [123, 123, 999].map(trackId => ({
    trackId, kind: 'song', artistName: 'Artist', trackName: 'Title',
    previewUrl: 'https://audio-ssl.itunes.apple.com/demo.m4a',
  }))
  const result = await fetchPlaylist(apple.replace('test/', ''), async url => {
    if (url.includes('/-/')) return Response.redirect(apple, 301)
    if (url === apple) return applePage([123, 456])
    assert.equal(url, 'https://itunes.apple.com/lookup?id=123,456&country=se')
    return Response.json({ results })
  })
  assert.deepEqual(result.tracks.map(t => t.id), ['123'])
  assert.equal(result.total, 2)
  assert.equal(result.name, 'Tunes')
})

test('redirects must stay within a supported provider and match the original playlist', async () => {
  for (const input of [apple, 'https://spotify.link/song1']) {
    let calls = 0
    await assert.rejects(() => fetchPlaylist(input, async () => {
      calls++
      return Response.redirect('https://example.org/test', 302)
    }), PlaylistError)
    assert.equal(calls, 1)
  }
})

test('distinguishes empty, private, missing and temporarily unavailable playlists', async () => {
  await assert.rejects(() => fetchPlaylist(spotify, async () => spotifyPage([])), { status: 422 })
  await assert.rejects(() => fetchPlaylist(spotify, async () => new Response('private')), { status: 404 })
  await assert.rejects(() => fetchPlaylist(apple, async () => new Response(null, { status: 404 })), { status: 404 })
  await assert.rejects(() => fetchPlaylist(apple, async () => new Response(null, { status: 429 })), { status: 503 })
})

test('serves application files with the correct MIME types and keeps source files private', async () => {
  const assets = await readAssets()
  const get = path => handle(new Request('https://test.invalid' + path), assets)
  const response = await get('/')
  assert.match(response.headers.get('content-type'), /text\/html/)
  const html = await response.text()
  for (const [, path] of html.matchAll(/(?:src|href)="(\/[^"]+)"/g)) {
    assert.equal((await get(path)).status, 200, path)
  }
  assert.match((await get('/app.js')).headers.get('content-type'), /javascript/)
  assert.equal((await get('/.git/config')).status, 404)
  assert.equal((await get('/src/providers.js')).status, 404)
  assert.equal((await get('/api/playlist')).status, 405)
})

test('playlist endpoint validates size, type and content, then returns songs as JSON', async () => {
  function post(body, type = 'application/json') {
    const req = new Request('https://test.invalid/api/playlist', { method: 'POST', headers: { 'Content-Type': type }, body })
    return handle(req, {}, async () => spotifyPage([track]))
  }
  assert.equal((await post('{}', 'text/plain')).status, 415)
  assert.equal((await post('{')).status, 400)
  assert.equal((await post('x'.repeat(9000))).status, 413)
  const response = await post(JSON.stringify({ url: spotify }))
  assert.equal(response.status, 200)
  assert.equal((await response.json()).tracks[0].title, 'Song')
})
