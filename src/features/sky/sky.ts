/**
 * The sky behind a page's title follows the clock: dawn from 5, day from 8,
 * dusk from 17 and night from 20.
 *
 * Self-contained, using nothing outside itself: the root document inlines its
 * source into a script that runs before the first paint.
 */
export function skyAt(hours: number) {
  return hours < 5
    ? 'night'
    : hours < 8
      ? 'dawn'
      : hours < 17
        ? 'day'
        : hours < 20
          ? 'dusk'
          : 'night'
}

/** The part of the day a meal was logged in, for the mark on its row. */
export function dayPart(hours: number) {
  if (hours < 5 || hours >= 20) return 'night'
  if (hours < 8) return 'dawn'
  if (hours < 11) return 'morning'
  if (hours < 15) return 'midday'
  if (hours < 17) return 'afternoon'
  return 'dusk'
}

/**
 * Puts the hour of the sky on <html> as `data-sky` (see `skyAt`). It runs as an inline script (see `skyScript`) so the sky has its
 * colours on first paint, and again each minute while the app is open.
 * Self-contained for the same reason.
 */
function applySky(sky: typeof skyAt) {
  const now = new Date()
  document.documentElement.dataset.sky = sky(
    now.getHours() + now.getMinutes() / 60,
  )
}

/** Sets the sky's hour on <html>; safe to call again. */
export function refreshSky() {
  applySky(skyAt)
}

/**
 * The installed app's status bar, a solid bar iOS paints from theme-color:
 * the top of the sky at each hour, of that sky greyed by winter's snow
 * clouds (see --sky-veil-top), or of the dimmed night sky the app's dark
 * theme shows at every hour.
 */
export const SKY_STATUS_BAR = {
  light: { dawn: '#26407f', day: '#174f98', dusk: '#1f2a63', night: '#0a0f2e' },
  winter: {
    dawn: '#364972',
    day: '#2e507f',
    dusk: '#323e64',
    night: '#0a0f2e',
  },
  dark: '#0a102a',
}

/**
 * Sets theme-color for this hour's sky, which the installed iPhone app
 * paints its status bar from as soon as it launches, before React runs. It
 * picks the app's own theme as `useStatusBarColors` does, from next-themes'
 * stored choice, and winter from the class the season script has just set.
 * Self-contained: it runs inline with `applySky`.
 */
function applyStatusBar(sky: typeof skyAt, statusBar: typeof SKY_STATUS_BAR) {
  let theme = null
  try {
    theme = window.localStorage.getItem('theme')
  } catch {
    // Without storage the sky shows in the phone's theme.
  }
  const now = new Date()
  const phase = sky(now.getHours() + now.getMinutes() / 60)
  const dark =
    theme === 'dark' ||
    (theme !== 'light' &&
      Boolean(window.matchMedia?.('(prefers-color-scheme: dark)').matches))
  // Its own tag ahead of React's, since browsers take the first one: React
  // matches its tags by content when it hydrates, so changing theirs would
  // leave a stale copy behind. `useStatusBarColors` removes it once React's
  // tags carry the same colour.
  const meta = document.createElement('meta')
  meta.name = 'theme-color'
  const winter = document.documentElement.classList.contains('winter')
  meta.content = dark
    ? statusBar.dark
    : statusBar[winter ? 'winter' : 'light'][phase]
  meta.setAttribute('data-sky-status-bar', '')
  document.querySelector('meta[name="theme-color"]')?.before(meta)
}

/** The inline script for the root document's head, after its theme-color. */
export const skyScript = `(${applySky.toString()})(${skyAt.toString()});(${applyStatusBar.toString()})(${skyAt.toString()}, ${JSON.stringify(SKY_STATUS_BAR)})`
