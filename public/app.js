import { Game, CLIPS, suggestions } from './game.js'
import { ClipPlayer } from './audio.js'
import { resolveDraw } from './catalog.js'
import { trackImporter } from './track-import.js'

const $ = id => document.getElementById(id)
const all = selector => [...document.querySelectorAll(selector)]
const icon = (el, name) => el.querySelector('use').setAttribute('href', '#' + name)
const label = (el, text) => { el.querySelector('span').textContent = text }
const songCount = n => n + (n === 1 ? ' song' : ' songs')

function read(key) {
  try { return JSON.parse(localStorage.getItem('spinback.' + key)) || {} }
  catch { return {} }
}
function save(key, data) {
  try { localStorage.setItem('spinback.' + key, JSON.stringify(data)) }
  catch { /* A session still works with browser storage disabled. */ }
}

const prefs = read('settings')
const settings = {
  rounds: Number.isSafeInteger(prefs.rounds) && prefs.rounds >= 0 ? prefs.rounds : 10,
  start: CLIPS.includes(prefs.start) ? prefs.start : 0.1,
  suggest: prefs.suggest !== false,
  volume: Number.isFinite(prefs.volume) ? Math.min(1, Math.max(0, prefs.volume)) : 0.6,
}
const stats = { games: 0, solved: 0, songs: 0, ...read('stats') }
const player = new ClipPlayer(settings.volume, showPlayback, replaceTrack)
const tracks = trackImporter(start)
let lookup, recapPosition, failedAudio
let game, importing = false, choices = [], highlight = -1, heard = false

function show(id) {
  for (const section of all('main > section')) section.hidden = section.id !== id
  window.scrollTo(0, 0)
}

function openDialog(id) {
  player.stop()
  if (id === 'stats') {
    $('completed').textContent = stats.games
    $('correct').textContent = stats.solved
    $('accuracy').textContent = (stats.songs ? Math.round(stats.solved / stats.songs * 100) : 0) + '%'
    $('statNote').textContent = stats.games
      ? 'Based on ' + songCount(stats.songs) + ' from games finished in this browser.'
      : 'Finish a game to see your stats here. They’re saved in this browser.'
  }
  $(id).showModal()
}
for (const button of all('[data-open]')) button.onclick = () => openDialog(button.dataset.open)
for (const button of all('[data-dismiss]')) button.onclick = () => button.closest('dialog').close()
for (const dialog of all('dialog')) {
  dialog.onclick = event => {
    if (event.target !== dialog) return
    const box = dialog.getBoundingClientRect()
    if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) dialog.close()
  }
}
$('volume').value = Math.round(settings.volume * 100)
$('level').textContent = $('volume').value + '%'
$('volume').oninput = event => {
  settings.volume = Number(event.target.value) / 100
  $('level').textContent = event.target.value + '%'
  player.setVolume(settings.volume)
  save('settings', settings)
}
$('suggest').checked = settings.suggest
$('suggest').onchange = event => {
  settings.suggest = event.target.checked
  save('settings', settings)
}
$('maxPoints').textContent = CLIPS.length
for (const seconds of CLIPS) {
  const option = document.createElement('label')
  const input = document.createElement('input')
  input.type = 'radio'
  input.name = 'start'
  input.value = seconds
  const duration = document.createElement('span')
  duration.textContent = seconds + 's'
  option.append(input, duration)
  $('clipOptions').append(option)
}
for (const radio of all('input[type="radio"]')) {
  radio.checked = settings[radio.name] === Number(radio.value)
  radio.onchange = () => {
    if (radio.name === 'rounds') $('customRounds').value = ''
    settings[radio.name] = Number(radio.value)
    save('settings', settings)
  }
}

if (![0, 5, 10, 20].includes(settings.rounds)) $('customRounds').value = settings.rounds
$('customRounds').oninput = event => {
  const count = event.target.valueAsNumber
  if (!Number.isSafeInteger(count) || count < 1) return
  for (const radio of all('input[name="rounds"]')) radio.checked = false
  settings.rounds = count
  save('settings', settings)
}
$('customRounds').onchange = event => {
  if (!Number.isSafeInteger(event.target.valueAsNumber) || !event.target.validity.valid) {
    event.target.value = document.querySelector('input[name="rounds"]:checked') ? '' : settings.rounds
  }
}

