// Builds every page of app.json on a mocked watch, in every situation, and inspects what it would draw.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { Session, audit, scenario, SCENARIOS, ROOT } from '../tools/harness/render.mjs'

const PAGES = JSON.parse(fs.readFileSync(path.join(ROOT, 'app.json'), 'utf8')).targets.common.module.page.pages
const NAMES = Object.keys(SCENARIOS)

async function openPage(page, shape, name, red) {
  const sc = scenario(name)
  const s = await Session.create({ shape, scenario: sc, red })
  await s.open(page)
  await s.advance(sc.settle)
  return s
}

for (const page of PAGES)
  for (const shape of ['r', 's'])
    test(`${page} on ${shape}: all scenarios, normal and red`, async (t) => {
      const problems = new Map()
      const add = (kind, what, where) => {
        const k = `${kind}: ${what}`
        if (!problems.has(k)) problems.set(k, [])
        problems.get(k).push(where)
      }
      for (const name of NAMES)
        for (const red of [false, true]) {
          const where = name + (red ? '/red' : '')
          const s = await openPage(page, shape, name, red)
          for (const e of s.log.errors) add('error', `${e.where}: ${e.message}`, where)
          if (!s.page?.widgets.length) add('error', 'the page drew nothing', where)
          else {
            const a = audit(s)
            for (const m of a.missing) add('missing image', m, where)
            for (const m of a.clipped) add('clipped', m, where)
            for (const m of a.overflow) add('overflow', m, where)
            if (red) for (const m of a.impure) add('green/blue in red mode', m, where)
          }
          await s.close()
        }
      const report = [...problems].map(([k, w]) => `${k}  [${w.length > 4 ? w.length + ' cases, e.g. ' + w[0] : w.join(', ')}]`)
      assert.equal(report.length, 0, `\n${report.join('\n')}`)
    })
