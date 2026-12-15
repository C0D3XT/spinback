import { readSelection, selectionFor } from './catalog.js'

const $ = id => document.getElementById(id)
const count = n => n.toLocaleString() + (n === 1 ? ' track' : ' tracks')

export function trackImporter(onStart) {
  let base, selection

  function status(text = '', invalid = false) {
    $('importStatus').textContent = text
    $('importStatus').classList.toggle('invalid', invalid)
    const size = selection.size
    $('resetTracks').disabled = !size && !$('trackText').value
    $('startTracks').disabled = !size
    $('startTracks').textContent = (size === base?.tracks.length ? 'Play with ' : 'Start game · ') + count(size)
  }

  function reset() {
    selection = selectionFor(base)
    guide(base?.service)
    $('trackText').value = ''
    status()
  }

  function guide(service) {
    $('spotifyGuide').hidden = service === 'Apple Music'
    $('appleGuide').hidden = service !== 'Apple Music'
  }

  function add(incoming) {
    try {
      const added = selection.add(incoming)
      guide(incoming.service)
      $('trackText').value = ''
      const result = added ? count(added) + ' added' : 'Already included'
      const total = base && selection.size < base.total ? ' of ' + base.total.toLocaleString() : ''
      status(result + ' · ' + selection.size.toLocaleString() + total + ' selected')
    } catch (e) { status(e.message, true) }
  }

  function paste(text) {
    try { add(readSelection(text)) }
    catch (e) { status(e.message, true) }
  }

  function open(list = null) {
    base = list
    reset()
    $('openSource').hidden = !list
    $('trackImportTitle').textContent = list ? 'Add the rest' : 'Full track list'
    if (list) {
      const provided = list.listed.toLocaleString()
      const amount = list.unknownTotal ? provided : provided + ' of ' + list.total.toLocaleString()
      $('importInfo').textContent = list.service + ' shared ' + amount + ' tracks from “' + list.name +
        '”. Paste the full selection to include the rest, or play with the available songs.'
      $('openSource').href = list.url
      $('openSource').textContent = 'Open playlist in ' + list.service
    } else {
      $('importInfo').textContent = 'Copy songs from your playlist and paste their Spotify or Apple Music track links below.'
    }
    $('trackImport').showModal()
  }

  // Read before the one-line URL input strips newlines or truncates a paste.
  function intercept(text) {
    try {
      const incoming = readSelection(text)
      if (!incoming.ids.size) return false
      open()
      add(incoming)
    } catch (e) {
      if (!$('trackImport').open) open()
      status(e.message, true)
    }
    return true
  }
  $('url').onpaste = event => {
    if (intercept(event.clipboardData?.getData('text/plain') || '')) event.preventDefault()
  }
  $('trackText').onpaste = event => {
    const text = event.clipboardData?.getData('text/plain')
    if (!text) return
    event.preventDefault()
    paste(text)
  }
  $('trackText').oninput = () => {
    if ($('trackText').value.trim()) paste($('trackText').value)
    else status()
  }
  $('pasteTracks').onclick = async () => {
    const current = selection
    try {
      const text = await navigator.clipboard.readText()
      if (selection === current) paste(text)
    }
    catch {
      if (selection !== current) return
      status('Paste directly in the box above.', true)
      $('trackText').focus()
    }
  }
  $('importTracks').onclick = () => open()
  $('resetTracks').onclick = reset
  $('startTracks').onclick = () => {
    if (!selection.size) return
    const list = selection.playlist()
    $('trackImport').close()
    onStart(list)
  }
  $('trackImport').onclose = () => {
    if ($('trackImport').open) return
    base = selection = null
    $('trackText').value = ''
  }
  return { open, intercept }
}
