/** Everything video: the fullscreen player view, the kid-proofed YouTube
 * embed, and its overlays/controls. */

import { useCallback, useEffect, useRef, useState } from 'react'
import YouTube from 'react-youtube'

export default function PlayerView({ video, watchStore, onExit }) {
  // Fullscreen is requested by the video-card tap in App because the API
  // requires a user gesture. Lock after that request settles; iOS/iPadOS
  // browsers without orientation locking use the portrait CSS fallback.
  useEffect(() => {
    const syncOrientation = () => {
      try {
        if (document.fullscreenElement) {
          screen.orientation?.lock?.('landscape')?.catch?.(() => {})
        } else {
          screen.orientation?.unlock?.()
        }
      } catch {
        /* unsupported — the portrait CSS rotation covers it */
      }
    }
    syncOrientation()
    document.addEventListener('fullscreenchange', syncOrientation)
    return () => {
      document.removeEventListener('fullscreenchange', syncOrientation)
      screen.orientation?.unlock?.()
    }
  }, [])

  return (
    <div className="player-view d-flex flex-column">
      <nav className="player-topbar d-flex align-items-center gap-3">
        <span className="fs-5 fw-bold me-auto">
          <i className="fa-duotone fa-regular fa-tv-retro me-2 text-danger" />
          TinyTube
        </span>
        {/* on the right because iPadOS draws its own buttons (window controls,
            fullscreen X) over the top left corner */}
        <button type="button" className="btn btn-ctl btn-ctl-sm" aria-label="Back" onClick={onExit}>
          <i className="fa-sharp-duotone fa-regular fa-arrow-left" />
        </button>
      </nav>
      <div className="player-stage position-relative flex-grow-1">
        <VideoPlayer
          video={video}
          watchStore={watchStore}
          onExit={onExit}
        />
      </div>
    </div>
  )
}

const OPTS = {
  // NOT youtube-nocookie.com: its privacy mode misfires as "error 150,
  // embedding disallowed" on mobile Safari for videos that embed fine
  width: '100%',
  height: '100%',
  playerVars: {
    rel: 0,
    playsinline: 1,
    controls: 0,
    disablekb: 1,
    fs: 0,
    iv_load_policy: 3,
    autoplay: 1,
    modestbranding: 1,
    origin: window.location.origin, // reliable postMessage event delivery
  },
}

const { ENDED, PLAYING, PAUSED, BUFFERING } = { ENDED: 0, PLAYING: 1, PAUSED: 2, BUFFERING: 3 }
const RESUME_MIN = 10 // don't bother resuming the first seconds
const RESUME_TAIL = 20 // ...or into the credits

export function VideoPlayer({ video, watchStore, onExit }) {
  const playerRef = useRef(null)
  const [ready, setReady] = useState(false)
  const [error, setError] = useState(null)
  const [playerState, setPlayerState] = useState(-1)
  const [progress, setProgress] = useState({ pos: 0, dur: video.duration ?? 0 })
  const [showControls, setShowControls] = useState(true)
  const hideTimer = useRef(null)
  const lastSavedPos = useRef(0)
  const stateHandler = useRef(null)

  const playing = playerState === PLAYING
  // don't flash the opaque overlay while buffering into playback
  const active = playing || playerState === BUFFERING

  const save = useCallback(() => {
    const p = playerRef.current
    if (!p) return
    const pos = Math.floor(p.getCurrentTime() ?? 0)
    const dur = Math.floor(p.getDuration() ?? 0)
    if (pos > 0 && dur > 0) {
      watchStore.saveProgress(video.id, pos, dur)
      lastSavedPos.current = pos
    }
  }, [video.id, watchStore])

  // Poll progress for our controls; persist every 5 playback seconds and at
  // the usual pause/hide/unmount save points.
  useEffect(() => {
    const interval = setInterval(() => {
      const p = playerRef.current
      if (!p) return
      const pos = p.getCurrentTime() ?? 0
      setProgress({ pos, dur: p.getDuration() ?? 0 })
      if (pos - lastSavedPos.current >= 5) save()
      // installed iPad apps drop state events, which left the play button
      // sitting on top of a running video — so ask the player as well
      const state = p.getPlayerState?.()
      if ([ENDED, PLAYING, PAUSED].includes(state)) stateHandler.current(state)
    }, 1000)
    const onHide = () => save()
    document.addEventListener('visibilitychange', onHide)
    window.addEventListener('pagehide', onHide)
    return () => {
      clearInterval(interval)
      document.removeEventListener('visibilitychange', onHide)
      window.removeEventListener('pagehide', onHide)
      save()
    }
  }, [save])

  const pokeControls = useCallback(() => {
    setShowControls(true)
    clearTimeout(hideTimer.current)
    hideTimer.current = setTimeout(() => setShowControls(false), 3000)
  }, [])

  const onReady = e => {
    playerRef.current = e.target
    setReady(true)
    const entry = watchStore.watched[video.id]
    if (entry && !entry.completed && entry.pos > RESUME_MIN && entry.pos < entry.dur - RESUME_TAIL) {
      e.target.seekTo(entry.pos, true)
    }
    lastSavedPos.current = e.target.getCurrentTime() ?? 0
    e.target.playVideo()
    pokeControls()
  }

  const onState = state => {
    if (state === playerState) return
    setPlayerState(state)
    if (state === ENDED) {
      watchStore.markCompleted(video.id)
      onExit()
    } else if (state !== PLAYING && state !== BUFFERING) {
      save()
    }
  }
  stateHandler.current = onState

  const onError = e => {
    console.error(`YouTube player error ${e.data} for video ${video.id}`)
    setError(e.data)
  }

  const togglePlay = () => {
    const p = playerRef.current
    if (!p) return
    if (playing) {
      p.pauseVideo()
    } else {
      setPlayerState(BUFFERING) // dismiss the overlay immediately; ENDED/PAUSED events correct us if wrong
      p.playVideo()
    }
    pokeControls()
  }

  return (
    <div className="video-player position-relative w-100 h-100 bg-black">
      <YouTube
        videoId={video.id}
        opts={OPTS}
        className="yt-frame"
        iframeClassName="yt-iframe"
        onReady={onReady}
        onStateChange={e => onState(e.data)}
        onError={onError}
      />
      <TouchShield onTap={() => (showControls ? setShowControls(false) : pokeControls())} />
      {error !== null && <ErrorOverlay video={video} code={error} onExit={onExit} />}
      {error === null && !ready && <LoadingOverlay video={video} />}
      {error === null && ready && !active && <PausedOverlay video={video} onPlay={togglePlay} />}
      {(showControls || (ready && !active)) && (
        <ControlsBar
          playing={playing}
          progress={progress}
          onTogglePlay={ready && !active ? null : togglePlay} // paused: the big play button is enough
        />
      )}
    </div>
  )
}

