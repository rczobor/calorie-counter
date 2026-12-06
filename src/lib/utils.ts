import { clsx, type ClassValue } from 'clsx'
import type { KeyboardEvent } from 'react'
import { twMerge } from 'tailwind-merge'

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

/**
 * An Enter press that is not confirming an input method's composition (the
 * candidate picker for Japanese, Chinese or Korean), so a field's own Enter
 * action doesn't fire mid-word. Safari can end the composition before the
 * confirming keydown arrives, so `keyCode` 229 is checked too.
 */
export function isPlainEnter(event: KeyboardEvent<HTMLElement>) {
  return (
    event.key === 'Enter' &&
    !event.nativeEvent.isComposing &&
    event.keyCode !== 229
  )
}
