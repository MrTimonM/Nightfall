// Resolves device modules to mocks and gives every opened page its own fresh module graph,
// as on the watch (each page is a separate bundle).
import { registerHooks } from 'node:module'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const ROOT_URL = pathToFileURL(ROOT + path.sep).href

/** Public names of each '@zos/*' module, read from the official type package. */
export const API = readApi()
function readApi() {
  const src = fs.readFileSync(path.join(ROOT, 'node_modules/@zeppos/device-types/dist/index.d.ts'), 'utf8')
  const api = {}
  let cur = null
  for (const line of src.split(/\r?\n/)) {
    let m
    if ((m = /^declare module '([^']+)'/.exec(line))) cur = api[m[1]] = new Map()
    else if (cur && (m = /^ {2,4}(?:export )?(const|function|class) (\w+)/.exec(line))) cur.set(m[2], m[1])
  }
  const members = (iface) => {
    const at = src.search(new RegExp(`interface ${iface}(?= |\\{)[^{]*\\{`))
    if (at < 0) return []
    let i = src.indexOf('{', at), d = 0, out = ''
    for (; i < src.length; i++) {
      const c = src[i]
      if (c === '{') d++
      if (d === 1 && c !== '{' && c !== '}') out += c
      if (c === '}' && --d === 0) break
    }
    out = out.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\([^()]*\)/g, '')
    return [...out.matchAll(/^\s*(?:readonly\s+)?(\w+)\??\s*[:(]?/gm)].map((x) => x[1])
  }
  // The type package declares these on the namespace interfaces instead of as module exports.
  for (const n of [...members('IHmUIExtensionFunction'), ...members('IHmUIFunction')]) if (!api['@zos/ui'].has(n)) api['@zos/ui'].set(n, 'function')
  // Used with createKeyboard; confirmed on the Active Max firmware.
  if (!api['@zos/ui'].has('inputType')) api['@zos/ui'].set('inputType', 'const')
  api.enums = {
    widget: members('IHmUIWidgetType'),
    prop: members('IHmUIPropertyType'),
    align: members('IHmUIAlign'),
    text_style: members('IHmUIWrapTextStyle'),
    event: members('IHmUIEventType'),
    canvas: members('CanvasWidget').concat(['setPaint']),
  }
  return api
}

const ZML = { '@zeppos/zml/base-page': ['BasePage'], '@zeppos/zml/base-app': ['BaseApp'], '@zeppos/zml/base-side': ['BaseSideService'] }
// Shadowed per page: controllable clock/timers, plus names that do not exist on the watch.
const PRELUDE = ['Page', 'App', 'AppSideService', 'getApp', 'Date', 'setTimeout', 'setInterval', 'clearTimeout', 'clearInterval']
const ABSENT = ['Intl', 'process', 'require', 'Buffer', 'window', 'document', 'fetch', 'performance', 'structuredClone', 'setImmediate', 'navigator', 'localStorage', 'sessionStorage']

const sources = new Map()
function deviceSource(file) {
  const mtime = fs.statSync(file).mtimeMs
  const hit = sources.get(file)
  if (hit && hit.mtime === mtime) return hit.code
  const src = fs.readFileSync(file, 'utf8')
  const declared = (n) => new RegExp(`(import[^;'"]*\\b${n}\\b[^;'"]*from)|\\b(const|let|var|function|class)\\s+${n}\\b`).test(src)
  const env = PRELUDE.filter((n) => !declared(n))
  const none = ABSENT.filter((n) => !declared(n))
  const code = `const {${env}}=globalThis.__zosRuns.get(__ID__).env;const ${none.map((n) => n + '=undefined').join(',')};` + src
  sources.set(file, { mtime, code })
  return code
}

globalThis.__zosRuns ??= new Map()
const runOf = (url) => /[?&]zrun=(\d+)/.exec(url || '')?.[1]

registerHooks({
  resolve(spec, ctx, next) {
    const run = runOf(ctx.parentURL)
    if (run) {
      if (spec.startsWith('@zos/') || ZML[spec]) {
        if (!ZML[spec] && !API[spec]) throw new Error(`Unknown device module ${spec}`)
        return { url: `zosmock:${spec}?zrun=${run}`, shortCircuit: true }
      }
      if (!spec.startsWith('.') && !spec.startsWith('file:')) throw new Error(`Device code imports non-device module "${spec}"`)
      const r = next(spec, ctx)
      if (r.url.startsWith(ROOT_URL)) return { ...r, url: r.url.replace(/[?#].*$/, '') + `?zrun=${run}`, format: 'module', shortCircuit: true }
      return r
    }
    return next(spec, ctx)
  },
  load(url, ctx, next) {
    const run = runOf(url)
    if (run && url.startsWith('zosmock:')) {
      const spec = url.slice(8).replace(/\?.*$/, '')
      const names = ZML[spec] || [...API[spec].keys()]
      return {
        format: 'module',
        shortCircuit: true,
        source: `const m=globalThis.__zosRuns.get(${run}).module(${JSON.stringify(spec)});` + names.map((n) => `export const ${n}=m[${JSON.stringify(n)}];`).join(''),
      }
    }
    if (run && url.startsWith(ROOT_URL)) {
      const file = fileURLToPath(url.replace(/\?.*$/, ''))
      return { format: 'module', shortCircuit: true, source: deviceSource(file).replace('__ID__', run) }
    }
    return next(url, ctx)
  },
})

export function importDevice(rel, runId) {
  return import(pathToFileURL(path.join(ROOT, rel)).href + `?zrun=${runId}`)
}
