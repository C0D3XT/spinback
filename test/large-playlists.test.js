import { test } from 'node:test'
import assert from 'node:assert/strict'
import { CLIPS, Game, suggestions } from '../public/game.js'
import { readSelection, resolveDraw, selectionFor } from '../public/catalog.js'
import { handle } from '../src/handler.js'
import { fetchPlaylist, fetchTracks, PlaylistError } from '../src/providers.js'

const sid = n => String(n).padStart(22, '0')
const spotify = 'https://open.spotify.com/playlist/' + sid(1)
const apple = 'https://music.apple.com/gb/playlist/mix/pl.u-mix123'
const sequence = n => Array.from({ length: n }, (_, i) => i + 1)
const audio = 'https://p.scdn.co/mp3-preview/sample'
const embed = entity => new Response('<script id="__NEXT_DATA__">' + JSON.stringify({
  props: { pageProps: { state: { data: { entity } } } },
}) + '</script>')

function spotifyItem(id) {
  return {
    type: 'track', title: 'Song ' + Number(id), uri: 'spotify:track:' + id,
    subtitle: 'Band', artists: [{ name: 'Band' }], audioPreview: { url: audio },
  }
}

function lookup(fetcher, requests) {
  return async (path, init) => {
    assert.equal(path, '/api/tracks')
    requests.push(JSON.parse(init.body))
    return handle(new Request('https://game.test' + path, init), {}, fetcher)
  }
}

test('Spotify count detection and full-list paste keep every unique ID and reuse existing previews', async () => {
  const page = await fetchPlaylist(spotify, async url => url === spotify
    ? new Response('<meta name="music:song_count" content="150"/>')
    : embed({ type: 'playlist', name: 'Test', trackList: sequence(100).map(n => spotifyItem(sid(n))) }))
  assert.equal(page.total, 150)
  assert.equal(page.listed, 100)
  assert.equal(page.partial, true)
  const selection = selectionFor(page)
  const pasted = sequence(150).map(n => 'https://open.spotify.com/intl-se/track/' + sid(n) + '?si=test').join('\r\n')
  assert.equal(selection.add(readSelection(pasted)), 50)
  assert.equal(selection.add(readSelection('spotify:track:' + sid(10))), 0)
  const tracks = selection.playlist().tracks
  assert.equal(tracks.length, 150)
  assert.equal(tracks[0].preview, audio)
  assert.equal(tracks.at(-1).id, sid(150))
  const game = new Game(selection.playlist(), { rounds: 0 })
  const requests = []
  const fetcher = lookup(async url => embed(spotifyItem(url.split('/').at(-1))), requests)
  const played = new Set()
  while (game.current) {
    await resolveDraw(game, new AbortController().signal, fetcher)
    assert.equal(game.current.preview, audio)
    played.add(game.current.id)
    game.guess(game.current.title)
    game.next()
  }
  assert.equal(played.size, 150)
  assert.ok(played.has(sid(150)))
  assert.equal(game.solved, 150)
  assert.equal(game.score, CLIPS.length * 150)
  assert.equal(requests.flatMap(r => r.ids).length, 50)
  assert.ok(requests.every(r => r.ids.length <= 5))
})

test('10,001 pasted links are shuffled in full even for a short game', async t => {
  const selection = selectionFor()
  const entries = sequence(10001).map(n => 'spotify:track:' + sid(n))
  assert.equal(selection.add(readSelection(entries.join('\n'))), 10001)
  // Deterministically pick the last item in the input for the very first turn.
  t.mock.method(Math, 'random', () => 0.9999999)
  const game = new Game(selection.playlist(), { rounds: 17 })
  assert.equal(game.size, 17)
  assert.equal(game.current.id, sid(10001))
  const requests = []
  const fetcher = lookup(async url => embed(spotifyItem(url.split('/').at(-1))), requests)
  await resolveDraw(game, new AbortController().signal, fetcher)
  assert.equal(game.current.title, 'Song 10001')
  assert.equal(requests.length, 1)
  assert.equal(suggestions(game.list.tracks, 'Song 10001')[0], game.current)
})

