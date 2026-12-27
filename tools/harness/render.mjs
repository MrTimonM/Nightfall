// Renders a real Nightfall page on a mocked watch. Development render, not a device capture.
//   node tools/harness/render.mjs <page> --shape r|s --scenario <name> [--params json] [--red]
//     [--tap x,y] [--drag x1,y1,x2,y2] [--crown n] [--gesture up] [--scroll dy] [--type text] [--advance ms] [--pause] [--resume]
//     [--follow] [--full] --out file.png
// Actions run in the order given. Coordinates are device pixels.
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { Session, SHAPES } from './session.mjs'
import { buildDrawList, audit, outside } from './drawlist.mjs'
import { scenario, SCENARIOS } from './scenarios.mjs'
import { ROOT } from './loader.mjs'
import { FONT_PATH } from './media.mjs'

export { Session, SHAPES, buildDrawList, audit, outside, scenario, SCENARIOS, ROOT }

export function toJob(s, out, full = false) {
  const y = s.page.scrollY
  if (full) s.page.scrollY = 0
  const d = buildDrawList(s)
  if (full) s.page.scrollY = y
  let prims = d.prims
  if (!full && y) prims = [{ k: 'layer', x: 0, y: -y, w: s.dev.width, h: d.contentHeight, alpha: 255, items: prims }]
  return { out: path.resolve(out), w: s.dev.width, h: full ? d.contentHeight : s.dev.height, round: s.dev.round, corner: 48, mask: !full, prims, font: FONT_PATH }
}

export function rasterise(jobs) {
  for (const j of jobs) fs.mkdirSync(path.dirname(j.out), { recursive: true })
  const r = spawnSync('python', ['-I', path.join(ROOT, 'tools/harness/raster.py')], { input: JSON.stringify({ jobs }), maxBuffer: 1 << 26 })
  if (r.status !== 0) throw new Error('raster.py failed: ' + (r.stderr || r.error))
}

async function main(argv) {
  const o = { shape: 'r', scenario: 'dhaka-summer', actions: [] }
  let page
  const nums = (v) => v.split(',').map(Number)
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (!a.startsWith('--')) page = a.replace(/^page\//, '').replace(/\.js$/, '')
    else if (['--red', '--full', '--follow'].includes(a)) o[a.slice(2)] = true
    else if (['--pause', '--resume'].includes(a)) o.actions.push([a.slice(2)])
    else if (['--tap', '--drag', '--crown', '--gesture', '--scroll', '--advance', '--type'].includes(a)) o.actions.push([a.slice(2), argv[++i]])
    else if (['--shape', '--scenario', '--params', '--out'].includes(a)) o[a.slice(2)] = argv[++i]
    else throw new Error('Unknown option ' + a)
  }
  if (!page || !SHAPES[o.shape]) throw new Error('Usage: render.mjs <page> --shape r|s --scenario <name> --out file.png')
  const sc = scenario(o.scenario)
  const s = await Session.create({ shape: o.shape, scenario: sc, red: o.red })
  await s.open(page, o.params)
  await s.advance(sc.settle)
  const actions = []
  let pushed = s.log.router.length
  for (const [k, v] of o.actions) {
    let r
    if (k === 'tap') r = await s.tap(...nums(v))
    else if (k === 'drag') r = await s.drag(...nums(v))
    else if (k === 'crown') r = s.crown(+v)
    else if (k === 'gesture') r = s.gesture(v)
    else if (k === 'scroll') r = s.scroll(+v)
    else if (k === 'type') await s.type(v)
    else if (k === 'advance') await s.advance(+v)
    else s[k]()
    actions.push({ [k]: v ?? true, hit: r ?? null })
    const nav = s.log.router[s.log.router.length - 1]
    if (o.follow && s.log.router.length > pushed && nav.url) {
      await s.close()
      await s.open(nav.url.replace(/\.js$/, ''), nav.params)
      await s.advance(sc.settle)
    }
    pushed = s.log.router.length
  }
  if (o.out) rasterise([toJob(s, o.out, o.full)])
  const a = audit(s)
  if (!o.red) delete a.impure
  for (const k of Object.keys(a)) if (!a[k].length) delete a[k]
  const L = s.log
  const errors = [...L.errors, ...(a.missing || []).map((m) => ({ where: 'assets', message: 'missing image ' + m }))]
  delete a.missing
  const res = { page: s.page.name, shape: o.shape, scenario: o.scenario, out: o.out || null, errors, router: L.router, vibrations: L.vibrations, sensors: L.sensors, actions, audit: a, warnings: L.warnings }
  for (const k of ['toasts', 'requests', 'console']) if (L[k].length) res[k] = L[k]
  console.log(JSON.stringify(res, null, 1))
  if (errors.length) process.exitCode = 1
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  main(process.argv.slice(2)).catch((e) => {
    console.log(JSON.stringify({ errors: [{ where: 'harness', message: String(e.stack || e) }] }, null, 1))
    process.exitCode = 2
  })
