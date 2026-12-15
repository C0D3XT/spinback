// A scheduled AudioBufferSource provides 100 ms clips even if the UI thread
// is busy. Browsers without a matching Web Audio decoder can use native audio.
export class ClipPlayer {
  constructor(volume, onChange, onFailure) {
    this.volume = volume
    this.onChange = onChange
    this.onFailure = onFailure
    this.playing = false
    this.ready = false
  }
  unlock() {
    const Context = window.AudioContext || window.webkitAudioContext
    if (!this.context && Context) {
      try {
        this.context = new Context()
        this.gain = this.context.createGain()
        this.gain.gain.value = this.volume
        this.gain.connect(this.context.destination)
      } catch { this.context = undefined }
    }
    if (this.context?.state !== 'running') this.context?.resume().catch(() => {})
  }
  setVolume(volume) {
    this.volume = volume
    if (this.gain) this.gain.gain.value = volume
    if (this.media) this.media.volume = volume
  }
  clear() {
    this.stop()
    this.controller?.abort()
    this.controller = null
    clearTimeout(this.loadTimer)
    if (this.media) {
      this.media.oncanplay = this.media.onerror = this.media.onended = null
      this.media.removeAttribute('src')
      this.media.load()
    }
    this.media = this.buffer = null
    this.ready = false
  }
  async load(url) {
    this.clear()
    const token = this.controller = new AbortController()
    const fail = () => {
      if (token !== this.controller) return
      this.clear()
      this.onFailure()
    }
    const ready = () => {
      if (token !== this.controller) return
      clearTimeout(this.loadTimer)
      this.ready = true
      this.onChange()
    }
    this.loadTimer = setTimeout(fail, 15000)
    if (this.context) {
      try {
        const response = await fetch(url, { signal: token.signal, credentials: 'omit', referrerPolicy: 'no-referrer' })
        if (!response.ok) throw new Error('Preview unavailable')
        const buffer = await this.context.decodeAudioData(await response.arrayBuffer())
        if (token !== this.controller) return
        if (buffer.duration < 1) return fail()
        this.buffer = buffer
        ready()
        return
      } catch {
        if (token !== this.controller) return
      }
    }
    const media = this.media = new Audio()
    media.preload = 'auto'
    media.oncanplay = ready
    media.onerror = fail
    media.volume = this.volume
    media.src = url
    media.load()
  }
  stop() {
    clearTimeout(this.endTimer)
    if (this.source) {
      this.source.onended = null
      this.source.stop()
      this.source.disconnect()
      this.source = null
    }
    this.media?.pause()
    if (this.playing) {
      this.playing = false
      this.onChange()
    }
  }
  async play(seconds) {
    this.unlock()
    if (!this.ready || this.playing) return
    this.playing = true
    this.onChange()
    if (this.buffer) {
      const ctx = this.context
      const source = this.source = ctx.createBufferSource()
      source.buffer = this.buffer
      source.connect(this.gain)
      const length = Math.min(seconds, this.buffer.duration)
      const now = ctx.currentTime
      // Avoid audible clicks at the edges without changing the clip length.
      const level = this.gain.gain
      level.cancelScheduledValues(now)
      level.setValueAtTime(0, now)
      level.linearRampToValueAtTime(this.volume, now + 0.003)
      level.setValueAtTime(this.volume, now + length - 0.009)
      level.linearRampToValueAtTime(0, now + length)
      source.onended = () => this.stop()
      source.start(now, 0, length)
    } else {
      const media = this.media
      media.currentTime = 0
      media.onended = () => this.stop()
      try {
        await media.play()
        if (this.playing && media === this.media) this.endTimer = setTimeout(() => this.stop(), seconds * 1000)
      } catch {
        if (media === this.media) this.stop()
      }
    }
  }
}