test('large Apple Music pages resolve the entire playlist in bounded batches beyond item 400', async () => {
  const total = 1243
  const schema = {
    name: 'Big Mix', numTracks: total,
    track: sequence(total).map(n => ({ url: 'https://music.apple.com/gb/song/tune/' + n })),
  }
  const page = await fetchPlaylist(apple, async url => {
    assert.equal(url, apple)
    return new Response('<script id="schema:music-playlist">' + JSON.stringify(schema) + '</script>')
  })
  assert.equal(page.tracks.length, total)
  assert.equal(page.partial, false)
  const game = new Game(page, { rounds: 0 })
  const requests = []
  const fetcher = lookup(async url => {
    const params = new URL(url).searchParams
    assert.equal(params.get('country'), 'gb')
    return Response.json({ results: params.get('id').split(',').map(trackId => ({
      kind: 'song', trackId, artistName: 'Artist', trackName: 'Song ' + trackId,
      previewUrl: 'https://audio-ssl.itunes.apple.com/demo.m4a',
    })) })
  }, requests)
  const played = new Set()
  while (game.current) {
    await resolveDraw(game, new AbortController().signal, fetcher)
    played.add(game.current.id)
    game.guess(game.current.title)
    game.next()
  }
  assert.equal(played.size, total)
  assert.equal(game.solved, total)
  assert.ok(played.has('1243'))
  assert.ok(requests.every(r => r.ids.length <= 40))
  assert.equal(requests.length, Math.ceil(total / 40))
})

test('Apple song links, album song parameters and repeat pastes use song IDs only', () => {
  const input = readSelection('https://music.apple.com/gb/song/song/4555\n' +
    'https://music.apple.com/gb/album/name/133?i=4556&l=en\nhttps://music.apple.com/gb/album/other/155\n' +
    'https://music.apple.com/gb/song/4555')
  assert.equal(input.country, 'gb')
  assert.deepEqual([...input.ids], ['4555', '4556'])
  const selection = selectionFor()
  selection.add(input)
  assert.throws(() => selection.add(readSelection('spotify:track:' + sid(4))))
  assert.equal(selection.size, 2)
})

test('missing previews are skipped, but transient failures keep the same song for retry', async () => {
  const selection = selectionFor()
  selection.add(readSelection(sequence(6).map(n => 'spotify:track:' + sid(n)).join(' ')))
  const game = new Game(selection.playlist(), { rounds: 5 })
  const initial = game.current.id
  const signal = new AbortController().signal
  await assert.rejects(() => resolveDraw(game, signal, async () => new Response(null, { status: 503 })))
  assert.equal(game.current.id, initial)
  await resolveDraw(game, signal, lookup(async url => {
    const id = url.split('/').at(-1)
    return id === initial ? new Response(null, { status: 404 }) : embed(spotifyItem(id))
  }, []))
  assert.notEqual(game.current.id, initial)
  assert.equal(game.unavailable, 1)
  assert.equal(game.size, 5)
  assert.equal(game.score, 0)
})

test('track endpoint validates service, IDs and per-request sizes before contacting any host', async () => {
  const invalid = [
    { service: 'Spotify', ids: ['../playlist/test'] },
    { service: 'Spotify', ids: sequence(6).map(sid) },
    { service: 'Spotify', ids: [] },
    { service: 'Apple Music', country: 'gb', ids: sequence(41).map(String) },
    { service: 'Apple Music', country: 'us&url=x', ids: ['1'] },
    { service: 'Apple Music', country: 'us', ids: ['https://test.invalid'] },
    { service: 'Other', ids: ['1'] },
  ]
  let requests = 0
  for (const input of invalid) {
    await assert.rejects(() => fetchTracks(input, () => requests++), PlaylistError)
  }
  assert.equal(requests, 0)
})
