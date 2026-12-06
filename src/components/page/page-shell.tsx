import type { ReactNode } from 'react'

import { DaySky } from '@/features/sky/day-sky'
import { cn } from '@/lib/utils'

// The body already paints the page colour; the page stays clear so the
// sky and the seasonal snow behind it show through. The sky is as wide as
// the window, scrollbar included, so the page clips it sideways.
const SHELL_BACKGROUND_CLASS = 'flex-1 overflow-x-clip'

const WIDTH_CLASS_MAP = {
  '6xl': 'max-w-6xl',
  '7xl': 'max-w-7xl',
} as const

type PageShellProps = {
  title?: string
  /** Replaces the title and subtitle, e.g. with a page-specific title control. */
  header?: ReactNode
  breadcrumbs?: ReactNode
  subtitle?: string
  eyebrow?: string
  maxWidth?: keyof typeof WIDTH_CLASS_MAP
  children: ReactNode
  contentClassName?: string
  headerClassName?: string
  /** Extra classes for the sky behind the title, e.g. where its horizon lies. */
  skyClassName?: string
  /** Scenery hung from the top of the page, over the sky. */
  skyDecoration?: ReactNode
}

export function PageShell({
  title,
  header,
  breadcrumbs,
  subtitle,
  maxWidth = '7xl',
  children,
  contentClassName,
  headerClassName,
  skyClassName,
  skyDecoration,
}: PageShellProps) {
  return (
    <main className={SHELL_BACKGROUND_CLASS}>
      {/* Phones have no app bar, so a page opens on its large title. */}
      <section
        className={cn(
          'mx-auto w-full px-4 pt-[calc(env(safe-area-inset-top)+1.25rem)] pb-6 sm:px-6 md:pt-8',
          WIDTH_CLASS_MAP[maxWidth],
          contentClassName,
        )}
      >
        {skyDecoration}
        {/* The back link and the title sit on the sky. */}
        <div className="sky-ink relative">
          <DaySky className={skyClassName} />
          {breadcrumbs}
          <div
            className={cn(
              'flex flex-wrap items-center justify-between gap-3',
              headerClassName,
            )}
          >
            {header ?? (
              <div>
                <h1 className="type-large-title text-foreground">{title}</h1>
                {subtitle ? (
                  <p className="mt-1 type-subhead text-muted-foreground">
                    {subtitle}
                  </p>
                ) : null}
              </div>
            )}
          </div>
        </div>

        {children}
      </section>
    </main>
  )
}

export const pageShellClasses = {
  background: SHELL_BACKGROUND_CLASS,
}
