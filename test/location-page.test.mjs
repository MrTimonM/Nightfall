// The Location page: GPS screen, typed coordinates, city search, recent places. Real page on the mocked watch.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Session, buildDrawList, scenario } from '../tools/harness/render.mjs'

const KHULNA = { id: 'city-1', name: 'Khulna', region: 'Khulna Division, Bangladesh', lat: 22.8098, lon: 89.5644, zone: { kind: 'fixed', offsetMin: 360 } }
async function open(o = {}, params) {
  const s = await Session.create({ shape: o.shape || 'r', scenario: { ...scenario(o.name || 'dhaka-summer'), ...o } })
  await s.open('location', params)
  await s.advance(100)
  return s
}
const texts = (s) => buildDrawList(s).texts.map((t) => t.text)
const has = (s, t) => texts(s).some((x) => x.includes(t))
/** Tap the control that shows this text. */
async function press(s, t) {
  const hit = buildDrawList(s).texts.find((x) => x.text === t)
  assert.ok(hit, `"${t}" is not on screen: ${texts(s)}`)
  const [x, y, w, h] = hit.rects[0]
  await s.tap(Math.round(x + w / 2), Math.round(s.reveal(y + h / 2)))
}
const saved = (s) => JSON.parse(s.store.get('nf.site'))
const backs = (s) => s.log.router.filter((r) => r.action === 'back').length
async function clean(s) {
  assert.deepEqual(s.log.errors, [])
  assert.deepEqual(s.log.warnings, [])
  await s.close()
  assert.equal(s.resources().timers, 0)
  assert.equal(s.resources().sensorsStarted, 0)
}

for (const shape of ['r', 's'])
  test(`GPS: a moving bar, then Found you, saved, and back (${shape})`, async () => {
    const s = await open({ name: 'no-site', gps: 'timeout', shape }, { gps: true })
    assert.ok(has(s, 'Finding you'))
    const bar = () => s.page.widgets.filter((w) => w.type === 'FILL_RECT').at(-1).p
    const seen = new Set()
    for (let i = 0; i < 30; i++) {
      seen.add(bar().x)
      await s.advance(70)
    }
    assert.ok(seen.size > 12, 'the bar keeps moving')
    assert.ok(has(s, '2 s'))
    await s.close()

    const f = await open({ name: 'no-site', gps: 'ok', shape }, { gps: true })
    await f.advance(4000)
    assert.equal(saved(f).source, 'gps')
    assert.equal(backs(f), 1)
    await clean(f)
  })

test('GPS: no fix explains itself, cancel stops the sensor', async () => {
  const s = await open({ name: 'no-site', gps: 'timeout' }, { gps: true })
  await press(s, 'Cancel')
  assert.equal(s.resources().sensorsStarted, 0)
  assert.ok(has(s, 'Search city'))
  await press(s, 'Use GPS')
  await s.advance(61000)
  assert.ok(has(s, 'No GPS fix'))
  assert.equal(s.store.has('nf.site'), false)
  await clean(s)
})

test('GPS: leaving the page stops the search and says so on return', async () => {
  const s = await open({ name: 'no-site', gps: 'timeout' }, { gps: true })
  s.pause()
  assert.equal(s.resources().timers, 0)
  assert.equal(s.resources().sensorsStarted, 0)
  s.resume()
  assert.ok(has(s, 'Search stopped'))
  await clean(s)
})

test('typed coordinates are confirmed, saved with an offset and remembered', async () => {
  const s = await open()
  await press(s, 'Coordinates')
  await s.type('-22.91, -68.2')
  assert.ok(has(s, '22.91° S, 68.20° W'))
  assert.ok(has(s, 'UTC-5'), 'far from the watch zone, so longitude decides')
  await press(s, '+')
  await press(s, 'Save')
  assert.deepEqual([saved(s).lat, saved(s).lon, saved(s).zone.offsetMin, backs(s)], [-22.91, -68.2, -240, 1])
  await s.close()
  await s.open('location')
  assert.ok(has(s, 'Recent'))
  await press(s, 'Clear recent')
  assert.ok(!has(s, 'Recent'))
  await clean(s)
})

test('unusable coordinates show how to type them; cancel changes nothing', async () => {
  const s = await open()
  const before = s.store.get('nf.site')
  await press(s, 'Coordinates')
  await s.type('123')
  assert.ok(has(s, 'Type latitude'))
  await press(s, 'Coordinates')
  await s.type(null)
  assert.equal(s.store.get('nf.site'), before)
  await clean(s)
})

test('city search: typed name goes to the phone, a result is saved with its zone', async () => {
  const s = await open({ request: async () => ({ ok: 1, p: [KHULNA] }) })
  await press(s, 'Search city')
  await s.type('khulna')
  assert.ok(has(s, 'Searching'))
  await s.advance(500)
  assert.deepEqual(s.log.requests.map((r) => r.data), [{ method: 'places', params: { q: 'khulna' } }])
  assert.ok(has(s, 'Khulna Division, Bangladesh'))
  assert.ok(has(s, 'Open-Meteo.com'))
  await press(s, 'Khulna')
  assert.deepEqual([saved(s).name, saved(s).source, saved(s).zone], ['Khulna', 'city', { kind: 'fixed', offsetMin: 360 }])
  assert.equal(backs(s), 1)
  await clean(s)
})

test('city search: unknown zone asks for the offset; coordinates typed there work too', async () => {
  const s = await open({ request: async () => ({ ok: 1, p: [{ ...KHULNA, zone: null }] }) })
  await press(s, 'Search city')
  await s.type('khulna')
  await s.advance(500)
  await press(s, 'Khulna')
  assert.ok(has(s, 'Time zone there'))
  await press(s, 'Save')
  assert.equal(saved(s).name, 'Khulna')
  await s.close()
  await s.open('location')
  await press(s, 'Search city')
  await s.type('10, 20')
  assert.ok(has(s, '10.00° N, 20.00° E'))
  await clean(s)
})

test('city search: nothing found, no phone, silent phone, cancel', async () => {
  let reply = async () => ({ ok: 1, p: [] })
  const s = await open({ request: (d) => reply(d) })
  const search = async (ms) => {
    await press(s, 'Search city')
    await s.type('atlantis')
    await s.advance(ms)
  }
  await search(500)
  assert.ok(has(s, 'Nothing found'))
  await s.close()
  await s.open('location')
  reply = async () => { throw new Error('gone') }
  await search(500)
  assert.ok(has(s, 'Phone not reachable'))
  reply = () => new Promise(() => {})
  await search(21000)
  assert.ok(has(s, 'Phone not reachable'))
  await search(400)
  await press(s, 'Cancel')
  assert.ok(has(s, 'Search city'))
  await s.advance(30000)
  assert.ok(!has(s, 'Phone not reachable'), 'a cancelled search stays silent')
  await clean(s)
})
