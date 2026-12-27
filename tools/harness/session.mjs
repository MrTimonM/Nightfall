// A mocked watch: one Session = one app run (storage, app object, clock, sensors); Session.open() = one page.
import path from 'node:path'
import { API, ROOT, importDevice } from './loader.mjs'
import { layoutText, textWidth, missingGlyphs, LINE, pngInfo } from './media.mjs'
import { buildDrawList } from './drawlist.mjs'

export const SHAPES = {
  r: { width: 480, height: 480, round: true, keyType: 'crown', name: 'Amazfit Active Max (mock)' },
  s: { width: 390, height: 450, round: false, keyType: 'button', name: 'Amazfit Bip 6 (mock)' },
}
let nextRun = 1
const enumOf = (names, base) => Object.fromEntries(names.map((n, i) => [n, base + i]))
export const E = {
  widget: enumOf(API.enums.widget, 100),
  prop: enumOf(API.enums.prop, 300),
  align: enumOf(API.enums.align, 1),
  text_style: enumOf(API.enums.text_style, 0),
  event: enumOf(API.enums.event, 500),
}
// Documented on docs.zepp.com but absent from the type package.
const EXTRA_PROP = { ALPHA: 390 }
// Missing from the type package, confirmed on the Active Max firmware.
const FIRMWARE_PROP = { UPDATE_DATA: 53, UPDATE_ITEM: 66 }
export const nameOf = (group, v) => Object.keys(E[group]).find((k) => E[group][k] === v)
const clone = (v) => (v === undefined ? undefined : typeof v === 'object' && v !== null ? JSON.parse(JSON.stringify(v)) : v)

export class Session {
  constructor({ shape = 'r', scenario = {}, red = false } = {}) {
    this.shape = shape
    this.dev = SHAPES[shape]
    this.assets = path.join(ROOT, 'assets', 'common.' + shape)
    this.sc = scenario
    this.red = red
    this.now = scenario.now ?? Date.UTC(2027, 5, 14, 18)
    this.t0 = this.now
    this.offsetMin = scenario.offsetMin ?? 0
    this.log = { router: [], vibrations: [], sensors: [], errors: [], warnings: [], toasts: [], requests: [], console: [] }
    this.timers = new Map()
    this.timerSeq = 1
    this.store = new Map()
    this.sess = new Map()
    this.sensors = new Set()
    this.handlers = { crown: null, gesture: null, key: null, wrist: null }
    this.display = { bright: false, palm: false, drop: false }
    this.page = null
    this.heading = scenario.heading ?? null
    this.app = { _options: {}, globalData: {} }
  }

  static async create(opts) {
    const s = new Session(opts)
    await s.#loadApp()
    if (s.sc.setup || s.red) {
      const st = await s.import('lib/state/app-state.js')
      if (s.sc.setup) await s.sc.setup(st, s)
      if (s.red) st.saveSettings({ red: true })
    }
    return s
  }

