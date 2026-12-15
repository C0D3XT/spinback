import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Game, accepts, CLIPS, suggestions } from '../public/game.js'

const tracks = [
  { id: 'a', title: 'Moonlight (feat. Raúl)', artist: 'Sol' },
  { id: 'b', title: 'Starlight', artist: 'Zoë' },
  { id: 'c', title: 'Étoiles!', artist: 'Sol' },
]
const start = (rounds = 0, start = 0.1) => new Game({ tracks }, { rounds, start })

test('tolerates case, accents, punctuation and optional credits, but rejects artist-only guesses', () => {
  assert.ok(accepts(tracks[0], 'moonlight'))
  assert.ok(accepts(tracks[2], ' ETOILES '))
  assert.ok(accepts(tracks[1], 'zoe - starlight'))
  assert.ok(!accepts(tracks[0], 'Sol'))
  assert.ok(!accepts(tracks[0], 'moon'))
  assert.ok(!accepts(tracks[2], ''))
})

test('suggestions filter by artist and title and do not list songs for an empty query', () => {
  assert.deepEqual(suggestions(tracks, 'zoe star'), [tracks[1]])
  assert.deepEqual(suggestions(tracks, ''), [])
  assert.equal(suggestions(tracks, 'sol').length, 2)
})

test('misses and skips advance through all clips, then reveal without scoring', () => {
  const game = start(1)
  for (const [i, t] of CLIPS.entries()) {
    assert.equal(game.clip, t)
    assert.equal(game.revealed, false)
    game.guess(i % 2 ? 'wrong' : null)
  }
  assert.equal(game.revealed, true)
  assert.equal(game.score, 0)
  assert.equal(game.results.length, 1)
  game.guess(game.current)
  assert.equal(game.score, 0)
  game.next()
  assert.equal(game.current, null)
})

test('the game draws only from the playlist without repeating, caps round count and scores early guesses', () => {
  const game = start(10)
  assert.equal(game.size, 3)
  const seen = new Set()
  while (game.current) {
    assert.ok(tracks.includes(game.current))
    assert.ok(!seen.has(game.current.id))
    seen.add(game.current.id)
    if (seen.size === 1) game.guess(null)
    game.guess(game.current.title)
    game.guess(game.current)
    game.next()
  }
  assert.equal(game.solved, 3)
  assert.equal(game.score, CLIPS.length * 3 - 1)
  assert.equal(game.results.length, 3)
})

test('an unavailable preview draws a replacement or shortens the game without penalizing a player', () => {
  const game = start(2, 2)
  const first = game.current
  game.replaceUnavailable()
  assert.notEqual(game.current, first)
  assert.equal(game.size, 2)
  game.guess(game.current)
  assert.equal(game.score, CLIPS.length - CLIPS.indexOf(2))
  game.next()
  game.replaceUnavailable()
  assert.equal(game.current, null)
  assert.equal(game.size, 1)
  assert.equal(game.results.length, 1)
  assert.equal(game.unavailable, 2)
})