/**
 * Transparent layer over the whole iframe: every touch lands here instead of
 * on YouTube's UI. A tap only toggles our own controls. onClick, not
 * onPointerUp: that revealed the controls mid-tap, so the same tap could go on
 * to press the pause button that had just appeared under the finger.
 */
function TouchShield({ onTap }) {
  return <div className="touch-shield" onClick={onTap} />
}

function fmt(seconds) {
  const s = Math.floor(seconds ?? 0)
  const m = Math.floor(s / 60)
  return `${m}:${String(s % 60).padStart(2, '0')}`
}

function ControlsBar({ playing, progress, onTogglePlay }) {
  const pct = progress.dur > 0 ? (progress.pos / progress.dur) * 100 : 0
  return (
    <div className="controls-bar d-flex flex-column gap-2 p-3">
      {/* display only, deliberately not a scrubber: start and stop are the only controls */}
      <div className="progress" style={{ height: 6 }}>
        <div className="progress-bar bg-danger" style={{ width: `${pct}%` }} />
      </div>
      <div className="d-flex align-items-center gap-3">
        <span className="text-white-50 small">{fmt(progress.pos)} / {fmt(progress.dur)}</span>
        {onTogglePlay && (
          <button type="button" className="btn btn-ctl ms-auto" onClick={onTogglePlay} aria-label="Play or pause">
            <i className={`fa-sharp-duotone fa-regular ${playing ? 'fa-pause' : 'fa-play'}`} />
          </button>
        )}
      </div>
    </div>
  )
}

/**
 * Opaque overlay shown whenever the video isn't playing, so YouTube's paused
 * "More videos" tray and end screen can never be seen or tapped.
 */
function PausedOverlay({ video, onPlay }) {
  return (
    <div className="paused-overlay" style={{ backgroundImage: `url(${video.thumbnail})` }}>
      <div className="paused-overlay-scrim d-flex flex-column align-items-center justify-content-center gap-3 p-4">
        <button type="button" className="btn btn-play-big" onClick={onPlay} aria-label="Play">
          <i className="fa-sharp-duotone fa-regular fa-play" />
        </button>
      </div>
    </div>
  )
}

function LoadingOverlay({ video }) {
  return (
    <div className="paused-overlay" style={{ backgroundImage: `url(${video.thumbnail})` }}>
      <div className="paused-overlay-scrim d-flex flex-column align-items-center justify-content-center gap-3 p-4">
        <div className="spinner-border text-danger" role="status" />
      </div>
    </div>
  )
}

// 101/150 = embedding disabled by the channel; 2/5/100 = bad/unplayable video
function ErrorOverlay({ video, code, onExit }) {
  return (
    <div className="paused-overlay" style={{ backgroundImage: `url(${video.thumbnail})` }}>
      <div className="paused-overlay-scrim d-flex flex-column align-items-center justify-content-center gap-3 p-4">
        <i className="fa-sharp-duotone fa-regular fa-face-frown fa-3x" />
        <div className="fs-5 text-center">This video can't play here (error {code})</div>
        <button type="button" className="btn btn-danger btn-lg" onClick={onExit}>
          <i className="fa-sharp-duotone fa-regular fa-grid-2 me-2" />
          Pick another video
        </button>
      </div>
    </div>
  )
}