  get elapsed() {
    return this.now - this.t0
  }
  err(where, e) {
    const m = e && e.stack ? String(e.stack).split('\n').filter((l) => !/node:internal|harness[\\/]/.test(l)).slice(0, 5).join('\n') : String(e)
    this.log.errors.push({ at: this.elapsed, where, message: m.replaceAll(/file:\/\/\/[^\s)]*?Nightfall\//g, '').replaceAll(/\?zrun=\d+/g, '') })
  }
  warn(m) {
    if (!this.log.warnings.includes(m)) this.log.warnings.push(m)
  }
  guard(where, fn) {
    try {
      const r = fn()
      if (r && typeof r.then === 'function') r.then(null, (e) => this.err(where + ' (promise)', e))
      return r
    } catch (e) {
      this.err(where, e)
    }
  }

  // ---- module graph -------------------------------------------------------
  #run() {
    const id = nextRun++
    const run = { page: null, app: null }
    const mods = new Map()
    run.module = (spec) => {
      if (!mods.has(spec)) mods.set(spec, this.#module(spec))
      return mods.get(spec)
    }
    run.env = {
      Page: (o) => void (run.page = o),
      App: (o) => void (run.app = o),
      AppSideService: () => {},
      getApp: () => this.app,
      Date: this.#date(),
      setTimeout: (f, ms = 0, ...a) => this.timer(f, ms, false, a),
      setInterval: (f, ms = 0, ...a) => this.timer(f, ms, true, a),
      clearTimeout: (id) => void this.timers.delete(id),
      clearInterval: (id) => void this.timers.delete(id),
    }
    globalThis.__zosRuns.set(id, run)
    return { id, run }
  }
  async import(rel) {
    const { id } = this.#run()
    return importDevice(rel, id)
  }
  async #loadApp() {
    const { id, run } = this.#run()
    try {
      await importDevice('app.js', id)
      const o = run.app || {}
      this.app = Object.assign(o, { _options: o, globalData: o.globalData || {} })
      this.guard('app.onCreate', () => o.onCreate && o.onCreate.call(o, ''))
    } catch (e) {
      this.err('app.js', e)
    }
  }

  async open(page, params) {
    if (!page.includes('/')) page = 'page/' + page
    const { id, run } = this.#run()
    const view = { name: page, widgets: [], scrollY: 0, inst: null, runId: id }
    this.page = view
    try {
      await importDevice(page + '.js', id)
    } catch (e) {
      this.err('import ' + page, e)
      return view
    }
    if (!run.page) {
      this.err('import ' + page, new Error('Page() was never called'))
      return view
    }
    const o = (view.inst = run.page)
    if (o.data === undefined) o.data = {}
    const p = params === undefined ? '' : typeof params === 'string' ? params : JSON.stringify(params)
    if (o.onInit) this.guard('onInit', () => o.onInit(p))
    if (o.build) this.guard('build', () => o.build())
    await flush()
    return view
  }
  pause() {
    const o = this.page?.inst
    if (o?.onPause) this.guard('onPause', () => o.onPause())
  }
  resume() {
    const o = this.page?.inst
    if (o?.onResume) this.guard('onResume', () => o.onResume())
  }
  async close() {
    const v = this.page
    if (v?.inst?.onDestroy) this.guard('onDestroy', () => v.inst.onDestroy())
    await flush()
    if (v) globalThis.__zosRuns.delete(v.runId)
    // The system removes widgets, but not timers and sensors.
    this.page = null
  }

  /** Anything still held; all zero after a clean page exit. */
  resources() {
    let started = 0, listeners = 0
    const detail = []
    for (const s of this.sensors) {
      if (s.started || s.listeners.size) {
        started += s.started ? 1 : 0
        listeners += s.listeners.size
        detail.push(`${s.name}${s.started ? ' started' : ''} listeners=${s.listeners.size}`)
      }
    }
    const h = Object.keys(this.handlers).filter((k) => this.handlers[k])
    return { timers: this.timers.size, sensorsStarted: started, sensorListeners: listeners, handlers: h, detail, display: { ...this.display } }
  }

  // ---- time ---------------------------------------------------------------
  timer(f, ms, repeat, args) {
    const id = this.timerSeq++
    ms = Math.max(1, Number(ms) || 0)
    this.timers.set(id, { f, ms, repeat, args, due: this.now + ms, where: repeat ? 'interval' : 'timeout' })
    return id
  }
  async advance(ms) {
    const end = this.now + ms
    let n = 0
    for (;;) {
      let next = null, nid
      for (const [id, t] of this.timers) if (t.due <= end && (!next || t.due < next.due)) (next = t), (nid = id)
      let sensor = null
      for (const s of this.sensors) if (s.nextDue !== undefined && s.nextDue <= end && (!sensor || s.nextDue < sensor.nextDue)) sensor = s
      if (!next && !sensor) break
      if (++n > 60000) {
        this.err('advance', new Error('more than 60000 callbacks: runaway timer?'))
        break
      }
      if (sensor && (!next || sensor.nextDue <= next.due)) {
        this.now = Math.max(this.now, sensor.nextDue)
        sensor.tick()
      } else {
        this.now = Math.max(this.now, next.due)
        if (next.repeat) next.due = this.now + next.ms
        else this.timers.delete(nid)
        if (typeof next.f !== 'function') this.err(next.where, new Error('timer callback is not a function'))
        else this.guard(next.where, () => next.f(...next.args))
      }
      await null
      await null
      if (n % 20 === 0) await flush()
    }
    this.now = end
    await flush()
  }
  #date() {
    const s = this
    const RealDate = Date
    class D extends RealDate {
      constructor(...a) {
        if (a.length) super(...a)
        else super(s.now)
        if (a.length > 1) s.warn('new Date(y, m, ...) uses device local time (contract: Date.UTC only)')
      }
      static now() {
        return Math.floor(s.now)
      }
      getTimezoneOffset() {
        return -s.offsetMin
      }
    }
    for (const [m, u] of ['FullYear', 'Month', 'Date', 'Hours', 'Minutes', 'Seconds', 'Day'].map((x) => ['get' + x, 'getUTC' + x]))
      D.prototype[m] = function () {
        s.warn(`Date.${m}() is a local-time getter (contract: UTC getters only)`)
        return new RealDate(this.getTime() + s.offsetMin * 60000)[u]()
      }
    for (const m of ['toLocaleString', 'toLocaleDateString', 'toLocaleTimeString'])
      D.prototype[m] = function () {
        s.err('Date', new Error(m + ' is not allowed in device code'))
        return ''
      }
    return D
  }