function home() {
  lookup?.abort()
  player.clear()
  game = null
  show('landing')
  $('url').focus({ preventScroll: true })
}
$('exit').onclick = () => openDialog('leave')
$('confirmExit').onclick = () => { $('leave').close(); home() }
$('home').onclick = event => {
  event.preventDefault()
  if (!$('playing').hidden) openDialog('leave')
  else if (!importing) home()
}
$('changeList').onclick = home

function error(message = '') {
  $('error').textContent = message
  $('error').hidden = !message
}
function updateUrl() {
  const full = !!$('url').value
  icon($('paste'), full ? 'cross' : 'clipboard')
  label($('paste'), full ? 'Clear' : 'Paste')
  $('paste').setAttribute('aria-label', full ? 'Clear playlist link' : 'Paste from clipboard')
  error()
}
$('url').oninput = updateUrl
updateUrl()
$('paste').onclick = async () => {
  if ($('url').value) {
    $('url').value = ''
    updateUrl()
  } else {
    try {
      const value = (await navigator.clipboard.readText()).trim()
      if (importing) return
      if (!value) throw new Error('Empty clipboard')
      if (tracks.intercept(value)) return
      $('url').value = value
      updateUrl()
    } catch {
      error('Paste your link directly in the field. On a phone, press and hold, then tap Paste.')
    }
  }
  $('url').focus()
}
function busy(value) {
  importing = value
  for (const el of all('#import button, #url, #importTracks, .samples button')) el.disabled = value
  $('start').classList.toggle('loading', value)
  label($('start'), value ? 'Loading playlist…' : 'Start game')
  $('import').setAttribute('aria-busy', String(value))
}
async function loadPlaylist(url) {
  if (importing || tracks.intercept(url)) return
  if (!url.trim()) {
    error('Paste a playlist link or choose a playlist below.')
    $('url').focus()
    return
  }
  player.unlock()
  error()
  busy(true)
  try {
    const response = await fetch('/api/playlist', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url }), signal: AbortSignal.timeout(35000),
    })
    const data = await response.json()
    if (!response.ok || !data.tracks?.length) {
      error(data.error || 'No playable songs were found. Try a different playlist.')
      return
    }
    if (data.partial) tracks.open(data)
    else start(data)
  } catch {
    error('Couldn’t load that playlist. Check your connection and try again.')
  } finally { busy(false) }
}
$('import').onsubmit = event => { event.preventDefault(); loadPlaylist($('url').value) }
for (const button of all('.samples button')) button.onclick = () => loadPlaylist(button.dataset.link)

function start(playlist) {
  player.unlock()
  game = new Game(playlist, settings)
  failedAudio = 0
  if (playlist.url) $('listLink').href = playlist.url
  else $('listLink').removeAttribute('href')
  $('listName').textContent = playlist.name
  icon($('listLink'), playlist.service === 'Spotify' ? 'spotify' : 'apple')
  const count = playlist.tracks.length
  const pending = playlist.tracks.some(t => !t.preview)
  const amount = count.toLocaleString() + (playlist.total > count ? ' of ' + playlist.total.toLocaleString() : '')
  $('trackCount').textContent = amount + (pending ? ' selected' : ' playable') +
    (count === 1 && playlist.total === 1 ? ' song' : ' songs')
  show('playing')
  prepareTrack()
}

function showScore() {
  $('trackNumber').textContent = 'Song ' + game.progress + ' of ' + game.size
  $('points').textContent = game.score + (game.score === 1 ? ' point' : ' points')
}
async function prepareTrack() {
  lookup?.abort()
  if (!game.current) return finish()
  $('retryTrack').hidden = true
  player.clear()
  $('guessing').hidden = false
  $('reveal').hidden = true
  $('feedback').textContent = ''
  heard = false
  showScore()
  resetGuess()
  showPlayback()
  if (!game.current.preview) {
    const controller = lookup = new AbortController()
    try {
      await resolveDraw(game, controller.signal)
    } catch {
      if (controller.signal.aborted) return
      $('listenLabel').textContent = 'Song unavailable'
      $('listen').classList.remove('loading')
      $('feedback').textContent = 'The music service didn’t respond. Your place is saved for this game.'
      $('retryTrack').hidden = false
      return
    }
    if (controller.signal.aborted) return
    if (!game.current) {
      if (game.results.length) return finish()
      home()
      error('No playable previews were found for these tracks.')
      return
    }
    showScore()
  }
  player.load(game.current.preview)
}
$('retryTrack').onclick = prepareTrack

