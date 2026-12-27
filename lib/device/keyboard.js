// The watch's own keyboard. One at a time; close() is safe to call at any moment.
import { createKeyboard, deleteKeyboard, inputType } from '@zos/ui'

let open = false

export function closeKeyboard() {
  if (!open) return
  open = false
  try {
    deleteKeyboard()
  } catch (e) {}
}

/** onText(text) gets the trimmed text after the keyboard is gone. Nothing is called on cancel. */
export function askText(o) {
  closeKeyboard()
  open = true
  try {
    createKeyboard({
      inputType: o.numeric ? inputType.NUM : inputType.CHAR,
      text: o.text || '',
      onComplete: (w, r) => {
        if (!open) return
        closeKeyboard()
        const text = String((r && r.data) || '').trim()
        if (text) o.onText(text)
      },
      onCancel: closeKeyboard,
    })
  } catch (e) {
    open = false
    if (o.onFail) o.onFail()
  }
}