  // ---- input (device pixels, screen coordinates) --------------------------
  async tap(x, y) {
    const hit = this.#pick(x, y)
    this.#send(hit, 'CLICK_DOWN', x, y)
    this.#send(hit, 'CLICK_UP', x, y)
    if (hit?.click) this.guard(`click ${hit.label}`, hit.click)
    await flush()
    return hit ? hit.label : null
  }
  async drag(x1, y1, x2, y2, steps = 8) {
    const hit = this.#pick(x1, y1, true)
    if (hit) {
      this.#send(hit, 'CLICK_DOWN', x1, y1)
      for (let i = 1; i <= steps; i++) {
        this.#send(hit, 'MOVE', Math.round(x1 + ((x2 - x1) * i) / steps), Math.round(y1 + ((y2 - y1) * i) / steps))
        await this.advance(16)
      }
      this.#send(hit, 'CLICK_UP', x2, y2)
    } else {
      this.scroll(y1 - y2)
      const g = Math.abs(y2 - y1) > Math.abs(x2 - x1) ? (y2 < y1 ? 'UP' : 'DOWN') : x2 < x1 ? 'LEFT' : 'RIGHT'
      this.gesture(g)
    }
    await flush()
    return hit ? hit.label : null
  }
  crown(steps) {
    const f = this.handlers.crown
    if (f) this.guard('crown', () => f(GEN['@zos/interaction'].KEY_HOME, steps * 20))
    return !!f
  }
  gesture(dir) {
    const f = this.handlers.gesture
    if (f) this.guard('gesture', () => f(GEN['@zos/interaction']['GESTURE_' + dir.toUpperCase()]))
    return !!f
  }
  /** Finish the open keyboard with this text, or cancel it with null. */
  async type(text) {
    const k = this.keyboard
    if (!k) return this.err('type', new Error('no keyboard is open'))
    this.guard('keyboard', () => (text === null ? k.onCancel?.(null, {}) : k.onComplete(null, { data: text })))
    if (this.keyboard === k) this.err('keyboard', new Error('left open after it was used'))
    await flush()
  }
  /** Scroll so that the point y (screen coordinates now) is near the middle; returns its new y. */
  reveal(y) {
    const list = this.page.widgets.find((w) => w.type === 'SCROLL_LIST')
    const at = () => (list ? list.scrollY : this.page.scrollY)
    const before = at()
    this.scroll(y - (list ? 0 : before) - this.dev.height / 2)
    return y + (list ? before : 0) - at()
  }
  scroll(dy) {
    if (!this.page) return
    const d = buildDrawList(this)
    const list = this.page.widgets.find((w) => w.type === 'SCROLL_LIST')
    if (list) {
      list.scrollY = Math.max(0, Math.min(Math.max(0, d.listHeight - this.dev.height), list.scrollY + dy))
      return
    }
    this.page.scrollY = Math.max(0, Math.min(Math.max(0, d.contentHeight - this.dev.height), this.page.scrollY + dy))
  }
  #pick(x, y, forDrag) {
    const hits = buildDrawList(this).hits
    let cover = null
    for (let i = hits.length - 1; i >= 0; i--) {
      const h = hits[i]
      if (h.enable === false || x < h.x || y < h.y || x >= h.x + h.w || y >= h.y + h.h) continue
      const w = h.widget
      const live = (h.click && !forDrag) || w.listeners.size
      if (!live) {
        cover ??= h.label
        continue
      }
      if (cover) this.warn(`touch at ${x},${y}: ${h.label} is covered by ${cover}; on the watch the top widget may swallow it (setEnable(false) it or reorder)`)
      return h
    }
    return null
  }
  #send(hit, type, x, y) {
    if (!hit) return
    const fns = hit.widget.listeners.get(E.event[type])
    if (fns) for (const f of [...fns]) this.guard(`${type} ${hit.label}`, () => f({ x, y, type: E.event[type], target: hit.widget.api }))
  }

  // ---- modules ------------------------------------------------------------
  #module(spec) {
    const s = this
    const custom = MODULES[spec] ? MODULES[spec](s) : {}
    const out = {}
    for (const [name, kind] of API[spec] || []) {
      if (name in custom) out[name] = custom[name]
      else if (kind === 'const') out[name] = GEN[spec][name]
      else if (kind === 'class') out[name] = sensorClass(s, name, {})
      else
        out[name] = () => {
          s.warn(`${spec}.${name}() has no behaviour in the harness`)
        }
    }
    return Object.assign(out, spec.startsWith('@zeppos/') ? custom : null)
  }
}

export const flush = () => new Promise((r) => setImmediate(r))

/** Values for exported constants the types declare without a value. */
const GEN = {}
for (const spec of Object.keys(API)) {
  if (spec === 'enums') continue
  let i = 1
  GEN[spec] = {}
  for (const [n, k] of API[spec]) if (k === 'const') GEN[spec][n] = /^SCROLL_/.test(n) ? n : i++
}