function replaceTrack() {
  if (!game || game.revealed) return
  // Avoid making a player wait through a whole playlist if the CDN is down.
  if (++failedAudio >= 3) {
    $('listenLabel').textContent = 'Couldn’t play the next clip'
    $('feedback').textContent = 'Check your connection, then retry to continue.'
    $('retryTrack').hidden = false
    return
  }
  game.replaceUnavailable()
  if (!game.current && !game.results.length) {
    home()
    error('These previews couldn’t play in this browser. Try a different playlist.')
    return
  }
  prepareTrack()
  if (game.current) $('feedback').textContent = 'Skipped an unavailable preview. Your score is unchanged.'
}

function showPlayback() {
  if (!game?.current) return
  if (player.ready) failedAudio = 0
  const playing = player.playing
  $('deck').classList.toggle('active', playing)
  $('listen').disabled = !player.ready
  $('listen').classList.toggle('loading', !player.ready)
  icon($('listen'), playing ? 'stop' : 'play')
  const action = playing ? 'Stop' : heard ? 'Replay' : 'Play'
  const time = game.revealed ? 15 : game.clip
  const caption = player.ready ? action + ' ' + time + 's clip' : 'Loading clip…'
  $('listen').setAttribute('aria-label', caption)
  $('listenLabel').textContent = caption
  $('guess').disabled = $('submitGuess').disabled = !player.ready
}
function listen() {
  if (!game?.current || !player.ready) return
  if (player.playing) return player.stop()
  heard = true
  player.play(game.revealed ? 15 : game.clip)
}
$('listen').onclick = listen
document.addEventListener('keydown', event => {
  if (event.code === 'Space' && !event.repeat && !$('playing').hidden &&
      !document.querySelector('dialog[open]') && !event.target.closest('button, a, input')) {
    event.preventDefault()
    listen()
  }
})
document.addEventListener('visibilitychange', () => { if (document.hidden) player.stop() })

function closeChoices() {
  $('choices').hidden = true
  $('choices').replaceChildren()
  $('guess').setAttribute('aria-expanded', 'false')
  $('guess').removeAttribute('aria-activedescendant')
  choices = []
  highlight = -1
}
function updateAction() {
  const hasText = !!$('guess').value.trim()
  label($('submitGuess'), hasText ? 'Guess' : 'Skip')
  icon($('submitGuess'), hasText ? 'check' : 'skip')
  $('skipGuess').hidden = !hasText
}
function renderChoices() {
  closeChoices()
  updateAction()
  if (!settings.suggest || !game?.current || game.revealed) return
  choices = suggestions(game.list.tracks, $('guess').value)
  if (!choices.length) return
  choices.forEach((track, i) => {
    const row = document.createElement('div')
    row.id = 'option-' + i
    row.className = 'option'
    row.setAttribute('role', 'option')
    row.setAttribute('aria-selected', 'false')
    const title = document.createElement('span')
    const artist = document.createElement('small')
    title.textContent = track.title
    artist.textContent = track.artist
    row.append(title, artist)
    row.onmousedown = e => e.preventDefault()
    row.onclick = () => submit(track)
    $('choices').append(row)
  })
  $('choices').hidden = false
  $('guess').setAttribute('aria-expanded', 'true')
}
$('guess').oninput = renderChoices
$('guess').onfocus = renderChoices
$('guess').onblur = () => setTimeout(() => {
  if (document.activeElement !== $('guess')) closeChoices()
}, 180)
$('guess').onkeydown = event => {
  if (event.key === 'Escape') return closeChoices()
  if (!['ArrowDown', 'ArrowUp'].includes(event.key)) return
  if (!choices.length) renderChoices()
  if (!choices.length) return
  event.preventDefault()
  const step = event.key === 'ArrowDown' ? 1 : -1
  highlight = highlight < 0 ? (step === 1 ? 0 : choices.length - 1) :
    (highlight + step + choices.length) % choices.length
  Array.from($('choices').children).forEach((el, i) => el.setAttribute('aria-selected', String(i === highlight)))
  const active = $('option-' + highlight)
  $('guess').setAttribute('aria-activedescendant', active.id)
  active.scrollIntoView({ block: 'nearest' })
}
function resetGuess() {
  closeChoices()
  $('guess').value = ''
  updateAction()
  $('segments').replaceChildren(...CLIPS.map((clip, i) => {
    const el = document.createElement('span')
    const state = i === game.stage ? 'current' : i < game.start ? 'disabled' : game.attempts[i - game.start]
    el.textContent = clip + 's'
    el.className = 'segment ' + (state || '')
    if (i === game.stage) el.setAttribute('aria-current', 'step')
    return el
  }))
}
$('skipGuess').onclick = () => submit(null)
$('guessForm').onsubmit = event => {
  event.preventDefault()
  submit(choices[highlight] ?? ($('guess').value.trim() || null))
}

