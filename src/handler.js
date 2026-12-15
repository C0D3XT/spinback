import { fetchPlaylist, fetchTracks, PlaylistError } from './providers.js'

const headers = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Content-Security-Policy': [
    "default-src 'self'", "base-uri 'none'", "object-src 'none'", "form-action 'self'",
    "connect-src 'self' https://p.scdn.co https://*.itunes.apple.com https://*.mzstatic.com",
    "media-src 'self' https://p.scdn.co https://*.itunes.apple.com https://*.mzstatic.com",
  ].join('; '),
}

function json(data, status = 200) {
  return Response.json(data, { status, headers: { ...headers, 'Cache-Control': 'no-store' } })
}

// Keep the runtime independent of the host. Node and the edge worker use
// exactly the same Request -> Response code, including playlist validation.
export async function handle(request, assets, fetcher = fetch) {
  const { pathname } = new URL(request.url)
  if (pathname === '/api/playlist' || pathname === '/api/tracks') {
    if (request.method !== 'POST') return json({ error: 'Use POST with a playlist URL.' }, 405)
    if (!request.headers.get('content-type')?.toLowerCase().startsWith('application/json')) {
      return json({ error: 'Expected JSON.' }, 415)
    }
    if (Number(request.headers.get('content-length')) > 8192) return json({ error: 'Link too long.' }, 413)
    let input
    try {
      const reader = request.body.getReader()
      const decoder = new TextDecoder()
      let text = ''
      while (true) {
        const { value, done } = await reader.read()
        if (done) break
        text += decoder.decode(value, { stream: true })
        if (text.length > 8192) {
          reader.cancel()
          return json({ error: 'Link too long.' }, 413)
        }
      }
      input = JSON.parse(text + decoder.decode())
    } catch {
      return json({ error: 'Enter a playlist link.' }, 400)
    }
    try {
      if (pathname === '/api/tracks') return json(await fetchTracks(input, fetcher))
      return json(await fetchPlaylist(input?.url, fetcher))
    } catch (e) {
      return e instanceof PlaylistError ? json({ error: e.message }, e.status)
        : json({ error: 'Couldn’t read this playlist. Please try again later.' }, 502)
    }
  }
  if (!['GET', 'HEAD'].includes(request.method)) return new Response(null, { status: 405 })
  const file = pathname === '/' ? '/index.html' : pathname
  if (!Object.hasOwn(assets, file)) return new Response('Not found', { status: 404, headers })
  const { mime, base64 } = assets[file]
  const bytes = request.method === 'HEAD' ? null : Uint8Array.from(atob(base64), ch => ch.charCodeAt(0))
  return new Response(bytes, { headers: {
    ...headers, 'Content-Type': mime,
    'Cache-Control': /\.(woff2|webp|svg)$/.test(file) ? 'public, max-age=86400' : 'no-cache',
  } })
}
