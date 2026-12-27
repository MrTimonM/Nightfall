// Uploads a preview build with zeus-cli and also saves its QR code.
//   node tools/preview-qr.mjs "Amazfit Active Max"
// Writes dist/nightfall-qr.png and dist/nightfall-qr.txt. The code expires (zeus prints the date).
// NIGHTFALL_ZEUS_ENTRY replaces the CLI entry script, for testing without an upload.
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const device = process.argv[2]
const fail = (m) => {
  console.error('preview-qr: ' + m)
  process.exit(1)
}
if (!device) fail('usage: node tools/preview-qr.mjs "<device name>"')

function zeusEntry() {
  if (process.env.NIGHTFALL_ZEUS_ENTRY) return path.resolve(process.env.NIGHTFALL_ZEUS_ENTRY)
  const r = spawnSync('npm root -g', { shell: true, encoding: 'utf8' })
  const dirs = [r.stdout?.trim(), process.env.APPDATA && path.join(process.env.APPDATA, 'npm/node_modules')]
  for (const d of dirs.filter(Boolean)) {
    const pkg = path.join(d, '@zeppos/zeus-cli/package.json')
    if (!fs.existsSync(pkg)) continue
    const bin = JSON.parse(fs.readFileSync(pkg, 'utf8')).bin
    return path.join(path.dirname(pkg), typeof bin === 'string' ? bin : bin.zeus)
  }
  fail('zeus-cli not found; install it with: npm i -g @zeppos/zeus-cli')
}

const dist = path.join(ROOT, 'dist')
const txt = path.join(dist, 'nightfall-qr.txt')
const png = path.join(dist, 'nightfall-qr.png')
const tmp = path.join(dist, '.qr-url.tmp')
fs.mkdirSync(dist, { recursive: true })
// Never leave an older code behind that could be mistaken for this one.
for (const f of [txt, png, tmp]) fs.rmSync(f, { force: true })

const hook = path.join(ROOT, 'tools/harness/qr-hook.cjs')
const run = spawnSync(process.execPath, ['--require', hook, zeusEntry(), 'preview', '-t', device], {
  cwd: ROOT,
  stdio: 'inherit',
  env: { ...process.env, NIGHTFALL_QR_FILE: tmp },
})
// zeus empties dist/ in some versions, so look again now.
const url = fs.existsSync(tmp) ? fs.readFileSync(tmp, 'utf8') : ''
fs.rmSync(tmp, { force: true })
if (!url) fail(`zeus printed no QR code (exit ${run.status}). Check "zeus login", the network and the device name.`)

fs.mkdirSync(dist, { recursive: true })
fs.writeFileSync(txt, url)
const py = spawnSync('python', ['-I', path.join(ROOT, 'tools/harness/make_qr.py'), png], { input: url, encoding: 'utf8' })
if (py.status !== 0) fail('could not write the PNG: ' + (py.stderr || py.error) + '\nURL: ' + url)
console.log(py.stdout.trim())
console.log(`saved ${png}\nsaved ${txt}`)
