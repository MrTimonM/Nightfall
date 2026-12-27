// Page exit, vibration honesty and separation of preview time from live time.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { Session, buildDrawList, scenario, ROOT } from '../tools/harness/render.mjs'

const PAGES = JSON.parse(fs.readFileSync(path.join(ROOT, 'app.json'), 'utf8')).targets.common.module.page.pages
const start = (name, shape = 'r') => Session.create({ shape, scenario: scenario(name) })
const texts = (s) => buildDrawList(s).texts.map((t) => t.text)

function assertReleased(s, what) {
  const r = s.resources()
  assert.deepEqual(
    { timers: r.timers, sensorsStarted: r.sensorsStarted, sensorListeners: r.sensorListeners, handlers: r.handlers, display: r.display },
    { timers: 0, sensorsStarted: 0, sensorListeners: 0, handlers: [], display: { bright: false, palm: false, drop: false } },
    `${what}: ${r.detail.join('; ')}`,
  )
}

for (const shape of ['r', 's'])
  test(`finder opened and closed 20 times holds nothing (${shape})`, async () => {
    const s = await start('dhaka-summer', shape)
    for (let i = 1; i <= 20; i++) {
      await s.open('finder')
      await s.advance(700)
      if (i % 3 === 0) {
        s.pause()
        await s.advance(200)
        s.resume()
        await s.advance(200)
      }
      await s.close()
      assertReleased(s, `after close ${i}`)
    }
    const before = s.log.vibrations.length
    await s.advance(20000)
    assert.equal(s.log.vibrations.length, before, 'vibration after the page closed')
    assert.deepEqual(s.log.errors, [])
  })

test('finder releases sensors while suspended and reacquires on resume', async () => {
  const s = await start('dhaka-summer')
  await s.open('finder')
  await s.advance(1000)
  assert.equal(s.resources().sensorsStarted, 1, 'the compass runs in the foreground')
  s.pause()
  await s.advance(500)
  assert.equal(s.resources().sensorsStarted, 0, 'the compass stops on pause')
  s.resume()
  await s.advance(1000)
  assert.equal(s.resources().sensorsStarted, 1, 'exactly one compass after resume')
  await s.close()
  assertReleased(s, 'after close')
  assert.deepEqual(s.log.errors, [])
})

test('every page releases timers, sensors and input handlers on exit', async () => {
  const bad = []
  for (const page of PAGES)
    for (const name of ['dhaka-summer', 'no-site', 'demo', 'cloudy']) {
      const s = await start(name)
      await s.open(page)
      await s.advance(400)
      await s.close()
      try {
        assertReleased(s, `${page} ${name}`)
      } catch (e) {
        bad.push(`${page} ${name}: ${JSON.stringify(s.resources())}`)
      }
    }
  assert.deepEqual(bad, [])
})

for (const [name, expected] of [['uncalibrated', 0], ['stale', 0], ['no-compass', 0], ['aligned', 1]])
  test(`finder vibrates ${expected} times when ${name}`, async () => {
    const s = await start(name)
    await s.open('finder')
    await s.advance(scenario(name).settle + 6000)
    assert.equal(s.log.vibrations.length, expected, JSON.stringify(s.log.vibrations))
    assert.deepEqual(s.log.errors, [])
    await s.close()
  })

for (const shape of ['r', 's'])
  test(`scrubbing the preview does not change the finder's clock (${shape})`, async () => {
    const plain = await start('dhaka-summer', shape)
    const other = await start('dhaka-summer', shape)
    await other.open('preview')
    await other.advance(500)
    const before = texts(other)
    const { width: w, height: h } = other.dev
    for (let i = 0; i < 4; i++) await other.drag(w * 0.7, h * 0.86, w * 0.3, h * 0.86)
    if (JSON.stringify(texts(other)) === JSON.stringify(before)) other.crown(18)
    await other.advance(500)
    assert.notDeepEqual(texts(other), before, 'the preview time moved')
    assert.deepEqual(other.log.errors, [])
    await other.close()
    // Same real instant for both watches, one of which has scrubbed a preview.
    await plain.advance(other.now - plain.now)
    for (const s of [plain, other]) {
      await s.open('finder')
      await s.advance(1500)
    }
    assert.deepEqual(texts(other), texts(plain))
    assert.ok(texts(plain).some((t) => /Look up \d+/.test(t)), texts(plain).join(' | '))
  })