function submit(value) {
  if (!game?.current || game.revealed || !player.ready) return
  player.stop()
  game.guess(value)
  heard = false
  resetGuess()
  showPlayback()
  if (game.revealed) {
    $('guessing').hidden = true
    $('reveal').hidden = false
    const { points, seconds, track } = game.results.at(-1)
    $('outcome').classList.toggle('lost', !points)
    $('outcome').textContent = points
      ? 'Got it in ' + seconds + 's!  +' + points + (points === 1 ? ' point' : ' points')
      : 'The song was…'
    $('song').textContent = track.title
    $('artist').textContent = track.artist
    $('openTrack').href = track.url
    icon($('openTrack'), game.list.service === 'Spotify' ? 'spotify' : 'apple')
    label($('openTrack'), 'Open in ' + game.list.service)
    label($('next'), game.results.length === game.size ? 'See results' : 'Next song')
    showScore()
    $('next').focus({ preventScroll: true })
  } else {
    $('feedback').textContent = (value === null ? 'Skipped. ' : 'Not quite. ') + 'Try the ' + game.clip + 's clip.'
    $('listen').focus({ preventScroll: true })
  }
}
$('next').onclick = () => {
  if (!game?.revealed) return
  player.stop()
  game.next()
  prepareTrack()
}
function finish() {
  player.clear()
  stats.games++
  stats.songs += game.results.length
  stats.solved += game.solved
  save('stats', stats)
  $('resultsTitle').textContent = game.solved === game.size ? 'Perfect game!' : 'Game over'
  $('finalScore').textContent = game.solved + ' of ' + game.size + ' correct · ' + game.score +
    (game.score === 1 ? ' point' : ' points')
  $('recap').replaceChildren()
  recapPosition = 0
  showMoreResults()
  $('unavailable').hidden = !game.unavailable
  $('unavailable').textContent = 'Skipped ' + game.unavailable + ' unavailable ' + (game.unavailable === 1 ? 'preview.' : 'previews.')
  show('results')
  $('recap').scrollTop = 0
  $('resultsTitle').focus({ preventScroll: true })
}
function showMoreResults() {
  const page = game.results.slice(recapPosition, recapPosition + 50)
  $('recap').append(...page.map(result => {
    const li = document.createElement('li')
    const link = document.createElement('a')
    link.href = result.track.url
    link.target = '_blank'
    link.rel = 'noopener noreferrer'
    const title = document.createElement('b')
    title.textContent = result.track.title
    const artist = document.createElement('span')
    artist.textContent = result.track.artist
    link.append(title, artist)
    const points = document.createElement('span')
    points.className = result.points ? 'points' : 'points miss'
    points.textContent = result.points ? result.seconds + 's · +' + result.points : 'Missed'
    li.append(link, points)
    return li
  }))
  recapPosition += page.length
  $('moreResults').hidden = recapPosition >= game.results.length
}
$('moreResults').onclick = showMoreResults
$('again').onclick = () => start(game.list)
