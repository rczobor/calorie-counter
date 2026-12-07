import { useEffect, useSyncExternalStore } from 'react'

import { SKY_STATUS_BAR, refreshSky, skyAt } from '@/features/sky/sky'
import { cn } from '@/lib/utils'

/** Keeps the sky's hour current while the app stays open. */
export function SkyClock() {
  useEffect(() => {
    refreshSky()
    const timer = window.setInterval(refreshSky, 60_000)
    return () => window.clearInterval(timer)
  }, [])
  return null
}

function subscribeMinute(onChange: () => void) {
  const timer = window.setInterval(onChange, 60_000)
  return () => window.clearInterval(timer)
}

function phaseNow() {
  const now = new Date()
  return skyAt(now.getHours() + now.getMinutes() / 60)
}

// <html>'s classes: `dark` for the app's own theme, which next-themes sets
// and which can differ from the phone's setting, and `winter` while it
// snows. Unknown until the page is running.
function subscribeRootClass(onChange: () => void) {
  const observer = new MutationObserver(onChange)
  observer.observe(document.documentElement, { attributeFilter: ['class'] })
  return () => observer.disconnect()
}

/**
 * The colours for the installed app's status bar, a solid bar iOS paints
 * from theme-color: the top of this hour's sky, greyed while it snows, or
 * of the night sky in the app's dark theme. Once the app's own theme is
 * known, both media variants take that theme's colour, so a dark app on a
 * light phone never gets a light bar.
 */
export function useStatusBarColors() {
  const phase = useSyncExternalStore<ReturnType<typeof skyAt>>(
    subscribeMinute,
    phaseNow,
    () => 'day',
  )
  const appDark = useSyncExternalStore<boolean | null>(
    subscribeRootClass,
    () => document.documentElement.classList.contains('dark'),
    () => null,
  )
  const winter = useSyncExternalStore(
    subscribeRootClass,
    () => document.documentElement.classList.contains('winter'),
    () => false,
  )
  // Once the app's theme is known these colours are final, so the sky
  // script's early tag can go (see sky.ts).
  useEffect(() => {
    if (appDark !== null)
      document.querySelector('meta[data-sky-status-bar]')?.remove()
  }, [appDark])
  const light = SKY_STATUS_BAR[winter ? 'winter' : 'light'][phase]
  const { dark } = SKY_STATUS_BAR
  if (appDark === null) return { light, dark }
  const color = appDark ? dark : light
  return { light: color, dark: color }
}

/**
 * The sky behind a page's title. It follows the clock (see `skyAt`): its
 * colours, with stars at night, ending in a horizon of the page's own
 * colour. The app's dark theme keeps the night sky all day, filling the
 * whole window behind the page with no horizon of its own. In winter the
 * horizon is a snowbank under drifting clouds that hide the stars: both are
 * drawn, and the `winter` class the season
 * script sets before the first paint picks one, so the snowbank never swaps
 * in after hydration.
 *
 * It fills the width of the window and reaches up past the top of the page
 * from the bottom of its nearest positioned ancestor, so that ancestor says
 * where the horizon lies. It sits under the page content and the snow.
 */
export function DaySky({ className }: { className?: string }) {
  return (
    <div aria-hidden="true" className={cn('day-sky', className)}>
      <div className="day-sky-stars" />
      <div className="winter-clouds" />
      <svg
        className="day-sky-horizon"
        viewBox="0 0 390 30"
        preserveAspectRatio="none"
      >
        <path className="day-sky-dome" d="M0 30 C 110 -10, 280 -10, 390 30 Z" />
        <path
          className="day-sky-snowbank"
          d="M0 14 C 30 4, 60 6, 90 12 C 120 18, 150 20, 185 12 C 215 6, 250 4, 285 12 C 315 19, 350 18, 390 10 L 390 30 L 0 30 Z"
        />
      </svg>
    </div>
  )
}