function sensorClass(s, name, impl) {
  return class {
    constructor() {
      if (impl.construct) impl.construct()
      const st = { name, started: false, listeners: new Set(), tick() {} }
      s.sensors.add(st)
      const self = this
      const note = (action) => s.log.sensors.push({ at: s.elapsed, sensor: name, action })
      const base = {
        start(...a) {
          note('start')
          st.started = true
          impl.start?.(st, ...a)
        },
        stop() {
          note('stop')
          st.started = false
          st.nextDue = undefined
          impl.stop?.(st)
        },
      }
      return new Proxy(self, {
        get(_, k) {
          if (typeof k !== 'string') return undefined
          if (impl.methods && k in impl.methods) return (...a) => impl.methods[k](st, ...a)
          if (k in base) return base[k]
          if (/^on[A-Z]/.test(k))
            return (f) => {
              if (typeof f !== 'function') s.err(name + '.' + k, new Error('listener is not a function'))
              st.listeners.add(f)
            }
          if (/^off[A-Z]/.test(k)) return (f) => void (f ? st.listeners.delete(f) : st.listeners.clear())
          if (impl.strict !== false && k !== 'then') s.warn(`${name}.${k} is not mocked`)
          return undefined
        },
      })
    }
  }
}

const MODULES = {
  '@zos/ui': uiModule,
  '@zos/utils': (s) => ({
    px: (v) => Math.round((v * s.dev.width) / 480),
    log: { getLogger: () => logger(s), ...logger(s) },
    assets: (b) => (p) => b + '/' + p,
  }),
  '@zos/device': (s) => ({
    getDeviceInfo: () => ({ width: s.dev.width, height: s.dev.height, screenShape: s.dev.round ? GEN['@zos/device'].SCREEN_SHAPE_ROUND : GEN['@zos/device'].SCREEN_SHAPE_SQUARE, deviceName: s.dev.name, keyNumber: 2, keyType: s.dev.keyType, deviceSource: 0, deviceColor: 0, uuid: 'mock' }),
  }),
  '@zos/router': (s) => {
    const rec = (action) => (o) => void s.log.router.push({ at: s.elapsed, action, ...(o && typeof o === 'object' ? clone(o) : {}) })
    return { push: rec('push'), replace: rec('replace'), back: rec('back'), home: rec('home'), exit: rec('exit'), launchApp: rec('launchApp') }
  },
  '@zos/storage': (s) => {
    const make = (m) => ({
      setItem: (k, v) => void m.set(String(k), clone(v)),
      getItem: (k, d) => (m.has(String(k)) ? clone(m.get(String(k))) : d),
      removeItem: (k) => void m.delete(String(k)),
      clear: () => m.clear(),
    })
    const cls = (m) => class { constructor() { Object.assign(this, make(m)) } }
    return { localStorage: make(s.store), sessionStorage: make(s.sess), LocalStorage: cls(s.store), SessionStorage: cls(s.sess) }
  },
  '@zos/interaction': (s) => {
    const on = (k) => (o) => {
      const f = typeof o === 'function' ? o : o && o.callback
      if (typeof f !== 'function') s.err('@zos/interaction', new Error(k + ' callback is not a function'))
      s.handlers[k] = f
    }
    const off = (k) => () => void (s.handlers[k] = null)
    return {
      onDigitalCrown: on('crown'), offDigitalCrown: off('crown'), onGesture: on('gesture'), offGesture: off('gesture'),
      onKey: on('key'), offKey: off('key'), onWristMotion: on('wrist'), offWristMotion: off('wrist'),
      showToast: (o) => void s.log.toasts.push(o && o.content),
      createModal: (o) => ({ show: (v) => void s.log.toasts.push(`modal ${v ? 'shown' : 'hidden'}: ${o.content}`) }),
    }
  },
  '@zos/display': (s) => {
    const set = (k, v) => () => ((s.display[k] = v), 0)
    return {
      setPageBrightTime: set('bright', true), resetPageBrightTime: set('bright', false),
      pausePalmScreenOff: set('palm', true), resetPalmScreenOff: set('palm', false),
      pauseDropWristScreenOff: set('drop', true), resetDropWristScreenOff: set('drop', false),
      getBrightness: () => 60, setBrightness: () => 0, getAutoBrightness: () => true, setAutoBrightness: () => 0, setWakeUpRelaunch: () => {},
    }
  },
  '@zos/app': (s) => ({
    getPackageInfo: () => ({ name: 'Nightfall', version: '1.0.0' }),
    getScene: () => GEN['@zos/app'].SCENE_APP,
    queryPermission: ({ permissions }) => permissions.map(() => (s.sc.gps === 'denied' ? 0 : 2)),
    requestPermission: ({ permissions, callback }) => {
      s.timer(() => callback && callback(permissions.map(() => (s.sc.gps === 'denied' ? 1 : 2))), 50, false, [])
      return 0
    },
  }),
  '@zos/ble': () => ({ connectStatus: () => false, createConnect() {}, disConnect() {}, send() {}, addListener() {}, removeListener() {} }),
  '@zos/i18n': () => ({ getText: (k) => k }),
  '@zos/settings': () => ({ getLanguage: () => 2, getDateFormat: () => 0, getTimeFormat: () => 1 }),
  '@zos/timer': (s) => ({ createSysTimer: (rep, ms, f, a) => s.timer(f, ms, rep, [a]), stopTimer: (id) => void s.timers.delete(id) }),
  '@zos/page': (s) => ({
    scrollTo: (o) => {
      if (s.page) s.page.scrollY = Math.max(0, Math.abs(typeof o === 'number' ? o : o.y))
    },
    getScrollTop: () => (s.page ? s.page.scrollY : 0),
    setScrollMode: () => 0,
    setScrollLock: (o) => {
      if (s.page) s.page.locked = !o || o.lock !== false
    },
    swipeToIndex() {},
    getSwiperIndex: () => 0,
  }),
  '@zos/sensor': sensorModule,
  '@zeppos/zml/base-app': () => ({ BaseApp: (o) => o }),
  '@zeppos/zml/base-page': (s) => ({
    BasePage: (o) => {
      const reply = (kind) => (data) => {
        s.log.requests.push({ at: s.elapsed, kind, data: clone(data) })
        const r = s.sc.request
        return new Promise((ok, no) => s.timer(() => (r ? Promise.resolve(r(data, s)).then(ok, no) : no(new Error('phone offline (harness)'))), 300, false, []))
      }
      return Object.assign({ state: {} }, o, { request: reply('request'), httpRequest: reply('httpRequest'), call: (d) => void s.log.requests.push({ at: s.elapsed, kind: 'call', data: clone(d) }) })
    },
  }),
}

