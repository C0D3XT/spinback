// The clipboard can contain thousands of URLs. Keep the selection in the
// browser and send only small groups of bare music IDs to the lookup endpoint.
export function readSelection(text) {
  const links = text.match(/(?:https?:\/\/(?:open\.spotify\.com|music\.apple\.com)\/[^\s,;"'<>]+|spotify:track:[A-Za-z0-9]{22}\b)/gi) || []
  const ids = new Set()
  let service, country
  for (const link of links) {
    const spotify = link.match(/^(?:https?:\/\/open\.spotify\.com\/(?:intl-[a-z-]+\/)?track\/|spotify:track:)([a-z0-9]{22})(?:[/?#]|$)/i)
    let id = spotify?.[1]
    if (!id) {
      const match = link.match(/^https?:\/\/music\.apple\.com\/(?:([a-z]{2})\/)?(song|album)\/(?:[^/?]+\/)?(\d{1,15})(?:[/?#]|$)/i)
      if (!match) continue
      id = match[2] === 'song' ? match[3] : new URL(link).searchParams.get('i')
      if (!/^\d{1,15}$/.test(id)) continue
      country ??= match[1]?.toLowerCase() || 'us'
    }
    const origin = spotify ? 'Spotify' : 'Apple Music'
    if (service && service !== origin) throw new Error('Use links from one music service at a time.')
    service = origin
    ids.add(id)
  }
  return { service, country, ids }
}

export function selectionFor(list) {
  const tracks = new Map(list?.tracks.map(t => [t.id, t]))
  let service = list?.service, country = list?.country
  return {
    add(selection) {
      if (!selection.ids.size) throw new Error('Copy the songs themselves, then paste their track links here.')
      if (service && service !== selection.service) throw new Error('Choose tracks from ' + service + ' for this playlist.')
      service = selection.service
      country ??= selection.country
      const before = tracks.size
      for (const id of selection.ids) if (!tracks.has(id)) tracks.set(id, { id })
      return tracks.size - before
    },
    get size() { return tracks.size },
    playlist() {
      return {
        name: list?.name || 'Pasted tracks', service, country, url: list?.url,
        total: Math.max(list?.total || 0, tracks.size), tracks: [...tracks.values()],
      }
    },
  }
}

// Game shuffled the whole selection before picking the current song. Resolve
// the actual draw and a few upcoming songs, never a fixed prefix of the list.
export async function resolveDraw(game, signal, fetcher = fetch) {
  while (game.current && !game.current.preview) {
    if (game.current.preview === null) {
      game.replaceUnavailable()
      continue
    }
    const { service, country } = game.list
    const limit = service === 'Spotify' ? 5 : 40
    const batch = [game.current]
    for (let i = game.queue.length - 1; i >= 0 && batch.length < limit; i--) {
      if (game.queue[i].preview === undefined) batch.push(game.queue[i])
    }
    const ids = batch.map(t => t.id)
    const response = await fetcher('/api/tracks', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ service, country, ids }),
      signal: AbortSignal.any([signal, AbortSignal.timeout(20000)]),
    })
    if (!response.ok) throw new Error('Unable to load song information.')
    const { tracks } = await response.json()
    signal.throwIfAborted()
    const byId = new Map(tracks.map(track => [track.id, track]))
    for (const item of batch) {
      Object.assign(item, byId.get(item.id) ?? { preview: null })
    }
  }
}
