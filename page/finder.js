// Live Finder: which way to turn and how high to look, for right now.
import { push, back } from '@zos/router'
import { onGesture, offGesture } from '@zos/interaction'
import { setScrollLock } from '@zos/page'
import { context, cached } from '../lib/state/app-state.js'
import { coreAt, sunAt, compassPoint } from '../lib/astro/index.js'
import { nextCoreRise } from '../lib/astro/night.js'
import { headingReference } from '../lib/logic/declination.js'
import { fmtTime } from '../lib/time/zones.js'
import { createFinder, detailRows, bearingText, nextDark } from '../lib/logic/finder-model.js'
import { createCompass } from '../lib/device/compass.js'
import { createTurnSensor } from '../lib/device/gyro.js'
import { pulse, stopHaptics } from '../lib/device/haptics.js'
import { keepAwake, releaseAwake } from '../lib/device/screen.js'
import { createFinderView } from '../lib/ui/finder-view.js'

const FAST_MS = 90 // while guiding: about 11 updates a second, drawn only when something changed
const SLOW_MS = 500
const SKY_MS = 10000 // the core moves less than 0.05 degrees in this time
const AWAKE_MS = 600000
const HINT_MS = 9000
const REVIVE_MS = 2000
const GYRO_WAIT_MS = 1500 // no gyroscope reading by then: show the turn buttons instead
const DEMO_START_DEG = 40 // first demo view asks for a 40 degree right turn
const DEMO_STEP_DEG = 8
const NO_COMPASS = { BELOW: true, BRIGHT: true, OVERHEAD: true, NO_SITE: true }