function logger(s) {
  const f = (...a) => void s.log.console.push(a.map(String).join(' '))
  return { log: f, info: f, warn: f, debug: f, error: f }
}

function sensorModule(s) {
  const C = GEN['@zos/sensor']
  const local = () => new Date(s.now + s.offsetMin * 60000)
  const angle = () => {
    const c = s.sc.compass || 'ok'
    if (c === 'none') return 'INVALID'
    const h = typeof s.heading === 'function' ? s.heading(s.elapsed) : s.heading ?? 133
    return Math.round((((h % 360) + 360) % 360) * 10) / 10
  }
  const Compass = sensorClass(s, 'Compass', {
    start(st) {
      if (s.sc.compass === 'none') return
      st.nextDue = s.now + 100
      st.begun ??= s.now
      st.tick = () => {
        if (s.sc.compass === 'stale' && s.now - st.begun > 1000) return void (st.nextDue = undefined)
        st.nextDue = s.now + 100
        for (const f of [...st.listeners]) s.guard('Compass.onChange', () => f())
      }
    },
    methods: {
      getStatus: () => (s.sc.compass || 'ok') === 'ok' || s.sc.compass === 'stale',
      getDirectionAngle: () => angle(),
      getDirection: () => (angle() === 'INVALID' ? 'INVALID' : ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(angle() / 45) % 8]),
      setFreqMode() {},
      getFreqMode: () => 1,
    },
  })
  const fix = () => s.sc.gpsFix || { lat: 23.8103, lon: 90.4125 }
  const Geolocation = sensorClass(s, 'Geolocation', {
    start(st) {
      if ((s.sc.gps || 'ok') !== 'ok') return
      st.nextDue = s.now + 1500
      st.tick = () => {
        st.fixed = true
        st.nextDue = s.now + 1000
        for (const f of [...st.listeners]) s.guard('Geolocation.onChange', () => f())
      }
    },
    methods: {
      getStatus: (st) => (st.fixed ? 'A' : 'V'),
      getLatitude: (st, o) => (st.fixed ? dms(fix().lat, o, 'N', 'S') : undefined),
      getLongitude: (st, o) => (st.fixed ? dms(fix().lon, o, 'E', 'W') : undefined),
      getSetting: () => ({ mode: 0 }),
      getEnabled: () => s.sc.gps !== 'denied',
    },
  })
  const Vibrator = sensorClass(s, 'Vibrator', {
    start: (st, o) => {
      st.started = false // a vibration ends by itself
      s.log.vibrations.push({ at: s.elapsed, option: clone(o) ?? null })
    },
    methods: { setMode() {}, getConfig: () => ({}), getType: () => ({ GENTLE_SHORT: 1, STRONG_SHORT: 2, CONTINUOUS: 9, PAUSE: 10 }) },
  })
  const T = (f) => () => local()[f]()
  const Time = sensorClass(s, 'Time', {
    methods: {
      getTime: () => Math.floor(s.now), getFullYear: T('getUTCFullYear'), getMonth: () => local().getUTCMonth() + 1, getDate: T('getUTCDate'),
      getHours: T('getUTCHours'), getMinutes: T('getUTCMinutes'), getSeconds: T('getUTCSeconds'), getDay: () => local().getUTCDay() || 7,
      getHourFormat: () => C.TIME_HOUR_FORMAT_24, getFormatHour: T('getUTCHours'),
    },
  })
  // sc.gyro: 'silent' (present, never reports) or a function of elapsed ms giving z in degrees per second.
  const Gyroscope = sensorClass(s, 'Gyroscope', {
    start(st) {
      if (typeof s.sc.gyro !== 'function') return
      st.nextDue = s.now + 40
      st.tick = () => {
        st.nextDue = s.now + 40
        for (const f of [...st.listeners]) s.guard('Gyroscope.onChange', () => f())
      }
    },
    methods: { getCurrent: () => ({ x: 0, y: 0, z: typeof s.sc.gyro === 'function' ? s.sc.gyro(s.elapsed) : 0 }), setFreqMode() {}, getFreqMode: () => 1 },
  })
  const axes = { getCurrent: () => ({ x: 0, y: 0, z: 980 }), setFreqMode() {}, getFreqMode: () => 1 }
  return {
    Compass, Geolocation, Vibrator, Time,
    Accelerometer: sensorClass(s, 'Accelerometer', { methods: axes }),
    Gyroscope,
    checkSensor: (c) => !(c === Compass && s.sc.compass === 'none') && !(c === Gyroscope && !s.sc.gyro),
  }
}
function dms(v, o, pos, neg) {
  if (!o || o.format !== 'DMS') return v
  const a = Math.abs(v), d = Math.floor(a), m = Math.floor((a - d) * 60)
  return { direction: v < 0 ? neg : pos, degrees: d, minutes: m, seconds: (a - d - m / 60) * 3600 }
}

