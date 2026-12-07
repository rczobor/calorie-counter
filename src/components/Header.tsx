import { Link, useNavigate, useRouterState } from '@tanstack/react-router'
import { ClerkLoaded } from '@clerk/react'
import { Clock, Flame, House, Plus, Settings } from 'lucide-react'
import { lazy, Suspense, useState, type ReactNode } from 'react'
import ClerkHeader from '../integrations/clerk/header-user.tsx'
import { Refraction } from '@/components/refraction'
import { Button } from '@/components/ui/button'
import { requestLogMeal } from '@/features/meals/log-meal-request'
import { SnowCap, useSeason } from '@/features/seasonal/seasonal'
import { useConsentPending } from '@/features/privacy/use-consent-pending'
import { useMessages } from '@/i18n/messages'
import { isClerkConfigured } from '@/integrations/clerk/config'
import { cn } from '@/lib/utils'
import { isE2eMockMode } from '@/testing/e2e/config'
import { messages } from './Header.messages'

const ThemeSelector = lazy(() => import('./theme-selector'))

const NAV_ITEMS = [
  { to: '/', label: 'today', icon: House },
  { to: '/history', label: 'history', icon: Clock },
  { to: '/settings', label: 'settings', icon: Settings },
] as const
// The selected link is the same tinted pill as the phone tab bar.
const NAV_LINK_CLASS =
  'inline-flex h-9 items-center gap-2 whitespace-nowrap rounded-full px-3.5 text-sm font-medium text-foreground transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring'
const NAV_LINK_ACTIVE_CLASS =
  'inline-flex h-9 items-center gap-2 whitespace-nowrap rounded-full bg-primary/10 px-3.5 text-sm font-semibold text-primary focus-visible:outline-2 focus-visible:outline-ring'

function usePathname() {
  return useRouterState({ select: (state) => state.location.pathname })
}

function isActive(pathname: string, to: (typeof NAV_ITEMS)[number]['to']) {
  if (to === '/') return pathname === '/' || pathname === '/weight'
  if (to !== '/settings') return pathname === to
  return (
    ['/people', '/household', '/catalog', '/cooking'].includes(pathname) ||
    pathname.startsWith('/settings')
  )
}

// Signed-out visitors browse the demo, so they get the navigation too.
function AfterClerkLoads({ children }: { children: ReactNode }) {
  if (isE2eMockMode) return children
  return isClerkConfigured ? <ClerkLoaded>{children}</ClerkLoaded> : null
}

function HeaderNavigation() {
  const t = useMessages(messages)
  const pathname = usePathname()
  const consentPending = useConsentPending()
  return (
    <AfterClerkLoads>
      <nav
        aria-label={t.primaryNavigation}
        className="hidden items-center gap-1 md:flex"
      >
        {NAV_ITEMS.map((item) => {
          const active = !consentPending && isActive(pathname, item.to)
          return (
            <Link
              key={item.to}
              to={item.to}
              activeOptions={{ exact: true }}
              aria-current={active ? 'page' : undefined}
              className={active ? NAV_LINK_ACTIVE_CLASS : NAV_LINK_CLASS}
            >
              <item.icon aria-hidden="true" className="size-4" />
              {/* Sized by a hidden semibold copy, so a link keeps its width
                  as it becomes current and its neighbours don't shift. */}
              <span className="inline-grid">
                <span className="col-start-1 row-start-1">{t[item.label]}</span>
                <span
                  aria-hidden="true"
                  className="invisible col-start-1 row-start-1 font-semibold"
                >
                  {t[item.label]}
                </span>
              </span>
            </Link>
          )
        })}
      </nav>
    </AfterClerkLoads>
  )
}

