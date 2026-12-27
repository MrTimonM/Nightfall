// node --require hook: records the URL that zeus-cli prints as a terminal QR code. Changes nothing on disk in the CLI.
const Module = require('node:module')
const fs = require('node:fs')

const load = Module._load
Module._load = function (request, ...rest) {
  const m = load.call(this, request, ...rest)
  if (request === 'qrcode-terminal' && m && typeof m.generate === 'function' && !m.__nightfall) {
    const generate = m.generate
    m.__nightfall = true
    m.generate = function (url, ...a) {
      if (process.env.NIGHTFALL_QR_FILE) fs.writeFileSync(process.env.NIGHTFALL_QR_FILE, String(url))
      return generate.call(this, url, ...a)
    }
  }
  return m
}
