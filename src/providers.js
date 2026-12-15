// Only contact fixed public catalog endpoints. User-supplied URLs never become
// fetch targets. Query strings on share links are discarded on purpose.
export class PlaylistError extends Error {
  constructor(message, status = 400) {
    super(message)
    this.status = status
  }
}

const badLink = 'Paste a public Spotify or Apple Music playlist link.'
const unavailable = 'We couldn’t open that playlist. Check that the link works without signing in.'
const noTracks = 'No songs with playable previews were found. Try a different public playlist.'
const temporarilyDown = 'The music service isn’t responding right now. Try again in a moment.'

export function identify(value) {
  if (typeof value !== 'string' || value.length > 2048) throw new PlaylistError(badLink)
  let input = value.trim()
  const uri = input.match(/^spotify:playlist:([A-Za-z0-9]{22})$/)
  if (uri) input = 'https://open.spotify.com/playlist/' + uri[1]
  if (!input.includes('://')) input = 'https://' + input
  let url
  try { url = new URL(input) } catch { throw new PlaylistError(badLink) }
  if (!['https:', 'http:'].includes(url.protocol) || url.port || url.username || url.password) {
    throw new PlaylistError(badLink)
  }

  if (/^(spotify\.link|spoti\.fi)$/.test(url.hostname) && /^\/[a-zA-Z0-9_-]{3,70}\/?$/.test(url.pathname)) {
    return { service: 'Short link', url: 'https://' + url.hostname + url.pathname }
  }
  if (url.hostname === 'open.spotify.com') {
    const id = url.pathname.match(/^\/(?:intl-[a-zA-Z-]+\/)?(?:embed\/|user\/[^/]+\/)?playlist\/([a-zA-Z0-9]{22})\/?$/)?.[1]
    if (!id) throw new PlaylistError('Use a Spotify playlist link, such as open.spotify.com/playlist/…')
    return { service: 'Spotify', id, url: 'https://open.spotify.com/playlist/' + id }
  }
  if (url.hostname === 'music.apple.com') {
    const match = url.pathname.match(/^\/(?:([a-z]{2})\/)?playlist\/(?:([^/]+)\/)?(pl\.[a-z0-9._-]{5,120})\/?$/i)
    if (!match) throw new PlaylistError('Use an Apple Music playlist link from Share → Copy Link.')
    const [, region = 'us', slug = '-', id] = match
    const country = region.toLowerCase()
    return { service: 'Apple Music', country, id, url: 'https://music.apple.com/' + country + '/playlist/' + slug + '/' + id }
  }
  throw new PlaylistError(badLink)
}

function jsonBlock(html, id) {
  // Extract the public player's data without running any third-party script.
  const key = new RegExp('<script\\b[^>]*?\\bid=["\']?' + id + '(?=["\'\\s>])[^>]*>', 'i').exec(html)
  if (!key) return null
  const start = key.index + key[0].length
  const end = html.indexOf('</script>', start)
  if (end < 0) return null
  try { return JSON.parse(html.slice(start, end)) } catch { return null }
}

function label(value) {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, 400) : ''
}

function allowedPreview(value, service) {
  try {
    const url = new URL(value)
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return false
    return service === 'Spotify'
      ? url.hostname === 'p.scdn.co' && url.pathname.startsWith('/mp3-preview/')
      : /^(?:audio-ssl|audio|a[0-9]+)\.itunes\.apple\.com$/.test(url.hostname) ||
          url.hostname.endsWith('.mzstatic.com')
  } catch { return false }
}

function playlist(source, name, tracks, total) {
  const unique = new Map()
  for (const track of tracks) {
    if (track?.title && track.artist && allowedPreview(track.preview, source.service)) {
      unique.set(track.id, track)
    }
  }
  if (!unique.size) throw new PlaylistError(noTracks, 422)
  return {
    service: source.service, name: label(name) || 'My playlist', url: source.url,
    total, tracks: [...unique.values()],
  }
}

export function parseSpotify(html, source) {
  const data = jsonBlock(html, '__NEXT_DATA__')
  const entity = data?.props?.pageProps?.state?.data?.entity
  if (entity?.type !== 'playlist' || !Array.isArray(entity.trackList)) throw new PlaylistError(unavailable, 404)
  const tracks = entity.trackList.map(item => {
    const id = item?.uri?.match(/^spotify:track:([a-zA-Z0-9]{22})$/)?.[1]
    if (!id) return null
    return {
      id, title: label(item.title), artist: label(item.subtitle),
      preview: item.audioPreview?.url, url: 'https://open.spotify.com/track/' + id,
    }
  })
  return playlist(source, entity.name || entity.title, tracks, tracks.length)
}

