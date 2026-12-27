import { push, back } from '@zos/router'
import { cached } from '../state/app-state.js'

// Shared flag: a deep page asks the pages under it to close until Tonight is on top.
// This keeps one Tonight in the stack instead of pushing another copy.
function bag() {
  return cached('tonight-nav', () => ({ home: false }))
}

export function go(url, params) {
  push(params ? { url, params: JSON.stringify(params) } : { url })
}

export function goBack() {
  back()
}

/** From More or anything above it, return to Tonight. depth = pages between here and Tonight. */
export function goHome() {
  bag().home = true
  back()
}

/** Tonight calls this: the journey home has ended. */
export function arrived() {
  bag().home = false
}

/** Pages below another page call this on build and resume. True when closing. */
export function passHome() {
  if (!bag().home) return false
  setTimeout(back, 0)
  return true
}

export function readParams(p) {
  if (!p) return {}
  if (typeof p === 'object') return p
  try {
    return JSON.parse(p) || {}
  } catch (e) {
    return {}
  }
}