/** Phone navigation: tabs within thumb reach and one action to log a meal from any tab. */
export function BottomNavigation() {
  const t = useMessages(messages)
  const pathname = usePathname()
  const navigate = useNavigate()
  const { winter } = useSeason()
  // The consent screen stands in for every page, so no tab is current.
  const activeIndex = useConsentPending()
    ? -1
    : NAV_ITEMS.findIndex((item) => isActive(pathname, item.to))
  const bubbleIndex = Math.max(activeIndex, 0)
  // Which way the bubble last moved, so its leading edge can run ahead.
  const [glide, setGlide] = useState({ index: bubbleIndex, forward: true })
  if (glide.index !== bubbleIndex) {
    setGlide({ index: bubbleIndex, forward: bubbleIndex > glide.index })
  }
  const tabWidth = `(100% - 0.5rem) / ${NAV_ITEMS.length}`
  return (
    <AfterClerkLoads>
      {/* Floats over the content; the installed iPhone app tucks it just above
          the home indicator, browsers keep a small gap. The glass blurs what is
          behind it; below the capsule a strip blurs too, so text scrolling
          under the home indicator never shows sharp. Content above and beside
          the capsule stays sharp. */}
      <nav
        aria-label={t.primaryNavigation}
        className="pointer-events-none fixed inset-x-0 bottom-0 z-40 px-4 pb-[max(0.75rem,env(safe-area-inset-bottom)_-_0.5rem)] before:absolute before:inset-x-0 before:bottom-0 before:h-[max(0.75rem,env(safe-area-inset-bottom)_-_0.5rem)] before:mask-t-from-50% before:backdrop-blur-md md:hidden [@media(prefers-reduced-transparency:reduce)]:before:backdrop-blur-none"
      >
        <div className="pointer-events-auto mx-auto flex max-w-xl items-center gap-2">
          <div className="glass relative flex min-w-0 flex-1 items-center rounded-full p-1">
            <Refraction />
            {/* One glass bubble glides between the equal-width tabs; it hides
                on pages outside the tabs, such as /connect. Its leading edge
                arrives first and the trailing edge catches up, so it
                stretches on the way like a drop. */}
            <span
              aria-hidden="true"
              data-forward={glide.forward || undefined}
              className={cn(
                'glass-bubble absolute inset-y-1 rounded-full',
                activeIndex < 0 && 'opacity-0',
              )}
              style={{
                left: `calc(0.25rem + ${bubbleIndex} * ${tabWidth})`,
                right: `calc(0.25rem + ${NAV_ITEMS.length - 1 - bubbleIndex} * ${tabWidth})`,
              }}
            />
            {NAV_ITEMS.map((item, index) => {
              const active = index === activeIndex
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  activeOptions={{ exact: true }}
                  aria-current={active ? 'page' : undefined}
                  aria-label={t[item.label]}
                  className={cn(
                    'relative flex h-11 flex-1 items-center justify-center rounded-full transition-[color,scale] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring motion-safe:active:scale-90',
                    active
                      ? 'text-primary'
                      : 'text-foreground/80 hover:text-foreground',
                  )}
                >
                  <item.icon
                    aria-hidden="true"
                    className="size-6"
                    strokeWidth={active ? 2.25 : 1.75}
                  />
                </Link>
              )
            })}
          </div>
          <Button
            size="icon"
            aria-label={t.logMeal}
            className={cn(
              "size-13 rounded-full shadow-[inset_1px_1.5px_1px_-0.5px_oklch(1_0_0/0.55),inset_-1px_-1.5px_1px_-0.5px_oklch(1_0_0/0.25),inset_0_10px_12px_-8px_oklch(1_0_0/0.3),0_10px_30px_-10px_var(--glass-shadow),0_2px_8px_-2px_var(--glass-shadow)] hover:bg-primary motion-safe:active:scale-90 [&_svg:not([class*='size-'])]:size-6",
              // Only for the snow cap: positioning the button changes how its
              // shadow paints over the tabs, so out of season it stays as it was.
              winter && 'relative',
            )}
            onClick={() => {
              requestLogMeal()
              if (pathname !== '/') void navigate({ to: '/' })
            }}
          >
            {winter ? <SnowCap /> : null}
            <Plus aria-hidden="true" strokeWidth={2.5} />
          </Button>
        </div>
      </nav>
    </AfterClerkLoads>
  )
}

/** Desktop only: phones open each page on its large title, with the account
 * and theme in Settings. The bar shares the pages' content column (PageShell's
 * max-w-3xl and gutter), so the brand lines up with every page's left edge. */
export default function Header() {
  return (
    <header className="sticky top-0 z-40 hidden border-b border-border bg-card/80 backdrop-blur-xl backdrop-saturate-150 md:block [@media(prefers-reduced-transparency:reduce)]:bg-card">
      <div className="mx-auto w-full max-w-3xl px-6">
        <div className="flex h-14 items-center justify-between gap-4">
          <div className="flex min-w-0 items-center gap-6">
            <Link
              to="/"
              className="rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              <span className="inline-flex items-center gap-2.5 whitespace-nowrap type-headline text-foreground">
                <span className="flex size-7 items-center justify-center rounded-[0.5rem] bg-primary text-primary-foreground">
                  <Flame aria-hidden="true" className="size-4" />
                </span>
                Calorie Counter
              </span>
            </Link>
            <HeaderNavigation />
          </div>
          <div className="flex shrink-0 items-center gap-3">
            <Suspense fallback={<div aria-hidden className="size-10" />}>
              <ThemeSelector />
            </Suspense>
            <ClerkHeader />
          </div>
        </div>
      </div>
    </header>
  )
}
