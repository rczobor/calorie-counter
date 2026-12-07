import { useRouterState } from '@tanstack/react-router'
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Plus,
  UserRound,
} from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'

import {
  RECORD_ROW_HEIGHT,
  SkeletonRows,
} from '@/components/page/loading-content'
import { buttonVariants, chipClass } from '@/components/ui/button'
import {
  SEGMENT_CLASS,
  SEGMENT_LIST_CLASS,
  SegmentedTrack,
} from '@/components/ui/segmented'
import { Skeleton } from '@/components/ui/skeleton'
import { messages as headerMessages } from '@/components/Header.messages'
import { messages as todayMessages } from '@/features/meals/day-dashboard.messages'
import { messages as weightMessages } from '@/features/weight/weight-glance.messages'
import { useLocale } from '@/i18n/locale'
import { useMessages } from '@/i18n/messages'
import { pageShellClasses } from '@/components/page/page-shell'
import {
  ChristmasTree,
  SnowLedge,
  StringLights,
} from '@/features/seasonal/seasonal'
import { DaySky } from '@/features/sky/day-sky'
import { linkedDate } from '@/lib/dates'
import { MACROS_PLACEHOLDER_CLASS } from '@/features/meals/macros-memory'
import { messages as historyMessages } from '@/routes/history.messages'
import { toLocalDateString } from '@/lib/nutrition'
import { cn } from '@/lib/utils'
import { messages } from './page-placeholder.messages'

/** A meal row: its name and food count. */
export const MEAL_ROW_HEIGHT = 'h-[4.125rem]'

// The pages without a back link: the tabs, and the assistant's consent page.
const TOP_LEVEL = new Set(['/', '/history', '/settings', '/connect'])

/**
 * The one placeholder for waits before a page can render: the session, the
 * household and route code. It takes the shape of the page being opened, with
 * the labels that page will show, so consecutive waits look like one and the
 * page's own loading state, then its data, replace it in place. It appears
 * only after a short delay, so fast loads show nothing at all.
 */
// The labels come from the pages' own messages, so the two never drift apart.
export function PagePlaceholder({ label }: { label?: string }) {
  const t = useMessages(messages)
  const { pathname, searchStr } = useRouterState({
    select: (state) => state.location,
  })
  return (
    <PagePlaceholderView
      label={label ?? t.loadingPage}
      pathname={pathname}
      searchStr={searchStr}
    />
  )
}

// How many placeholders are mounted. Handing a wait from one gate to the next
// (session, household, route code) mounts the next placeholder in the same
// commit that removes the last. While it renders, the last one is still in the
// document, so the new one picks up its fade where it was instead of starting
// over: a quick handoff stays invisible and a slow one never blinks.
let mounted = 0
const REVEAL_MS = 160 + 240 // `loading-reveal`: delay plus fade

// Time since the wait began. A placeholder that continued one runs its own
// fade with a shifted delay, so its clock starts `160 - delay` into the wait.
function revealElapsed() {
  const fade = document
    .querySelector('[data-page-placeholder]')
    ?.getAnimations?.()[0]
  const time = fade?.currentTime
  if (typeof time !== 'number') return REVEAL_MS
  const delay = Number(fade?.effect?.getTiming().delay ?? 160)
  return Math.min(time + 160 - delay, REVEAL_MS)
}

export function PagePlaceholderView({
  label,
  pathname,
  searchStr,
}: {
  label: string
  pathname: string
  searchStr: string
}) {
  const [elapsed] = useState(() => (mounted > 0 ? revealElapsed() : null))
  useEffect(() => {
    mounted++
    return () => {
      mounted--
    }
  }, [])
  const body =
    pathname === '/' ? (
      <TodayPlaceholder
        date={linkedDate(new URLSearchParams(searchStr).get('date'))}
      />
    ) : pathname === '/history' ? (
      <HistoryPlaceholder />
    ) : (
      // Only the back link and title, where the page puts them: what comes
      // under a title differs from page to page, and rows in the wrong place
      // would jump when the page replaced them. The page's own content and
      // loading rows appear below instead.
      <div className="sky-ink relative">
        <DaySky />
        {TOP_LEVEL.has(pathname) ? null : (
          <div className="mb-1 h-11 md:mb-5 md:h-8" />
        )}
        <TitleRow />
      </div>
    )
  return (
    // Clear like PageShell's, so the sky and the snow show while loading.
    <main className={pageShellClasses.background}>
      {/* The dark theme's sky fills the window wherever a page puts it, so
          it skips the fade: inside the fading section it would cover the
          snow until the page replaced it. */}
      <DaySky className="sky-window" />
      <section
        role="status"
        aria-label={label}
        data-page-placeholder=""
        className={cn(
          'mx-auto w-full max-w-3xl loading-reveal px-4 pt-[calc(env(safe-area-inset-top)+1.25rem)] pb-6 sm:px-6 md:pt-8',
          pathname === '/' && 'christmas-headroom',
        )}
        style={
          elapsed === null
            ? undefined
            : { animationDelay: `${160 - elapsed}ms` }
        }
      >
        <div aria-hidden="true">
          {pathname === '/' ? (
            <div className="hidden [.christmas_&]:contents">
              <StringLights />
            </div>
          ) : null}
          {body}
        </div>
      </section>
    </main>
  )
}

