// Behaviour of the finder and preview pages on the mocked watch.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Session, buildDrawList, scenario } from '../tools/harness/render.mjs'

const UTC_0210 = Date.UTC(2027, 5, 14, 20, 10) // 02:10 in Dhaka
const start = (name, shape = 'r') => Session.create({ shape, scenario: scenario(name) })
const texts = (s) => buildDrawList(s).texts.map((t) => t.text)
const has = (s, re) => assert.ok(texts(s).some((t) => re.test(t)), `${re} not in ${texts(s).join(' | ')}`)
const lacks = (s, re) => assert.ok(!texts(s).some((t) => re.test(t)), `${re} in ${texts(s).join(' | ')}`)
const chartOps = (s) => s.page.widgets.find((w) => w.type === 'CANVAS').ops
const count = (ops) => ops.reduce((n, o) => ((n[o.op] = (n[o.op] || 0) + 1), n), {})

for (const [name, want] of [
  ['dhaka-summer', /^LIVE$/], ['aligned', /^Facing core$/], ['uncalibrated', /figure 8/], ['stale', /^STALE$/],
  ['no-compass', /^Face south$/], ['demo', /^DEMO$/], ['dhaka-winter', /^Next rise \d\d:\d\d$/],
  ['daylight', /^Sky too bright$/], ['flagstaff', /^APPROX$/], ['no-site', /^Set a location$/],
])
  test(`finder: ${name}`, async () => {
    const s = await start(name)
    await s.open('finder')
    await s.advance(scenario(name).settle)
    has(s, want)
    if (!['dhaka-summer', 'aligned'].includes(name)) lacks(s, /^LIVE$/)
    assert.deepEqual(s.log.errors, [])
    await s.close()
  })

test('demo: buttons and dragging turn the heading until it faces the core', async () => {
  const s = await start('demo')
  await s.open('finder')
  await s.advance(500)
  has(s, /^40° right$/)
  for (let i = 0; i < 5; i++) await s.tap(376, 398)
  await s.advance(1500)
  has(s, /^Facing core$/)
  assert.equal(s.log.vibrations.length, 1)
  await s.drag(200, 200, 300, 200)
  await s.advance(300)
  has(s, /^35° left$/)
  await s.close()
})

test('demo: turning the wrist right steers the heading, without buttons', async () => {
  let dps = 0
  const s = await Session.create({ shape: 'r', scenario: { ...scenario('demo'), gyro: () => dps } })
  await s.open('finder')
  await s.advance(2000)
  has(s, /^40° right$/)
  has(s, /^Turn your wrist$/)
  lacks(s, /^[<>]$/)
  dps = -40 // clockwise seen from above
  await s.advance(1000)
  dps = 0.8 // resting noise must not drift
  await s.advance(1500)
  has(s, /^Facing core$/)
  assert.equal(s.log.vibrations.length, 1)
  dps = 40
  await s.advance(1000)
  dps = 0
  await s.advance(300)
  has(s, /° right$/)
  await s.close()
  assert.equal(s.resources().sensorsStarted, 0)
  assert.equal(s.resources().sensorListeners, 0)
  assert.deepEqual(s.log.errors, [])
})

test('demo: a gyroscope that never reports falls back to buttons', async () => {
  const s = await Session.create({ shape: 'r', scenario: { ...scenario('demo'), gyro: 'silent' } })
  await s.open('finder')
  await s.advance(2500)
  has(s, /^>$/)
  await s.tap(376, 398)
  await s.advance(300)
  has(s, /^32° right$/)
  await s.close()
})

test('live guidance never starts the gyroscope', async () => {
  const s = await Session.create({ shape: 'r', scenario: { ...scenario('dhaka-summer'), gyro: () => -40 } })
  await s.open('finder')
  await s.advance(1000)
  assert.equal(s.resources().sensorsStarted, 1) // the compass
  await s.close()
})

test('a tap opens and closes the details', async () => {
  const s = await start('dhaka-summer')
  await s.open('finder')
  await s.advance(500)
  await s.tap(240, 200)
  has(s, /^Core at 176° true$/)
  has(s, /^Core altitude 37°$/)
  await s.tap(240, 200)
  has(s, /right$/)
  await s.close()
})

for (const shape of ['r', 's'])
  test(`preview: buttons, crown, ruler and Now (${shape})`, async () => {
    const s = await start('dhaka-summer', shape)
    await s.open('preview', { utc: UTC_0210 })
    await s.advance(500)
    has(s, /^PREVIEW$/)
    has(s, /^02:10$/)
    const k = s.dev.width / 480
    const at = (x, y) => [Math.round(x * k), Math.round(y * k)]
    const plus = shape === 'r' ? at(370, 390) : at(424, 498)
    const minus = shape === 'r' ? at(110, 390) : at(56, 498)
    const now = shape === 'r' ? at(420, 316) : at(436, 424)
    const y = shape === 'r' ? 437 : 504
    await s.tap(...plus)
    has(s, /^02:20$/)
    await s.tap(...minus)
    await s.tap(...minus)
    has(s, /^02:00$/)
    s.crown(-1) // the system reports clockwise, which means later, as negative degrees
    has(s, /^02:10$/)
    await s.drag(...at(300, y), ...at(180, y)) // 120 units = 10 steps forward
    has(s, /^03:50$/)
    await s.drag(...at(240, y), ...at(312, y))
    has(s, /^02:50$/)
    await s.advance(500)
    await s.tap(...now)
    has(s, /^NOW$/)
    has(s, /^00:00$/)
    lacks(s, /^PREVIEW$/)
    assert.deepEqual(s.log.errors, [])
    await s.close()
  })

test('the back swipe is eaten only for a touch that began on the ruler', async () => {
  const s = await start('dhaka-summer')
  await s.open('preview')
  await s.advance(1000)
  assert.equal(s.handlers.gesture(), false)
  await s.drag(240, 437, 300, 437)
  assert.equal(s.handlers.gesture(), true)
  await s.advance(1000)
  assert.equal(s.handlers.gesture(), false)
  await s.close()
})

test('a requested rise shows the core up, not just below the horizon', async () => {
  const s = await start('dhaka-winter')
  await s.open('finder')
  await s.advance(1500)
  await s.tap(240, 430)
  const nav = s.log.router[s.log.router.length - 1]
  assert.match(nav.url, /preview/)
  await s.close()
  await s.open('preview', nav.params)
  await s.advance(500)
  has(s, /^Galactic core$/)
  await s.close()
})

test('scrubbing draws the light chart only, then one full chart at rest', async (t) => {
  const s = await start('dhaka-summer')
  await s.open('preview', { utc: UTC_0210 })
  await s.advance(1000)
  const full = chartOps(s).length
  t.diagnostic(`full frame: ${full} calls ${JSON.stringify(count(chartOps(s)))}`)
  for (let i = 0; i < 12; i++) {
    s.crown(1)
    await s.advance(60)
  }
  const light = chartOps(s).length
  t.diagnostic(`scrub frame: ${light} calls ${JSON.stringify(count(chartOps(s)))}`)
  assert.ok(light < full * 0.6)
  assert.ok(full < 700)
  await s.advance(400)
  assert.ok(chartOps(s).length > light)
  await s.close()
})
