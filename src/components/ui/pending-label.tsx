import type { ReactNode } from 'react'

import { cn } from '@/lib/utils'

/**
 * A button label that changes while its action runs ("Create" → "Creating…").
 * Both labels share one cell, so the button is as wide as the longer one in
 * either state and nothing beside it moves. Only the current label is named.
 */
export function PendingLabel({
  pending,
  children,
  busy,
}: {
  pending: boolean
  children: ReactNode
  busy: ReactNode
}) {
  return (
    <span className="inline-grid *:col-start-1 *:row-start-1">
      <span
        aria-hidden={pending || undefined}
        className={cn(pending && 'invisible')}
      >
        {children}
      </span>
      <span
        aria-hidden={!pending || undefined}
        className={cn(!pending && 'invisible')}
      >
        {busy}
      </span>
    </span>
  )
}
