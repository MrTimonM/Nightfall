// Sky Preview: the whole sky for a chosen time. Its time stays in this page; Live Finder has its own clock.
import { push, back } from '@zos/router'
import { onGesture, offGesture } from '@zos/interaction'
import { setScrollLock } from '@zos/page'
import { context } from '../lib/state/app-state.js'
import { makeSkyFrame, coreAt, sunAt } from '../lib/astro/index.js'
import { nextCoreRise } from '../lib/astro/night.js'
import { fmtTime, fmtDate, offsetMinAt, localParts } from '../lib/time/zones.js'
import { stepTime, snapTime, skyState, STEP_MIN } from '../lib/logic/sky-chart.js'
import { onCrown, offCrown } from '../lib/device/crown.js'
import { createPreviewView, createNoSite, TICK_GAP } from '../lib/ui/preview-view.js'

const REST_MS = 150 // after the last step: add full detail
const GAP_MS = 25 // least time between chart frames, so touches are never starved
const LIVE_MS = 20000

function readUtc(params) {
  try {
    const p = typeof params === 'string' ? JSON.parse(params || '{}') : params
    const utc = p && p.utc
    return typeof utc === 'number' && isFinite(utc) ? utc : null
  } catch (e) {
    return null
  }
}

Page({
  onInit(params) {
    this.askedUtc = readUtc(params)
  },
  build() {
    const self = this
    let ctx = context()
    setScrollLock({ lock: true })
    if (!ctx.site) {
      createNoSite(ctx.settings.red, { back, location: () => push({ url: 'page/location' }) })
      return
    }

    const offset = (u) => offsetMinAt(ctx.zone, u)
    let live = self.askedUtc === null || self.askedUtc === undefined
    let utc = live ? ctx.nowUtc() : firstTime(self.askedUtc)
    let running = false
    let frameTimer = null
    let restTimer = null
    let liveTimer = null
    let dragFrom = 0
    let rise = null // { from, utc } answers "next rise" for every time in between

    // Whole ten minutes; a requested rise must not round to just before it happens.
    function firstTime(asked) {
      const s = snapTime(asked, offset(asked))
      const up = (u) => coreAt(u, ctx.site).altDeg > 0
      return !up(s) && up(asked + 60000) ? stepTime(asked, 1, offset(asked)) : s
    }

    const view = createPreviewView(ctx.settings.red, ctx.demo, {
      back: () => {
        stop()
        back()
      },
      now: () => goLive(),
      step: (dir) => setTime(stepTime(utc, dir, offset(utc))),
      dragStart: () => (dragFrom = utc),
      drag: (dx) => {
        const at = dragFrom - (dx / TICK_GAP) * STEP_MIN * 60000
        view.ruler(at, offset(at))
        const s = snapTime(at, offset(at))
        if (s !== utc) setTime(s, true)
      },
      dragEnd: () => view.ruler(utc, offset(utc)),
    })

    function goLive() {
      live = true
      utc = ctx.nowUtc()
      show()
    }

    function setTime(u, dragging) {
      live = false
      utc = u
      show(dragging)
    }

    // Numbers follow the finger at once. The chart follows as fast as it can, skipping steps.
    function show(dragging) {
      const now = ctx.nowUtc()
      const word = skyState(sunAt(utc, ctx.site).altDeg)
      view.text({
        time: fmtTime(utc, ctx.zone, ctx.settings.h12),
        date: fmtDate(utc, ctx.zone),
        otherDay: localParts(utc, ctx.zone).key !== localParts(now, ctx.zone).key,
        live,
        sky: word === 'daylight' ? 'Daylight, stars hidden' : word === 'twilight' ? 'Twilight' : '',
      })
      if (!dragging) view.ruler(utc, offset(utc))
      if (!frameTimer) frameTimer = setTimeout(frame, GAP_MS)
    }

    function frame() {
      frameTimer = null
      const M = makeSkyFrame(utc, ctx.site)
      const core = coreAt(utc, ctx.site)
      view.chart.base(M)
      view.core(core)
      hidden(core, false)
      if (restTimer) clearTimeout(restTimer)
      restTimer = setTimeout(() => {
        restTimer = null
        hidden(core, true)
        view.chart.detail(M)
      }, REST_MS)
    }

    // The search for the next rise is slow, so it only runs at rest and its answer is reused.
    function hidden(core, search) {
      if (core.altDeg >= 0) return view.hidden(null)
      const known = rise && utc >= rise.from && (rise.utc === null || utc < rise.utc)
      if (!known && search) rise = { from: utc, utc: nextCoreRise(utc, ctx.site, 48) }
      if (!known && !search) return view.hidden(['Core below horizon', 'Next rise ...'])
      view.hidden(['Core below horizon', rise.utc === null ? 'It does not rise here' : 'Next rise ' + fmtTime(rise.utc, ctx.zone, ctx.settings.h12)])
    }

    function start() {
      if (running) return
      running = true
      ctx = context()
      onCrown((dir) => setTime(stepTime(utc, dir, offset(utc))))
      // A swipe that began on the ruler belongs to the ruler; every other swipe keeps its system meaning.
      onGesture({ callback: () => view.drag.owns() })
      liveTimer = setInterval(() => live && goLive(), LIVE_MS)
      if (live) goLive()
      else show()
    }

    function stop() {
      if (!running) return
      running = false
      offCrown()
      offGesture()
      view.drag.stop()
      view.chart.stop()
      if (frameTimer) clearTimeout(frameTimer)
      if (restTimer) clearTimeout(restTimer)
      clearInterval(liveTimer)
      frameTimer = restTimer = liveTimer = null
    }

    self.start = start
    self.stop = stop
    start()
  },
  onResume() {
    if (this.start) this.start()
  },
  onPause() {
    if (this.stop) this.stop()
  },
  onDestroy() {
    if (this.stop) this.stop()
  },
})