/** A person picker that has no people yet: the chip, with a bar for the name. */
export function PersonPickerPlaceholder({ label }: { label?: string }) {
  return (
    <span
      role={label ? 'status' : undefined}
      aria-label={label}
      className={cn(chipClass, 'pointer-events-none')}
    >
      <UserRound aria-hidden="true" className="text-muted-foreground" />
      <Skeleton aria-hidden="true" className="h-3.5 w-8" />
      <ChevronDown aria-hidden="true" className="text-muted-foreground" />
    </span>
  )
}

function TitleRow({
  title,
  picker,
  chevron,
}: {
  title?: string
  picker?: boolean
  /** The title is a picker, as Today's day is. */
  chevron?: boolean
}) {
  return (
    <div className="flex items-center justify-between gap-3">
      {title ? (
        <p className="type-large-title text-foreground">
          {title}
          {chevron ? (
            <ChevronDown
              strokeWidth={2.5}
              className="ml-1 inline-block size-6 align-baseline text-muted-foreground"
            />
          ) : null}
        </p>
      ) : (
        <div className="flex h-[2.5625rem] items-center">
          <Skeleton className="h-8 w-36 rounded-lg" />
        </div>
      )}
      {picker ? <PersonPickerPlaceholder /> : null}
    </div>
  )
}

function InertIcon({ children }: { children: ReactNode }) {
  return (
    <span
      className={cn(
        buttonVariants({ variant: 'outline', size: 'icon-sm' }),
        'pointer-events-none',
      )}
    >
      {children}
    </span>
  )
}

// Mirrors the day dashboard while it loads: the day title, person and day
// controls, the intake card, weight and meals.
function TodayPlaceholder({ date }: { date: string | null }) {
  const locale = useLocale()
  const t = todayMessages[locale]
  const [today] = useState(() => toLocalDateString(Date.now()))
  const day = date ?? today
  return (
    <>
      {/* The skies the page has: behind the title on wide screens, down
          past the summary column's last row on phones. */}
      <div className="sky-ink relative">
        <DaySky className="sky-today" />
        <TitleRow title={day === today ? t.today : undefined} chevron />
        <div className="mt-3 flex items-center justify-between gap-1.5">
          <PersonPickerPlaceholder />
          <div className="flex items-center gap-1.5">
            <InertIcon>
              <ChevronLeft />
            </InertIcon>
            <InertIcon>
              <ChevronRight />
            </InertIcon>
          </div>
        </div>
      </div>
      {/* The summary beside the meals from tablet width, as the page has. */}
      <div className="md:grid md:grid-cols-2 md:items-start md:gap-x-6">
        <div className="max-md:relative">
          <DaySky className="sky-hero" />
          <div className="day-hero mt-5 inset-group p-4">
            <IntakeSkeleton />
          </div>
          <MacrosCardPlaceholder />
          <WeightRowPlaceholder />
        </div>
        <div className="md:mt-5">
          <div className="relative mt-8 flex items-center justify-between gap-3 md:mt-0">
            {/* December's snow and tree, where the page has them. Keyed to the
                classes the season script sets before the first paint, so
                they are there from the first frame and do not pop in. */}
            <div className="hidden [.winter_&]:contents">
              <SnowLedge className="absolute -bottom-3.5 left-2.5 z-10 h-3 w-[calc(100%-1.25rem)]" />
            </div>
            <div className="hidden [.christmas_&]:contents">
              <ChristmasTree className="pointer-events-none absolute right-2 -bottom-3.25 z-20 h-13.25 w-11 md:hidden" />
            </div>
            <p className="type-title">{t.meals}</p>
            <div className="hidden [.christmas_&]:contents">
              <ChristmasTree className="pointer-events-none z-20 ml-auto -mb-3.25 hidden h-13.25 w-11 self-end md:block" />
            </div>
            {/* Desktop logs from here; it waits disabled, as the page's does. */}
            <span
              className={cn(
                buttonVariants({ size: 'sm' }),
                'pointer-events-none hidden bg-disabled text-disabled-foreground md:inline-flex',
              )}
            >
              <Plus />
              {headerMessages[locale].logMeal}
            </span>
          </div>
          <div className="mt-3 inset-group inset-rows">
            <SkeletonRows rows={3} inset className={MEAL_ROW_HEIGHT} />
          </div>
        </div>
      </div>
    </>
  )
}

