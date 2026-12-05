import { useState } from 'react'

/**
 * Whether a form differs from how it opened. `opened` names the open form,
 * or is null while it is closed or still loading; each time it changes, the
 * current `signature` (the form's fields, serialized) becomes the starting
 * point that later edits are compared with.
 */
export function useUnsavedChanges(signature: string, opened: string | null) {
  const [start, setStart] = useState({ opened, signature })
  if (start.opened !== opened) {
    setStart({ opened, signature })
    return false
  }
  return opened !== null && signature !== start.signature
}
