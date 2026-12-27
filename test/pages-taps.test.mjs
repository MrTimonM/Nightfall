// Presses everything that can be pressed and follows each route.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { Session, buildDrawList, scenario, ROOT } from '../tools/harness/render.mjs'

const PAGES = JSON.parse(fs.readFileSync(path.join(ROOT, 'app.json'), 'utf8')).targets.common.module.page.pages

async function open(page, shape, name) {
  const s = await Session.create({ shape, scenario: scenario(name) })
  await s.open(page)
  await s.advance(600)
  return s
}
const targets = (s) => buildDrawList(s).hits.filter((h) => h.enable !== false && (h.click || h.widget.listeners.size))

for (const page of PAGES)
  for (const shape of ['r', 's'])
    test(`${page} on ${shape}: every control works and leads to a real page`, async () => {
      const bad = new Set()
      let pressed = 0
      for (const name of ['dhaka-summer', 'dhaka-winter', 'no-site', 'demo']) {
        const probe = await open(page, shape, name)
        const n = targets(probe).length
        await probe.close()
        for (let i = 0; i < n; i++) {
          const s = await open(page, shape, name)
          const max = Math.max(0, buildDrawList(s).contentHeight - s.dev.height)
          const at = targets(s)[i]
          if (!at) {
            bad.add(`${name}: control ${i} is not there every time`)
            continue
          }
          const cy = at.y + at.h / 2
          s.page.scrollY = Math.max(0, Math.min(max, cy - s.dev.height / 2))
          const what = await s.tap(Math.round(at.x + at.w / 2), Math.round(cy - s.page.scrollY))
          pressed++
          await s.advance(900)
          for (const e of s.log.errors) bad.add(`${name}, ${what}: ${e.where}: ${e.message}`)
          for (const r of s.log.router.filter((x) => x.url)) {
            const url = r.url.replace(/\.js$/, '')
            if (!PAGES.includes(url)) bad.add(`${name}, ${what}: route to unknown page ${r.url}`)
            else {
              await s.close()
              const before = s.log.errors.length
              await s.open(url, r.params)
              await s.advance(600)
              for (const e of s.log.errors.slice(before)) bad.add(`${name}, ${what} -> ${url}: ${e.where}: ${e.message}`)
              if (!s.page.widgets.length) bad.add(`${name}, ${what} -> ${url}: nothing drawn`)
            }
          }
          await s.close()
        }
      }
      assert.ok(pressed > 0, 'no control found')
      assert.deepEqual([...bad], [])
    })