/**
 * Today's macros card while the day loads, if the last day shown had one: its
 * three goals as labels over bars.
 */
export function MacrosCardPlaceholder() {
  return (
    <div
      aria-hidden="true"
      className={cn(
        'mt-3 h-19 inset-group py-3 pr-3.5 pl-4',
        MACROS_PLACEHOLDER_CLASS,
      )}
    >
      <div className="grid grid-cols-3 gap-6 pr-6">
        {[0, 1, 2].map((key) => (
          <div key={key}>
            <Skeleton className="mt-0.5 h-3.5 w-12" />
            <Skeleton className="mt-2 h-4 w-16" />
            <div className="mt-2 h-1.5 rounded-full bg-track" />
          </div>
        ))}
      </div>
    </div>
  )
}

/** Today's weight row before its person is known, as the row draws itself. */
export function WeightRowPlaceholder() {
  const t = useMessages(weightMessages)
  return (
    <div
      aria-hidden="true"
      className="mt-3 flex min-h-12 items-center gap-3 inset-group py-2.5 pr-3.5 pl-4 text-base"
    >
      <span className="flex-1">{t.weight}</span>
      <Skeleton className="h-4 w-20" />
      <ChevronRight className="size-4 text-muted-foreground" />
    </div>
  )
}

/** The intake card's balance, bar and logged line, before the numbers arrive. */
export function IntakeSkeleton() {
  return (
    <>
      <Skeleton className="h-14 w-56" />
      <div className="mt-4 h-2.5 rounded-full bg-track" />
      <Skeleton className="mt-2.5 h-5 w-44" />
    </>
  )
}

function HistoryPlaceholder() {
  const t = useMessages(historyMessages)
  return (
    <>
      <div className="sky-ink relative">
        <DaySky />
        <TitleRow title={t.title} picker />
      </div>
      <div className="mt-4 space-y-6">
        <SegmentedTrack>
          <div className={SEGMENT_LIST_CLASS}>
            <span data-active="" className={SEGMENT_CLASS}>
              {t.days(7)}
            </span>
            <span className={SEGMENT_CLASS}>{t.days(30)}</span>
            <span className={SEGMENT_CLASS}>{t.customRange}</span>
          </div>
        </SegmentedTrack>
        <HistorySkeleton />
      </div>
    </>
  )
}

/**
 * History's verdict, the chart a longer range has, and its first days, with
 * bars where the words and numbers go. Each line box is the height of the
 * text it stands for, so the data replaces it in place.
 */
export function HistorySkeleton({
  label,
  chart = false,
}: {
  label?: string
  /** A range long enough for the chart (CHART_MIN_DAYS). */
  chart?: boolean
}) {
  return (
    <div
      role={label ? 'status' : undefined}
      aria-label={label}
      className="space-y-3"
    >
      <div aria-hidden="true">
        <div className="flex h-7 items-center">
          <Skeleton className="h-6 w-56" />
        </div>
        <div className="mt-0.5 flex h-5 items-center">
          <Skeleton className="h-4 w-32" />
        </div>
      </div>
      {chart ? (
        // The chart card: its title line and the chart's own height.
        <div aria-hidden="true" className="h-65 inset-group md:h-77" />
      ) : null}
      <div aria-hidden="true" className="inset-group inset-rows">
        <SkeletonRows rows={7} inset className={RECORD_ROW_HEIGHT} />
      </div>
    </div>
  )
}
