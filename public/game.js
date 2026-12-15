export const CLIPS = [0.1, 0.5, 1, 2, 4, 8, 15]

export function normalize(value) {
  return value.toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '')
    .replace(/&/g, ' and ').replace(/[’']/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
}

function shortTitle(title) {
  return title.replace(/\s*(?:\(|\[| - )\s*(?:(?:feat\.?|ft\.?|with)\s|(?:\d{4}\s+)?(?:remaster|single version|radio edit|album version|deluxe)).*$/i, '')
}

export function accepts(answer, guess) {
  const title = normalize(answer.title)
  const simple = normalize(shortTitle(answer.title))
  const typed = normalize(guess)
  if (!typed) return answer.title.trim() === guess.trim() && !!guess.trim()
  const artist = normalize(answer.artist)
  return [title, simple].some(key => key && (typed === key || typed === key + ' ' + artist || typed === artist + ' ' + key))
}

export function suggestions(tracks, query) {
  const text = normalize(query)
  if (!text) return []
  const parts = text.split(' ')
  return tracks.map(track => {
    const title = normalize(track.title)
    const combined = title + ' ' + normalize(track.artist)
    const rank = title === text ? 0 : title.startsWith(text) ? 1 :
      title.includes(text) ? 2 : parts.every(word => combined.includes(word)) ? 3 : 4
    return { track, rank }
  }).filter(item => item.rank < 4)
    .sort((a, b) => a.rank - b.rank || a.track.title.localeCompare(b.track.title))
    .slice(0, 5).map(item => item.track)
}

export function shuffle(items) {
  const shuffled = [...items]
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]]
  }
  return shuffled
}

export class Game {
  constructor(playlist, options) {
    this.list = playlist
    this.queue = shuffle(playlist.tracks)
    this.size = Math.min(options.rounds || this.queue.length, this.queue.length)
    this.start = CLIPS.includes(options.start) ? CLIPS.indexOf(options.start) : 0
    this.results = []
    this.unavailable = 0
    this.next()
  }
  next() {
    this.stage = this.start
    this.revealed = false
    this.current = this.results.length < this.size ? this.queue.pop() : null
    this.attempts = []
  }
  replaceUnavailable() {
    if (this.revealed || !this.current) return
    this.unavailable++
    this.size = Math.min(this.size, this.results.length + this.queue.length)
    this.next()
  }
  get clip() { return CLIPS[this.stage] }
  get score() { return this.results.reduce((sum, r) => sum + r.points, 0) }
  get solved() { return this.results.filter(r => r.points > 0).length }
  get progress() { return this.results.length + (this.revealed ? 0 : 1) }
  guess(value) {
    if (this.revealed || !this.current) return
    const skip = value === null
    const correct = !skip && (typeof value === 'string'
      ? accepts(this.current, value)
      : this.current.id === value.id || normalize(this.current.title) === normalize(value.title))
    this.attempts.push(correct ? 'correct' : skip ? 'skip' : 'miss')
    if (correct || this.stage === CLIPS.length - 1) {
      this.revealed = true
      this.results.push({ track: this.current, seconds: this.clip, points: correct ? CLIPS.length - this.stage : 0 })
    } else {
      this.stage++
    }
  }
}