export function parseApple(html) {
  const schema = jsonBlock(html, 'schema:music-playlist')
  const data = jsonBlock(html, 'serialized-server-data')
  const sections = data?.data?.[0]?.data?.sections || []
  const header = sections.find(s => s.itemKind === 'containerDetailHeaderLockup')
  const items = sections.filter(s => s.itemKind === 'trackLockup').flatMap(s => s.items)
  if (!schema && !items.length) throw new PlaylistError(unavailable, 404)
  // Prefer the larger set. Some storefronts only include part of the list in
  // structured data, while others don't render the server-side track section.
  const serverIds = items.map(t => t?.contentDescriptor?.identifiers?.storeAdamID)
  const schemaIds = (schema?.track ?? []).map(t => t.url?.match(/(?:\/|[?&]i=)(\d+)(?:[?&#]|$)/)?.[1])
  const ids = [...new Set([...serverIds, ...schemaIds].filter(id => /^\d{1,15}$/.test(id)).map(String))]
  if (!ids.length) throw new PlaylistError(noTracks, 422)
  return { name: schema?.name || header?.items?.[0]?.title, ids, total: Number(schema?.numTracks) || ids.length }
}

async function request(url, fetcher, allowRedirect = false) {
  let response
  try {
    response = await fetcher(url, {
      signal: AbortSignal.timeout(10000), redirect: 'manual',
      headers: { Accept: 'text/html, application/json', 'Accept-Language': 'en-US,en;q=0.8' },
    })
  } catch {
    throw new PlaylistError(temporarilyDown, 503)
  }
  if (allowRedirect && response.status >= 300 && response.status < 400 && response.headers.has('location')) {
    return response
  }
  if (!response.ok) {
    if (response.status === 429 || response.status >= 500) throw new PlaylistError(temporarilyDown, 503)
    throw new PlaylistError(unavailable, 404)
  }
  return response
}

async function appleCatalog(source, page, fetcher) {
  const { name, ids, total } = parseApple(page)
  const batches = []
  // Bound catalog calls per request, including in an edge-worker environment.
  for (let n = 0; n < Math.min(ids.length, 400); n += 40) batches.push(ids.slice(n, n + 40))
  const tracks = []
  let failed = false
  for (let n = 0; n < batches.length; n += 4) {
    await Promise.all(batches.slice(n, n + 4).map(async batch => {
      const url = 'https://itunes.apple.com/lookup?id=' + batch.join(',') + '&country=' + source.country
      try {
        const response = await request(url, fetcher)
        const { results } = await response.json()
        for (const item of results) {
          const id = String(item.trackId)
          if (item.kind !== 'song' || !batch.includes(id)) continue
          tracks.push({
            id, title: label(item.trackName), artist: label(item.artistName),
            preview: item.previewUrl, url: 'https://music.apple.com/' + source.country + '/song/' + id,
          })
        }
      } catch {
        // Keep playable results if just one batch was unavailable.
        failed = true
      }
    }))
  }
  if (!tracks.length && failed) throw new PlaylistError(temporarilyDown, 503)
  return playlist(source, name, tracks, total)
}

export async function fetchPlaylist(value, fetcher = fetch) {
  let source = identify(value)
  if (source.service === 'Short link') {
    const short = await request(source.url, fetcher, true)
    try {
      source = identify(short.headers.get('location'))
      if (source.service !== 'Spotify') throw new PlaylistError()
    } catch {
      throw new PlaylistError('Open this link in a browser and copy the full open.spotify.com playlist address.')
    }
  }
  if (source.service === 'Spotify') {
    const url = 'https://open.spotify.com/embed/playlist/' + source.id
    return parseSpotify(await (await request(url, fetcher)).text(), source)
  }
  let response = await request(source.url, fetcher, true)
  if (!response.ok) {
    const redirected = identify(new URL(response.headers.get('location'), source.url).href)
    if (redirected.service !== 'Apple Music' || redirected.id !== source.id) throw new PlaylistError(unavailable, 404)
    source = redirected
    response = await request(source.url, fetcher)
  }
  return appleCatalog(source, await response.text(), fetcher)
}