Page({
  build() {
    const self = this
    let ctx = context()
    let timer = null
    let running = false
    let compassOn = false
    let core = null
    let ref = null
    let skyAt = 0
    let awakeAt = 0
    let hintUntil = 0
    let detail = false
    let event = {} // cached next rise and next darkness, both UTC
    let dragFrom = 0
    let mode = ''
    let startedAt = 0
    let revive = null

    const model = createFinder({ site: ctx.site, demo: ctx.demo, available: true, startMs: Date.now() })
    const compass = ctx.demo ? null : createCompass({
      onReading: (r) => {
        if (running) model.onReading(r, Date.now())
      },
    })

    // Demo: turning the wrist steers the simulated heading. Drawing waits for the next tick.
    const gyro = ctx.demo ? createTurnSensor({
      onTurn: (deg) => {
        if (running && model.simulated() !== null) model.simulate(model.simulated() + deg)
      },
    }) : null
    const steersByWrist = () => !!gyro && gyro.available && (gyro.working || Date.now() - startedAt < GYRO_WAIT_MS)

    const view = createFinderView(ctx.settings.red, ctx.demo, {
      back: () => {
        leave(back)
        // If the system ever swallows back(), come back to life instead of sitting frozen.
        clearTimeout(revive)
        revive = setTimeout(start, REVIVE_MS)
      },
      tap: () => {
        detail = !detail && !!core
        draw()
      },
      turn: (dir) => simulate(model.simulated() + dir * DEMO_STEP_DEG),
      dragStart: () => (dragFrom = model.simulated()),
      drag: (dx) => ctx.demo && simulate(dragFrom + dx * 0.35),
      action: () => {
        if (mode === 'NO_SITE') return leave(() => push({ url: 'page/location' }))
        const utc = mode === 'BELOW' ? event.rise : event.dark
        leave(() => push({ url: 'page/preview', params: JSON.stringify(utc ? { utc } : {}) }))
      },
    })

    function leave(go) {
      stop()
      go()
    }

    function simulate(deg) {
      model.simulate(deg)
      hintUntil = 0
      draw()
    }

    function updateSky(nowMs) {
      skyAt = nowMs
      const site = ctx.site
      if (!site) return
      const utc = ctx.nowUtc()
      core = coreAt(utc, site)
      const sun = sunAt(utc, site).altDeg
      model.setTarget(core, sun)
      ref = headingReference(site, ctx.settings.compassRef, utc)
      model.setReference(ref)
      if (ctx.demo && model.simulated() === null) model.simulate(core.azDeg - DEMO_START_DEG)
      // These searches take a moment, so keep the answer until it has passed.
      if (core.altDeg <= 0 && !(event.rise > utc) && event.rise !== null) event.rise = nextCoreRise(utc, site, 48)
      if (core.altDeg > 0 && sun > -18 && !(event.dark > utc) && event.dark !== null) {
        event.dark = nextDark(utc, (u) => sunAt(u, site).altDeg, 36)
      }
    }

    function useCompass(on) {
      if (!compass || on === compassOn) return
      compassOn = on
      if (on) {
        model.restart(Date.now())
        compass.start()
      } else compass.stop()
    }

    function draw() {
      const now = Date.now()
      const v = model.update(now)
      mode = v.mode
      if (v.pulse && ctx.settings.haptics) pulse()
      const time = (u) => fmtTime(u, ctx.zone, ctx.settings.h12)
      const x = { azDeg: core ? core.azDeg : 0, sub: '', action: '', hint: null, detail: null, keys: ctx.demo && !steersByWrist() }
      if (mode === 'BELOW') {
        x.sub = event.rise ? 'Next rise ' + time(event.rise) : 'It does not rise here'
        x.action = event.rise ? 'Preview rise' : 'Sky preview'
      } else if (mode === 'BRIGHT') {
        x.sub = event.dark ? 'Darker from ' + time(event.dark) : 'No full darkness soon'
        x.action = event.dark ? 'Preview night' : 'Sky preview'
      } else if (mode === 'NO_SITE') x.action = 'Location'
      if (v.guiding && now < hintUntil) {
        x.hint = ctx.demo ? ['Demo heading', x.keys ? 'Drag or tap to turn' : 'Turn your wrist'] : ['Hold flat. Point the', 'top edge forward.']
      }
      if (detail && core) {
        x.detail = {
          big: compassPoint(core.azDeg).replace(/^./, (c) => c.toUpperCase()),
          sub: 'Core at ' + bearingText(core.azDeg),
          rows: detailRows(v, core, ref),
        }
      }
      view.render(v, x)
      return v
    }

    function tick() {
      timer = null
      if (!running) return
      const now = Date.now()
      if (now - skyAt >= SKY_MS || now < skyAt) updateSky(now)
      if (now - awakeAt >= AWAKE_MS / 2) {
        awakeAt = now
        keepAwake(AWAKE_MS)
      }
      if (compass) model.setAvailable(compass.available !== false)
      const v = draw()
      useCompass(!NO_COMPASS[v.mode])
      timer = setTimeout(tick, v.guiding || v.mode === 'WAIT' ? FAST_MS : SLOW_MS)
    }

    function start() {
      if (running) return
      running = true
      startedAt = Date.now()
      ctx = context()
      skyAt = awakeAt = 0
      model.restart(Date.now())
      // The holding hint is shown once per app run.
      const seen = cached('finder-hint', () => ({ shown: false }))
      if (!seen.shown || ctx.demo) hintUntil = Date.now() + HINT_MS
      seen.shown = true
      // In demo a horizontal drag turns the simulated heading instead of leaving the page.
      if (ctx.demo) onGesture({ callback: () => view.drag.owns() })
      if (gyro) gyro.start()
      tick()
    }

    function stop() {
      if (!running) return
      running = false
      if (timer) clearTimeout(timer)
      timer = null
      view.drag.stop()
      useCompass(false)
      if (gyro) gyro.stop()
      stopHaptics()
      releaseAwake()
      if (ctx.demo) offGesture()
    }

    self.start = start
    self.stop = stop
    self.end = () => {
      clearTimeout(revive)
      stop()
    }
    setScrollLock({ lock: true })
    start()
  },
  onResume() {
    if (this.start) this.start()
  },
  onPause() {
    if (this.stop) this.stop()
  },
  onDestroy() {
    if (this.end) this.end()
  },
})