// ---- widgets --------------------------------------------------------------
const PROP_KEY = { X: 'x', Y: 'y', W: 'w', H: 'h', POS_X: 'pos_x', POS_Y: 'pos_y', ANGLE: 'angle', CENTER_X: 'center_x', CENTER_Y: 'center_y', SRC: 'src', TEXT: 'text', TEXT_SIZE: 'text_size', COLOR: 'color', START_ANGLE: 'start_angle', END_ANGLE: 'end_angle', LINE_WIDTH: 'line_width', VISIBLE: 'visible', ALPHA: 'alpha', ID: 'id', DATASET: 'dataset' }
const XYWH = ['x', 'y', 'w', 'h']
const CANVAS_NEEDS = {
  drawRect: [['x1', 'y1', 'x2', 'y2'], XYWH], drawLine: [['x1', 'y1', 'x2', 'y2']], drawPixel: [['x', 'y']], drawCircle: [['center_x', 'center_y', 'radius']],
  drawEllipse: [['center_x', 'center_y', 'radius_x', 'radius_y']], drawArc: [['center_x', 'center_y', 'radius_x', 'radius_y', 'start_angle', 'end_angle'], [...XYWH, 'start_angle', 'end_angle']],
  drawPoly: [['data_array']], drawText: [['x', 'y', 'text', 'text_size']], drawImage: [[...XYWH, 'image']],
}
const CANVAS_OPS = [...new Set(API.enums.canvas)].filter((m) => /^(draw|stroke|clear|setPaint|transform)/.test(m))

function strictEnum(s, group, extra = {}, known = {}) {
  return new Proxy({ ...E[group], ...extra, ...known }, {
    get(t, k) {
      if (typeof k !== 'string') return undefined
      if (!(k in t)) s.err('@zos/ui', new Error(`${group}.${k} is not in the device types`))
      else if (k in extra) s.warn(`${group}.${k} is not in the type package (documented online); prefer prop.MORE`)
      return t[k]
    },
  })
}

