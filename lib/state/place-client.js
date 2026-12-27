// City search through the phone. pageThis must be a ZML BasePage instance.
// Only the text the user typed is sent, and only when they search.

const REQUEST_MS = 18000
// ZML's own timeout starts after the phone answers the handshake, so with no phone it never fires.
const GIVE_UP_MS = 20000

const MESSAGES = {
  phone_unreachable: 'Phone not reachable. Open the Zepp app and try again, or type coordinates.',
  offline: 'Your phone is offline. You can type coordinates instead.',
  timeout: 'The search took too long. Try again.',
  rate_limited: 'City search is busy. Try later, or type coordinates.',
  bad_response: 'City search is not available now. You can type coordinates instead.',
}

/** cb(message, places) is called once, later, unless cancelled. places may be empty. */
export function searchPlaces(pageThis, text, cb) {
  let done = false
  const finish = (code, places) => {
    if (done) return
    done = true
    clearTimeout(timer)
    cb(code ? MESSAGES[code] || MESSAGES.bad_response : '', places || [])
  }
  const timer = setTimeout(() => finish('phone_unreachable'), GIVE_UP_MS)
  let reply
  try {
    reply = Promise.resolve(pageThis.request({ method: 'places', params: { q: text } }, { timeout: REQUEST_MS }))
  } catch (e) {
    reply = Promise.reject(e)
  }
  reply.then(
    (r) => {
      if (r && r.ok === 1 && Array.isArray(r.p)) finish('', r.p)
      else finish((r && r.e) || 'bad_response')
    },
    () => finish('phone_unreachable'),
  )
  return {
    cancel() {
      done = true
      clearTimeout(timer)
    },
  }
}
