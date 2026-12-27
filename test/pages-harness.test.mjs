// The harness itself: it must notice faults, otherwise green page tests mean nothing.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Session, audit, outside, SHAPES, buildDrawList, toJob, rasterise, scenario } from '../tools/harness/render.mjs'

test('a broken page is caught', async () => {
  const s = await Session.create({ shape: 'r', scenario: { heading: 10 } })
  await s.open('tools/harness/fixtures/bad')
  await s.advance(1000)
  const a = audit(s)
  assert.match(a.clipped.join(), /"corner" leaves the screen/)
  assert.doesNotMatch(a.clipped.join(), /"fits"/)
  assert.deepEqual(a.missing, ['not-there.png'])
  assert.match(a.impure.join(), /#00ff00/)
  assert.ok(s.log.vibrations.length >= 9)
  await s.tap(240, 330)
  assert.equal(s.log.router[0].url, 'page/finder')
  assert.equal(s.log.errors.length, 0)
  await s.tap(240, 265)
  assert.match(s.log.errors[0].message, /nope is not defined/)
  await s.close()
  const r = s.resources()
  assert.deepEqual([r.timers, r.sensorsStarted, r.sensorListeners, r.handlers], [1, 1, 1, ['crown']])
})

test('an import that the watch lacks is an error', async () => {
  const s = await Session.create({ shape: 's' })
  await s.open('tools/harness/fixtures/bad-import')
  assert.match(s.log.errors[0].message, /notARealExport/)
})

test('visible-area geometry', () => {
  assert.ok(outside(SHAPES.r, [140, 140, 200, 200]) < 0)
  assert.ok(outside(SHAPES.r, [0, 0, 50, 50]) > 50)
  assert.ok(outside(SHAPES.r, [0, 0, 480, 480], 240) <= 0)
  assert.ok(outside(SHAPES.s, [0, 200, 390, 50]) <= 0)
  assert.ok(outside(SHAPES.s, [0, 200, 395, 50]) >= 5)
  assert.ok(outside(SHAPES.s, [0, 0, 60, 30]) > 0)
})

test('documented canvas forms are drawn, and checkSensor follows the scenario', async () => {
  for (const [name, compass] of [['dhaka-summer', true], ['no-compass', false]]) {
    const s = await Session.create({ shape: 'r', scenario: { ...scenario(name), setup: null } })
    await s.open('tools/harness/fixtures/canvas')
    assert.deepEqual(s.app.globalData.sensors, [compass, true])
    assert.equal(s.log.errors.length, 1)
    assert.match(s.log.errors[0].message, /needs center_x, center_y, radius/)
    const [rect, stroke, arc] = buildDrawList(s).prims[0].items
    assert.deepEqual([rect.x, rect.y, rect.w, rect.h], [100, 120, 40, 30])
    assert.deepEqual([stroke.k, stroke.w, stroke.lw], ['srect', 40, 4])
    assert.deepEqual([arc.x, arc.y, arc.w, arc.h, arc.a0, arc.a1], [190, 180, 100, 120, -90, 0])
    if (!compass) continue
    s.page.widgets[0].ops.pop() // the incomplete circle
    const out = path.join(os.tmpdir(), `nightfall-canvas-${process.pid}.png`)
    rasterise([toJob(s, out)])
    assert.ok(fs.statSync(out).size > 500)
    fs.rmSync(out)
  }
})