function uiModule(s) {
  let seq = 1
  const propName = new Map([...Object.entries(E.prop), ...Object.entries(EXTRA_PROP), ...Object.entries(FIRMWARE_PROP)].map(([k, v]) => [v, k]))
  function make(type, param, parent) {
    const tn = nameOf('widget', type)
    if (!tn) s.err('createWidget', new Error('unknown widget type ' + String(type)))
    const w = { id: seq++, type: tn, p: { ...(param || {}) }, visible: param?.visible !== false, enable: true, listeners: new Map(), children: [], parent, dead: false, scrollY: 0 }
    check(w, w.p, 'create')
    const alive = (m) => {
      if (w.dead) s.err('widget', new Error(`${m} on a deleted ${tn}`))
      return !w.dead
    }
    const setP = (k, v) => {
      if (k === 'visible') w.visible = !!v
      else w.p[k] = v
    }
    const api = (w.api = {
      createWidget: (t, p) => {
        if (!['GROUP', 'VIEW_CONTAINER', 'VIRTUAL_CONTAINER', 'GROUP_VIEW'].includes(tn)) s.err('createWidget', new Error(tn + ' cannot hold children'))
        const c = make(t, p, w)
        w.children.push(c)
        return c.api
      },
      deleteWidget: (c) => del(c),
      setProperty(prop, v) {
        if (!alive('setProperty')) return false
        const n = propName.get(prop)
        if (!n) return s.err('setProperty', new Error('unknown property ' + String(prop))), false
        if (n === 'MORE') {
          if (!v || typeof v !== 'object') return s.err('setProperty', new Error('prop.MORE needs an object')), false
          if (tn === 'BUTTON' && ['x', 'y', 'w', 'h'].some((k) => v[k] === undefined)) s.warn('BUTTON setProperty(prop.MORE) without x, y, w, h: the docs require all four')
          for (const k in v) setP(k, v[k])
          check(w, v, 'update')
        } else if (PROP_KEY[n]) {
          setP(PROP_KEY[n], v)
          check(w, { [PROP_KEY[n]]: v }, 'update')
        } else if (tn === 'SCROLL_LIST' && n === 'UPDATE_DATA') {
          Object.assign(w.p, v)
          if (!v.on_page) w.scrollY = 0
          checkList(w)
        } else if (tn === 'SCROLL_LIST' && n === 'UPDATE_ITEM') {
          if (!w.p.data_array[v.index]) return s.err('UPDATE_ITEM', new Error('no item ' + v.index)), false
          w.p.data_array[v.index] = v.item_data
          checkList(w)
        } else w.p[n.toLowerCase()] = v
        return true
      },
      getProperty(prop) {
        const n = propName.get(prop)
        if (n === 'MORE') return { ...w.p }
        return n === 'VISIBLE' ? w.visible : w.p[PROP_KEY[n] || String(n).toLowerCase()]
      },
      setProperties: (o) => void (alive('setProperties') && Object.entries(o).forEach(([k, v]) => setP(k, v))),
      getProperties: (...n) => Object.fromEntries(n.map((k) => [k, w.p[k]])),
      setAlpha: (v) => void (alive('setAlpha') && (w.p.alpha = v)),
      setColor: (v) => void (alive('setColor') && (w.p.color = v)),
      setEnable: (v) => void (alive('setEnable') && (w.enable = !!v)),
      getId: () => w.id,
      getType: () => type,
      addEventListener(ev, f) {
        if (!alive('addEventListener')) return false
        if (!nameOf('event', ev) || typeof f !== 'function') return s.err('addEventListener', new Error('bad event or listener')), false
        if (!w.listeners.has(ev)) w.listeners.set(ev, new Set())
        w.listeners.get(ev).add(f)
        return true
      },
      removeEventListener(ev, f) {
        if (f) w.listeners.get(ev)?.delete(f)
        else if (ev !== undefined) w.listeners.delete(ev)
        else w.listeners.clear()
        return true
      },
    })
    for (const k of ['x', 'y', 'w', 'h']) Object.defineProperty(api, k, { get: () => w.p[k], set: (v) => setP(k, v) })
    Object.defineProperty(api, 'visible', { get: () => w.visible, set: (v) => setP('visible', v) })
    if (tn === 'CANVAS') {
      w.ops = []
      let paint = {}
      const add = (op, o) => {
        if (!alive(op)) return
        o = o || {}
        for (const k in o) if (typeof o[k] === 'number' && !Number.isFinite(o[k])) s.err('canvas.' + op, new Error(`${k} is ${o[k]}`))
        // The online docs and the type package describe rectangles and arcs differently; accept both.
        const need = CANVAS_NEEDS[op.replace(/^stroke(?=Rect|Arc|Circle|Ellipse|Poly)/, 'draw')]
        if (need && !need.some((form) => form.every((k) => o[k] !== undefined))) s.err('canvas.' + op, new Error('needs ' + need.map((f) => f.join(', ')).join('  or  ')))
        if (/Rect$/.test(op) && o.x1 !== undefined) o = { ...o, x: Math.min(o.x1, o.x2), y: Math.min(o.y1, o.y2), w: Math.abs(o.x2 - o.x1), h: Math.abs(o.y2 - o.y1) }
        if (/Arc$/.test(op) && o.center_x !== undefined) o = { ...o, x: o.center_x - o.radius_x, y: o.center_y - o.radius_y, w: 2 * o.radius_x, h: 2 * o.radius_y }
        if (o.data_array) o = { ...o, data_array: o.data_array.map((q) => ({ x: q.x, y: q.y })) }
        w.ops.push({ op, ...paint, ...o })
        if (w.ops.length > 20000) w.ops.shift(), s.warn('canvas holds more than 20000 operations without a clear')
      }
      for (const op of CANVAS_OPS) api[op] = (o) => add(op, o)
      api.setPaint = (o) => void (paint = { ...paint, ...o })
      api.clear = (o) => {
        if (!alive('clear')) return
        if (!o) s.warn('canvas.clear() without x, y, w, h: the docs pass a rectangle')
        if (!o || (o.x <= 0 && o.y <= 0 && o.x + o.w >= w.p.w && o.y + o.h >= w.p.h)) w.ops = []
        else add('clear', o)
      }
      if (!api.strokeRect)
        api.strokeRect = (o) => add('strokeRect', o) // in the online docs, absent from the type package
    }
    widgets.set(api, w)
    if (tn === 'SCROLL_LIST') checkList(w)
    return w
  }
  const widgets = new Map()
  // Every item has a type, every text the type shows is a string, every image exists as a name.
  function checkList(w) {
    const p = w.p, bad = (m) => s.err('SCROLL_LIST', new Error(m))
    if (p.data_count !== p.data_array.length || p.item_config_count !== p.item_config.length || p.data_type_config_count !== p.data_type_config.length) bad('a count does not match its array')
    p.data_array.forEach((d, i) => {
      const range = p.data_type_config.find((c) => i >= c.start && i <= c.end)
      const cfg = range && p.item_config.find((c) => c.type_id === range.type_id)
      if (!cfg) return bad(`item ${i} has no type`)
      for (const v of cfg.text_view) check(w, { ...v, text: d[v.key] }, `item ${i} ${v.key}`)
      for (const v of cfg.image_view) if (!d[v.key]) bad(`item ${i} has no image ${v.key}`)
    })
  }
  function check(w, p, how) {
    for (const k of ['x', 'y', 'w', 'h', 'radius', 'text_size', 'center_x', 'center_y', 'angle', 'start_angle', 'end_angle', 'alpha', 'pos_x', 'pos_y', 'color'])
      if (k in p && p[k] !== undefined && !Number.isFinite(p[k])) s.err(`${how} ${w.type}`, new Error(`${k} is ${String(p[k])}`))
    if ('text' in p && typeof p.text !== 'string') s.err(`${how} ${w.type}`, new Error(`text is ${typeof p.text}, not a string`))
    else if ('text' in p && /\b(undefined|NaN|null|Infinity)\b|\[object/.test(p.text)) s.err(`${how} ${w.type}`, new Error(`suspicious text "${p.text}"`))
  }
  const list = () => s.page.widgets
  function del(api) {
    const w = widgets.get(api)
    if (!w) return s.err('deleteWidget', new Error('not a widget')), false
    if (w.dead) return s.err('deleteWidget', new Error(`${w.type} deleted twice`)), false
    const kill = (x) => ((x.dead = true), x.children.forEach(kill))
    kill(w)
    const from = w.parent ? w.parent.children : list()
    const i = from.indexOf(w)
    if (i >= 0) from.splice(i, 1)
    return true
  }
  const px = (v) => Math.round((v * s.dev.width) / 480)
  return {
    widget: strictEnum(s, 'widget'),
    prop: strictEnum(s, 'prop', EXTRA_PROP, FIRMWARE_PROP),
    align: strictEnum(s, 'align'),
    text_style: strictEnum(s, 'text_style'),
    event: strictEnum(s, 'event'),
    createWidget(t, p) {
      const w = make(t, p, null)
      if (s.page) list().push(w)
      else s.err('createWidget', new Error('no page is open'))
      return w.api
    },
    deleteWidget: del,
    inputType: { CHAR: 1, NUM: 2, VOICE: 3 },
    createKeyboard(o) {
      if (s.keyboard) s.err('createKeyboard', new Error('a keyboard is already open'))
      if (o.inputType === undefined || typeof o.onComplete !== 'function') s.err('createKeyboard', new Error('needs inputType and onComplete'))
      s.keyboard = o
    },
    deleteKeyboard: () => void (s.keyboard = null),
    getTextLayout(text, o) {
      const wrap = o.wrapped === undefined || o.wrapped
      const l = layoutText(text, o.text_size, o.text_width, wrap && o.text_width ? 'wrap' : 'none', o.rows_max || Infinity)
      return { width: Math.ceil(Math.max(0, ...l.lines.map((x) => x.width))), height: Math.ceil(l.lines.length * o.text_size * LINE), rows: l.lines.length, result: 0, text: String(text) }
    },
    getImageInfo(p) {
      const i = pngInfo(path.join(s.assets, p))
      return i ? { width: i.w, height: i.h } : { width: 0, height: 0 }
    },
    redraw() {},
    setStatusBarVisible() {},
    updateStatusBarTitle() {},
    getRtlLayout: () => false,
    getSysFontSize: (n) => n,
    pixel: (v) => px(parseFloat(v)),
    showToast: (o) => void s.log.toasts.push(o && o.text),
    setScrollView: () => true,
    setLayerScrolling: () => true,
    createDialog: (o) => ({ show: (v) => void s.log.toasts.push(`dialog ${v ? 'shown' : 'hidden'}: ${o.title}`) }),
  }
}
export { textWidth, missingGlyphs }
