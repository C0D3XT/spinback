# Website Link

https://spinback.luckydrum8192.chatgpt.site/

# Spinback

A browser game for guessing songs from a Spotify or Apple Music playlist. Paste a **public playlist link** or choose one of the sample playlists to start. Players need a browser and an internet connection. There’s no app to install, streaming account to connect, or playlist file to upload.

## Long playlists

Spinback shuffles the entire selection before drawing the first song. There is no fixed playlist length in the game. A short game can start with the last track in a very large playlist.

- **Spotify** often exposes just the first 100 songs through a public playlist link. When Spinback detects this, it shows the available count and offers to add the rest. On a computer, open the playlist in Spotify, click one song, select all with **Ctrl+A** and copy with **Ctrl+C**. On a Mac use **⌘A** and **⌘C**. Paste the copied tracks into Spinback. You can also choose **Paste a full track list** from the start screen.
- **Apple Music** uses every song ID supplied by the public page. If the page omits songs, you can paste additional Apple Music song links. Album links that identify a song with the `i` parameter also work.
- Paste one selection or several batches from the same service. Spinback counts each track ID once and skips songs without usable previews. Check the selection count before starting. Use **Settings → Songs per game → All** to play the whole selection, or choose a custom number.

The browser keeps the full list in memory and loads missing metadata and previews in small groups as needed. Suggestions search the titles and artists loaded so far. A service may limit what it shares, and very large selections depend on the browser’s available memory.

## How to play

1. Pick a playlist. Spinback shuffles the available songs without repeats.
2. Tap the record or press Space to play a short clip. Replay it as many times as you want.
3. Enter the song title or search by title or artist and select a match. Arrow keys and Enter also work.
4. Every skip or wrong guess unlocks a longer clip. A correct answer earns points based on the length of the clip.
5. The final screen lists every song with a link back to its streaming service.

| Clip length | 0.1s | 0.5s | 1s | 2s | 4s | 8s | 15s |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Points | 7 | 6 | 5 | 4 | 3 | 2 | 1 |

A game defaults to ten songs, or fewer if the playlist is shorter. Settings let you change the starting clip, volume, suggestions and number of songs. Finished-game stats and settings stay in local browser storage.

## Running a server

These steps are for maintainers. Use Node.js 24 LTS. No package installation, database, build step or API key is required to run the Node version.

```sh
npm start
```

Open [localhost on port 3000](http://localhost:3000). Set `PORT` or `HOST` to change the listener. Restart the server after changing the static assets.

Deploy to a Node web host using `npm start` as the start command, with HTTPS for clipboard access. The playlist endpoint needs server-side outbound HTTPS, so static hosting alone, including GitHub Pages, cannot serve the full game.

For an edge runtime, `npm run build` creates a standalone Worker ES module at `dist/server/index.js`. It includes the static files and exports a Fetch handler. The `.openai/hosting.json` manifest identifies the associated ChatGPT Site. A fork should use its own Site ID when publishing with Sites.

## Verification

- `npm test` runs offline tests for game rules, answer matching, provider parsing, URL restrictions and HTTP responses.
- `npm run test:live` loads each example playlist from the providers and checks the first audio preview. It requires internet access.
- `npm run build` builds the Worker and checks its response to a request for the start screen.

## Music sources and limits

- Spotify playlist links use the public embed and the song count on the public page. Individual Spotify tracks use their public embeds. Apple Music song IDs are looked up in the matching storefront. Availability and the format of these public pages can change.
- Private playlist links, local files, podcasts, unavailable tracks and songs without previews are unsupported. Some short links need to be opened first to obtain the full playlist URL. Use **Share** and **Copy Link** in the music service.
- The server sends only validated requests to supported music services. It discards share tracking parameters and never stores playlists or audio. The browser requests previews directly from the provider. Clip timing uses Web Audio with a native audio fallback. A preview shorter than the selected clip plays to its end.
- This is an independent game. Audio and catalog data remain with the providers and their rights holders. Review current streaming service terms and music rights before public distribution.

## Files

- `public/` holds the game interface, original illustrations, clip player, and game logic.
- `src/` contains the playlist importers and shared HTTP handler.
- `scripts/` includes the Node server, Worker build, and live provider checks.
- `test/` contains the automated test suite.

DM Sans and Outfit are bundled for local serving under their respective SIL Open Font Licenses in `public/fonts/`.
