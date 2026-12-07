import { Link } from '@tanstack/react-router'
import {
  Archive,
  ArrowDownRight,
  ArrowUpRight,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Ellipsis,
  Pencil,
  Plus,
} from 'lucide-react'
import {
  lazy,
  Suspense,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type ComponentProps,
} from 'react'
import type { FunctionReturnType } from 'convex/server'
import { toast } from 'sonner'

import { api } from '../../../convex/_generated/api'
import type { Id } from '../../../convex/_generated/dataModel'
import {
  usePaginatedQuery,
  useQuery,
  useMutation,
} from '@/features/households/convex-hooks'
import { youFirst } from '@/features/households/you-first'
import { PersonPicker } from '@/features/households/person-picker'
import { usePersonSelection } from '@/features/households/use-person-selection'
import { useDraftPersistenceIdentity } from '@/features/cooking/draft-persistence-identity'
import { readMealDraft, writeMealDraft } from '@/features/meals/meal-draft'
import { subscribeLogMeal } from '@/features/meals/log-meal-request'
import { WeightGlance } from '@/features/weight/weight-glance'
import { TodayHint } from '@/features/hints/hints'
import { rememberLoggedMeal } from '@/features/install/install-provider'
import { DaySky } from '@/features/sky/day-sky'
import { dayPart } from '@/features/sky/sky'
import { IntakeBar } from '@/features/meals/intake-bar'
import { MacrosByMealSheet, MacrosCard } from '@/features/meals/macros-card'
import {
  ChristmasTree,
  SnowCap,
  SnowLedge,
  Snowman,
  StringLights,
  useSeason,
} from '@/features/seasonal/seasonal'
import { SettingsBreadcrumbs } from '@/components/page/settings-breadcrumbs'
import { PageShell } from '@/components/page/page-shell'
import { ConfirmDestructiveDialog } from '@/components/page/confirm-destructive-dialog'
import { EditorDialog } from '@/components/page/editor-dialog'
import {
  EstimateGlyph,
  EstimateNoticeIcon,
} from '@/components/nutrition/estimate-notice'
import { RollingFigure } from '@/components/nutrition/rolling-figure'
import { Balance, Value } from '@/components/nutrition/value'
import { Button } from '@/components/ui/button'
import {
  EditorSkeleton,
  LoadingRows,
  SkeletonRows,
} from '@/components/page/loading-content'
import {
  IntakeSkeleton,
  MacrosCardPlaceholder,
  MEAL_ROW_HEIGHT,
  PersonPickerPlaceholder,
  WeightRowPlaceholder,
} from '@/components/page/page-placeholder'
import { rememberMacrosCard } from '@/features/meals/macros-memory'
import { DatePicker } from '@/components/ui/date-picker'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { useConfirmableAction } from '@/hooks/use-confirmable-action'
import { formatDate, linkedDate } from '@/lib/dates'
import { cn } from '@/lib/utils'
import {
  toErrorMessage,
  toLocalDateString,
  toTimestampFromDate,
} from '@/lib/nutrition'
import { formatAmount } from '@/i18n/format'
import { intlLocale, useLocale, type Locale } from '@/i18n/locale'
import { messages } from './day-dashboard.messages'

const MealEditor = lazy(async () => ({
  default: (await import('@/features/meals/meal-editor')).MealEditor,
}))
const PAGE_SIZE = 20
type Meal = FunctionReturnType<typeof api.meals.listForDay>['page'][number]
type EditorRequest = {
  mealId?: Id<'meals'>
  /** The food of that meal to open for correcting straight away. */
  itemId?: Id<'mealItems'>
  personId: Id<'people'> | ''
  date: string
  resume?: boolean
}

// The title, which is also the date picker, names the day relative to today.
function dayHeading(date: string, today: string, locale: Locale) {
  const t = messages[locale]
  const days = Math.round(
    (toTimestampFromDate(date) - toTimestampFromDate(today)) / 86_400_000,
  )
  if (days === 0) return t.today
  if (days === -1) return t.yesterday
  if (days === 1) return t.tomorrow
  // A bare weekday would read as this week, so other days name their date.
  return formatDate(date, locale)
}

/** Whether an element has scrolled out past the top of the window. */
function useScrolledAway(element: HTMLElement | null) {
  const [away, setAway] = useState(false)
  useEffect(() => {
    if (!element || typeof IntersectionObserver === 'undefined') return
    const observer = new IntersectionObserver(([entry]) =>
      setAway(!entry.isIntersecting && entry.boundingClientRect.bottom <= 0),
    )
    observer.observe(element)
    return () => observer.disconnect()
  }, [element])
  return away
}

/**
 * The day's status, pinned on a phone once the calorie card has scrolled
 * away, so correcting a meal shows its effect on the day without scrolling
 * back. It repeats the card for the eye only: the card is still in the page
 * for assistive technology. Wider screens keep the card itself in view.
 */
function DayLine({
  title,
  remaining,
  ...bar
}: {
  title: string
  remaining: number
} & Pick<
  ComponentProps<typeof IntakeBar>,
  'consumed' | 'goal' | 'meals' | 'openMeal'
>) {
  return (
    <div
      aria-hidden="true"
      data-day-line
      // A bar of its own floating over the page: the cells' surface, opaque,
      // with a hairline and the tab bar's shadow under it, so a row sliding
      // beneath is plainly behind it.
      className="fixed inset-x-0 top-0 z-30 border-b bg-card px-4 pt-[calc(env(safe-area-inset-top)+0.625rem)] pb-3 shadow-[0_2px_8px_-2px_var(--glass-shadow),0_10px_30px_-10px_var(--glass-shadow)] sm:px-6 md:hidden"
    >
      <div className="flex items-baseline justify-between gap-3">
        <span className="type-headline">{title}</span>
        <Balance
          remaining={remaining}
          className="type-subhead items-baseline [&>svg]:self-center"
        />
      </div>
      <IntakeBar {...bar} slim className="mt-2" />
    </div>
  )
}

/**
 * A closed meal's second line: when it was logged, how many foods it holds
 * and, if some are estimates, the estimate mark with how many, so the meals
 * worth checking show without opening each one.
 */
function MealLine({ meal }: { meal: Meal }) {
  const locale = useLocale()
  const t = messages[locale]
  const logged = new Date(meal.createdAt)
  return (
    <>
      {/* A meal entered for another day has no time of day to show. */}
      {toLocalDateString(meal.createdAt) === meal.eatenOn
        ? `${logged.toLocaleTimeString(intlLocale(locale), { hour: 'numeric', minute: '2-digit' })} · `
        : null}
      {t.foodCount(meal.itemCount)}
      {meal.estimateCount > 0 ? (
        <>
          {' · '}
          <span className="font-medium whitespace-nowrap text-caution">
            <EstimateGlyph
              aria-hidden="true"
              className="mr-0.5 inline-block size-3.5 align-[-0.1875rem]"
            />
            <span aria-hidden="true">{meal.estimateCount}</span>
            <span className="sr-only">
              {t.estimatedFoods(meal.estimateCount)}
            </span>
          </span>
        </>
      ) : null}
    </>
  )
}

// The logged and goal figures stand out from the words around them.
const figure = (kcal: number) => (
  <span className="font-semibold text-foreground">{kcal.toFixed(0)}</span>
)

// Invalid links use today.
function readLinkedDate() {
  return (
    linkedDate(new URLSearchParams(window.location.search).get('date')) ??
    toLocalDateString(Date.now())
  )
}

export function DayDashboard({ archived = false }: { archived?: boolean }) {
  const season = useSeason()
  // The archive is a settings page; the season decorates the day itself.
  const winter = season.winter && !archived
  const christmas = season.christmas && !archived
  const snowman = archived ? 0 : season.snowman
  const locale = useLocale()
  const t = messages[locale]
  const { userId } = useDraftPersistenceIdentity()
  const [today, setToday] = useState(() => toLocalDateString(Date.now()))
  const [date, setDate] = useState(readLinkedDate)
  const [selectedPersonId, setSelectedPersonId] = usePersonSelection(
    userId,
    () => {
      const linked = new URLSearchParams(window.location.search).get('personId')
      return linked && /^[a-z0-9]{20,64}$/i.test(linked)
        ? (linked as Id<'people'>)
        : undefined
    },
  )
  const [openMealId, setOpenMealId] = useState<Id<'meals'> | null>(null)
  const [macrosOpen, setMacrosOpen] = useState(false)
  const [editor, setEditor] = useState<EditorRequest | null>(null)
  const [editorPending, setEditorPending] = useState(false)
  const [draft, setDraft] = useState(() =>
    userId ? readMealDraft(userId) : null,
  )
  const [discardDraft, setDiscardDraft] = useState(false)
  const [draftConflict, setDraftConflict] = useState(false)
  const draftBannerRef = useRef<HTMLDivElement>(null)
  // An installed app can resume on a later day. Keep Today current, and move a
  // dashboard still showing the old day to the new one.
  useEffect(() => {
    function refreshToday() {
      const current = toLocalDateString(Date.now())
      if (current === today) return
      setToday(current)
      if (date === today) {
        setDate(current)
        setOpenMealId(null)
      }
    }
    document.addEventListener('visibilitychange', refreshToday)
    window.addEventListener('focus', refreshToday)
    return () => {
      document.removeEventListener('visibilitychange', refreshToday)
      window.removeEventListener('focus', refreshToday)
    }
  }, [date, today])
  const people = usePaginatedQuery(
    api.people.listForDay,
    { archived: false, eatenOn: date },
    { initialNumItems: PAGE_SIZE },
  )
  // Read even when the day's list has them: the device keeps this lookup, so
  // the next day's launch starts the meals before the new day's list arrives.
  const pointPerson = useQuery(
    api.people.get,
    selectedPersonId ? { personId: selectedPersonId } : 'skip',
  )
  useEffect(() => {
    // A device without a saved choice opens on the member's own person.
    const first = youFirst(people.results)[0]
    if (!selectedPersonId && first) setSelectedPersonId(first._id)
  }, [people.results, selectedPersonId, setSelectedPersonId])
  // Who is in the household doesn't change with the day, so while another
  // day loads the picker and the meals heading keep the last day's people
  // instead of collapsing to a placeholder and back.
  const peopleKey = people.results
    .map((p) => `${p._id}:${p.name}:${p.linkedAccount}`)
    .join()
  const [knownPeople, setKnownPeople] = useState({
    key: '',
    people: people.results,
  })
  if (people.status !== 'LoadingFirstPage' && peopleKey !== knownPeople.key)
    setKnownPeople({ key: peopleKey, people: people.results })
  const loadedSelected = people.results.find((p) => p._id === selectedPersonId)
  const selected = loadedSelected ?? pointPerson
  const summary = useQuery(
    api.meals.getDayNutrition,
    selected && !loadedSelected
      ? { personId: selected._id, eatenOn: date }
      : 'skip',
  )
  const meals = usePaginatedQuery(
    api.meals.listForDay,
    selected ? { personId: selected._id, eatenOn: date, archived } : 'skip',
    { initialNumItems: PAGE_SIZE },
  )

  function closeEditor() {
    setEditor(null)
    setEditorPending(false)
    setDraft(userId ? readMealDraft(userId) : null)
    setDraftConflict(false)
  }
  function openEditor(request: EditorRequest) {
    const current = userId ? readMealDraft(userId) : null
    setDraft(current)
    if (current && !request.resume) {
      setDraftConflict(true)
      // The banner sits above the meals; from a meal further down the tap
      // would otherwise seem to do nothing.
      requestAnimationFrame(() =>
        draftBannerRef.current?.scrollIntoView({ block: 'center' }),
      )
      return
    }
    setEditor(request)
  }
  function selectDay(next: string) {
    setDate(next)
    setOpenMealId(null)
  }
  function shiftDay(amount: number) {
    const next = new Date(toTimestampFromDate(date))
    next.setDate(next.getDate() + amount)
    selectDay(toLocalDateString(next.getTime()))
  }
  // The shell's Log button opens the editor for the day and person in view. A
  // request from another tab arrives before people load, so fall back to the
  // saved selection rather than '' (which would pick the first person).
  const onLogRequest = useEffectEvent(() =>
    openEditor({ personId: selected?._id ?? selectedPersonId, date }),
  )
  useEffect(
    () => (archived ? undefined : subscribeLogMeal(onLogRequest)),
    [archived],
  )
  const loadedPeople = [...people.results]
  if (selected && !loadedPeople.some((p) => p._id === selected._id) && summary)
    loadedPeople.push({ ...selected, ...summary, _id: selected._id })
  const visiblePeople = youFirst(loadedPeople)
  // The picker names the selected person at once, even one loaded on their
  // own (archived since, linked, or past the first page) whose day summary
  // is still loading: a value missing from the options shows its raw id.
  const knownSelected =
    selected ?? knownPeople.people.find((p) => p._id === selectedPersonId)
  const pickerPeople =
    people.status === 'LoadingFirstPage'
      ? youFirst(knownPeople.people)
      : visiblePeople
  const personOptions = (
    knownSelected && !pickerPeople.some((p) => p._id === knownSelected._id)
      ? [...pickerPeople, knownSelected]
      : pickerPeople
  ).map((person) => ({
    value: person._id,
    label: person.name,
    you: person.linkedAccount === 'you',
  }))

  const focused = visiblePeople.find((p) => p._id === selectedPersonId)
  const hasLoggedMeal = focused !== undefined && focused.mealCount > 0
  useEffect(() => {
    if (!archived && hasLoggedMeal) rememberLoggedMeal()
  }, [archived, hasLoggedMeal])
  // The bar is split into the day's meals as they were eaten; the list runs
  // newest first.
  const mealKcal = archived
    ? undefined
    : meals.results.map((meal) => meal.totalCalories).reverse()
  const openIndex = meals.results.findIndex((meal) => meal._id === openMealId)
  const openMeal =
    openIndex < 0 ? undefined : meals.results.length - 1 - openIndex
  const [intakeCard, setIntakeCard] = useState<HTMLElement | null>(null)
  const intakeScrolledAway = useScrolledAway(intakeCard)
  const overGoal = focused !== undefined && focused.remainingCalories < 0
  const atGoal = focused?.remainingCalories === 0
  const loadingPerson =
    people.status === 'LoadingFirstPage' ||
    (Boolean(selectedPersonId) &&
      ((pointPerson === undefined && !loadedSelected) ||
        Boolean(selected && !loadedSelected && !summary)))
  const emptyDay =
    !archived &&
    selected &&
    !loadingPerson &&
    meals.status !== 'LoadingFirstPage' &&
    meals.results.length === 0
  const showsMacros = Boolean(hasLoggedMeal && focused?.macroTargets)
  useEffect(() => {
    if (!archived && !loadingPerson && focused) rememberMacrosCard(showsMacros)
  }, [archived, loadingPerson, focused, showsMacros])
  // The decorations stand on the meals card, which is not drawn while there
  // is nobody to show.
  const onMealsCard = Boolean(selected) || loadingPerson

  return (
    <>
      <PageShell
        breadcrumbs={
          archived ? (
            <SettingsBreadcrumbs current={t.archivedMeals} />
          ) : undefined
        }
        title={t.archivedMeals}
        header={
          archived ? undefined : (
            <div className="w-full">
              {/* The title is the day, so it is the date picker too. */}
              <h1 className="min-w-0 type-large-title text-foreground">
                <DatePicker
                  variant="title"
                  value={date}
                  onChange={selectDay}
                  label={dayHeading(date, today, locale)}
                />
              </h1>
              {/* Whose day and which day share one row and one height: the
                  person on the left, Today and the arrows on the right. A
                  long name or a narrower phone wraps the controls under the
                  person instead of scrolling sideways. */}
              <div className="mt-3 flex flex-wrap items-center justify-between gap-1.5">
                {people.status === 'LoadingFirstPage' &&
                personOptions.length === 0 ? (
                  <PersonPickerPlaceholder label={t.loadingPeople} />
                ) : personOptions.length > 0 ? (
                  <div className="flex min-w-0 items-center gap-1.5">
                    <PersonPicker
                      placeholder={t.choosePerson}
                      options={personOptions}
                      value={knownSelected?._id ?? null}
                      onValueChange={(value) => {
                        if (value) {
                          setSelectedPersonId(value)
                          setOpenMealId(null)
                        }
                      }}
                    />
                    {people.status === 'CanLoadMore' ||
                    people.status === 'LoadingMore' ? (
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={people.status === 'LoadingMore'}
                        aria-busy={people.status === 'LoadingMore'}
                        onClick={() => people.loadMore(PAGE_SIZE)}
                      >
                        {t.loadMorePeople}
                      </Button>
                    ) : null}
                  </div>
                ) : null}
                <div className="ml-auto flex shrink-0 items-center gap-1.5">
                  {/* Today appears before the arrows, so they never move. */}
                  {date !== today ? (
                    <Button
                      variant="outline"
                      size="sm"
                      className="px-3"
                      onClick={() => selectDay(toLocalDateString(Date.now()))}
                    >
                      {t.today}
                    </Button>
                  ) : null}
                  <Button
                    size="icon-sm"
                    variant="outline"
                    aria-label={t.previousDay}
                    onClick={() => shiftDay(-1)}
                  >
                    <ChevronLeft />
                  </Button>
                  <Button
                    size="icon-sm"
                    variant="outline"
                    aria-label={t.nextDay}
                    onClick={() => shiftDay(1)}
                  >
                    <ChevronRight />
                  </Button>
                </div>
              </div>
            </div>
          )
        }
        skyClassName={archived ? undefined : 'sky-today'}
        skyDecoration={christmas ? <StringLights /> : null}
        contentClassName={cn(
          'max-w-3xl',
          // Room for the string lights above the title, from the season's
          // class on <html>, as the loading placeholder has it.
          !archived && 'christmas-headroom',
        )}
      >
        {archived ? (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
            {/* The arrows lead, so the date's changing width never moves
                them between taps. */}
            <div className="flex items-center gap-2">
              <Button
                size="icon-sm"
                variant="outline"
                aria-label={t.previousDay}
                onClick={() => shiftDay(-1)}
              >
                <ChevronLeft />
              </Button>
              <Button
                size="icon-sm"
                variant="outline"
                aria-label={t.nextDay}
                onClick={() => shiftDay(1)}
              >
                <ChevronRight />
              </Button>
              <DatePicker
                variant="chip"
                value={date}
                onChange={selectDay}
                ariaLabel={t.day}
              />
              {date !== today ? (
                <Button
                  variant="outline"
                  size="sm"
                  className="px-3"
                  onClick={() => selectDay(toLocalDateString(Date.now()))}
                >
                  {t.today}
                </Button>
              ) : null}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <PersonPicker
                placeholder={loadingPerson ? t.loadingPeople : t.choosePerson}
                disabled={people.status === 'LoadingFirstPage'}
                options={personOptions}
                value={knownSelected?._id ?? null}
                onValueChange={(value) => {
                  if (value) {
                    setSelectedPersonId(value)
                    setOpenMealId(null)
                  }
                }}
              />
              {people.status === 'CanLoadMore' ||
              people.status === 'LoadingMore' ? (
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={people.status === 'LoadingMore'}
                  onClick={() => people.loadMore(PAGE_SIZE)}
                >
                  {t.loadMorePeople}
                </Button>
              ) : null}
            </div>
          </div>
        ) : null}
        {archived && !loadingPerson && !selected ? (
          <p role="status" className="mt-4 type-subhead text-muted-foreground">
            {selectedPersonId ? t.personUnavailable : t.noActivePeople}
          </p>
        ) : null}
        {/* From tablet width the day's summary sits beside its meals and
            stays in view while they scroll. The content column is 720px
            there, so each column is about a phone's width and the cards
            keep their phone layout. Archived meals have no summary. */}
        <div
          className={cn(
            !archived && 'md:grid md:grid-cols-2 md:items-start md:gap-x-6',
          )}
        >
          {/* Pinned only when the window fits the whole summary under the
              top bar; a landscape phone scrolls it with the meals. */}
          <div className="max-md:relative md:top-14 md:[@media(min-height:36rem)]:sticky">
            {/* On phones the day's number sits on the sky, so the sky hangs
                from this column and ends in the gap under its last row. */}
            {!archived ? <DaySky className="sky-hero" /> : null}
            {!archived ? (
              <section
                ref={setIntakeCard}
                className="day-hero mt-5 inset-group px-4 pt-4 pb-4"
                aria-label={
                  focused ? t.personIntake(focused.name) : t.dailyIntake
                }
                aria-busy={loadingPerson}
              >
                {focused ? (
                  // The balance, the bar, then the logged line, at every width.
                  <>
                    <p
                      className={cn(
                        'flex flex-wrap items-center gap-x-3 gap-y-2 tabular-nums',
                        overGoal ? 'text-kcal-over' : 'text-kcal-left',
                      )}
                    >
                      <span className="type-display">
                        {/* Rolls as meals change this balance. Crossing the goal
                        swaps the figure instead: rolling 120 left to 30 over
                        would count down and read as progress. */}
                        <RollingFigure
                          key={`${focused._id}:${date}:${overGoal}`}
                          value={Math.abs(focused.remainingCalories)}
                          prefix={overGoal ? '+' : undefined}
                        />
                        {atGoal ? (
                          <span className="ml-1.5 type-title font-semibold tracking-normal">
                            kcal
                          </span>
                        ) : null}
                      </span>{' '}
                      <span
                        className={cn(
                          'inline-flex items-center gap-1 rounded-full py-1 pr-3 pl-2.5 type-subhead font-semibold',
                          overGoal
                            ? 'bg-kcal-over-surface'
                            : 'bg-kcal-left-surface',
                        )}
                      >
                        {overGoal ? (
                          <ArrowUpRight aria-hidden="true" className="size-4" />
                        ) : atGoal ? (
                          <Check aria-hidden="true" className="size-4" />
                        ) : (
                          <ArrowDownRight
                            aria-hidden="true"
                            className="size-4"
                          />
                        )}
                        {atGoal
                          ? t.goalReached
                          : overGoal
                            ? t.balanceOver
                            : t.balanceLeft}
                      </span>
                    </p>
                    <IntakeBar
                      consumed={focused.consumedCalories}
                      goal={focused.goalKcal}
                      meals={mealKcal}
                      openMeal={openMeal}
                      className="mt-4"
                    />
                    <p className="mt-2.5 type-subhead text-muted-foreground tabular-nums">
                      {t.loggedOfGoal(
                        figure(focused.consumedCalories),
                        figure(focused.goalKcal),
                      )}
                    </p>
                  </>
                ) : loadingPerson ? (
                  <div role="status" aria-label={t.loadingDailyIntake}>
                    <IntakeSkeleton />
                  </div>
                ) : (
                  <p className="type-subhead text-muted-foreground">
                    {selectedPersonId
                      ? t.selectedPersonUnavailable
                      : t.startTracking((text) => (
                          <Link
                            to="/people"
                            className="font-medium text-foreground underline underline-offset-4"
                          >
                            {text}
                          </Link>
                        ))}
                  </p>
                )}
              </section>
            ) : null}
            {!archived && focused && intakeScrolledAway ? (
              <DayLine
                title={dayHeading(date, today, locale)}
                remaining={focused.remainingCalories}
                consumed={focused.consumedCalories}
                goal={focused.goalKcal}
                meals={mealKcal}
                openMeal={openMeal}
              />
            ) : null}
            {!archived && loadingPerson ? <MacrosCardPlaceholder /> : null}
            {!archived && hasLoggedMeal && !loadingPerson ? (
              // Nothing logged means every goal is still ahead: the calorie card
              // already says so. Another person or day is a new card, so its
              // figures do not roll.
              <MacrosCard
                key={`${focused._id}:${date}`}
                day={focused}
                onOpen={() => setMacrosOpen(true)}
              />
            ) : null}
            {macrosOpen && selected ? (
              <MacrosByMealSheet
                day={focused ?? {}}
                meals={meals.results}
                loading={meals.status === 'LoadingFirstPage'}
                personId={selected._id}
                canEditGoals={selected.linkedAccount !== 'other'}
                onClose={() => setMacrosOpen(false)}
              />
            ) : null}
            {!archived && selected && !loadingPerson ? (
              <div className="mt-3">
                <WeightGlance
                  personId={selected._id}
                  personName={selected.name}
                  date={date}
                  today={today}
                  isPrivate={selected.linkedAccount === 'other'}
                />
              </div>
            ) : !archived && loadingPerson ? (
              <WeightRowPlaceholder />
            ) : null}
          </div>
          {/* The meals column starts level with the summary. */}
          <div className={cn(!archived && 'md:mt-5 md:*:first:mt-0')}>
            {!archived && draft && !editor ? (
              <div
                ref={draftBannerRef}
                className="mt-6 flex flex-wrap items-center justify-between gap-3 inset-group py-3 pr-3 pl-4"
              >
                <p className="type-subhead" role="status">
                  {draftConflict ? t.draftConflict : t.unsavedDraft}
                </p>
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      openEditor({
                        personId: draft.selectedPersonId,
                        date: draft.mealDate,
                        resume: true,
                      })
                    }
                  >
                    {t.continueDraft}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => setDiscardDraft(true)}
                  >
                    {t.discard}
                  </Button>
                </div>
              </div>
            ) : null}
            <TodayHint
              today={today}
              free={
                loadingPerson ||
                meals.status === 'LoadingFirstPage' ||
                !selected
                  ? undefined
                  : !archived &&
                    date === today &&
                    !editor &&
                    !draft &&
                    !discardDraft &&
                    !openMealId
              }
              shown={!archived && date === today}
            />
            {/* As tall as its button, so the meals stay put when an empty
                day's row replaces it. */}
            <div className="relative mt-8 flex flex-wrap items-center justify-between gap-3 md:min-h-10">
              {winter && onMealsCard ? (
                // Settled on the meals list's top edge, 12px below this row,
                // and over its outline.
                <SnowLedge className="absolute -bottom-3.5 left-2.5 z-10 h-3 w-[calc(100%-1.25rem)]" />
              ) : null}
              {snowman > 0 && onMealsCard ? (
                // Phones build it where the tree stood; wider screens have
                // theirs on the ground.
                <Snowman
                  stage={snowman}
                  className="pointer-events-none absolute right-2 -bottom-3.25 z-20 h-13.25 w-10 md:hidden"
                />
              ) : null}
              {christmas && onMealsCard ? (
                // Stands on the meals list's top edge, at its right end.
                <ChristmasTree className="pointer-events-none absolute right-2 -bottom-3.25 z-20 h-13.25 w-11 md:hidden" />
              ) : null}
              {/* Phones keep the heading clear of the tree and its
                  presents, or the snowman, at its right end. */}
              <h2
                className={cn(
                  'type-title',
                  onMealsCard &&
                    (christmas
                      ? 'max-md:pr-20'
                      : snowman > 0 && 'max-md:pr-12'),
                )}
              >
                {knownSelected
                  ? archived
                    ? knownSelected.linkedAccount === 'you'
                      ? t.yourArchivedMeals
                      : t.personArchivedMeals(knownSelected.name)
                    : knownSelected.linkedAccount === 'you'
                      ? t.yourMeals
                      : t.personMeals(knownSelected.name)
                  : t.meals}
              </h2>
              {christmas && onMealsCard ? (
                // Wider screens stand it at the right, before Log meal; its
                // foot reaches down past the row to the list's top edge.
                <ChristmasTree className="pointer-events-none z-20 ml-auto -mb-3.25 hidden h-13.25 w-11 self-end md:block" />
              ) : null}
              {!archived && !emptyDay ? (
                // Phones log from the bottom navigation instead.
                <Button
                  size="sm"
                  className="relative hidden md:inline-flex"
                  disabled={!selected}
                  onClick={() =>
                    openEditor({ personId: selected?._id ?? '', date })
                  }
                >
                  {winter ? <SnowCap wide /> : null}
                  <Plus aria-hidden="true" />
                  {t.logMeal}
                </Button>
              ) : null}
            </div>
            {emptyDay ? (
              // An empty day offers the action in place, at every width: an
              // "add" row in the tint, as in an iOS list. Wider screens drop
              // the heading's button for it, so the column is not left bare.
              <div className="mt-3 inset-group">
                <button
                  type="button"
                  className="flex min-h-12 w-full items-center gap-3 px-4 py-2.5 text-left text-base font-medium text-primary transition-colors hover:bg-accent active:bg-accent focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
                  onClick={() => openEditor({ personId: selected._id, date })}
                >
                  <Plus
                    aria-hidden="true"
                    className="size-5"
                    strokeWidth={2.25}
                  />
                  {t.logMeal}
                </button>
              </div>
            ) : null}
            {archived &&
            selected &&
            !loadingPerson &&
            meals.status !== 'LoadingFirstPage' &&
            meals.results.length === 0 ? (
              <p className="mt-3 inset-group px-4 py-3.5 type-subhead text-muted-foreground">
                {t.noArchivedMeals}
              </p>
            ) : null}
            <div
              className={cn(
                'mt-3',
                (meals.results.length > 0 ||
                  loadingPerson ||
                  (selected && meals.status === 'LoadingFirstPage')) &&
                  'inset-group inset-rows',
              )}
              aria-busy={
                loadingPerson ||
                Boolean(selected && meals.status === 'LoadingFirstPage')
              }
            >
              {meals.results.map((meal) => (
                <div key={meal._id}>
                  <button
                    type="button"
                    className="flex min-h-15 w-full items-center gap-3 py-3 pr-3.5 pl-4 text-left transition-colors hover:bg-accent active:bg-accent focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
                    aria-expanded={openMealId === meal._id}
                    onClick={() =>
                      setOpenMealId(openMealId === meal._id ? null : meal._id)
                    }
                  >
                    <span
                      aria-hidden="true"
                      className="hour-mark"
                      data-day-part={
                        toLocalDateString(meal.createdAt) === meal.eatenOn
                          ? dayPart(
                              new Date(meal.createdAt).getHours() +
                                new Date(meal.createdAt).getMinutes() / 60,
                            )
                          : undefined
                      }
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block text-base">
                        {meal.name?.trim() || t.meal}
                      </span>
                      <span className="mt-0.5 block type-footnote text-muted-foreground">
                        <MealLine meal={meal} />
                      </span>
                    </span>
                    <span className="flex shrink-0 items-center gap-1.5">
                      <Value value={meal.totalCalories.toFixed(0)} />
                      <ChevronDown
                        aria-hidden="true"
                        className={cn(
                          'size-4 text-muted-foreground transition-transform motion-reduce:transition-none',
                          openMealId === meal._id && 'rotate-180',
                        )}
                      />
                    </span>
                  </button>
                  {openMealId === meal._id ? (
                    <MealDetails
                      meal={meal}
                      onEdit={(itemId) =>
                        openEditor({
                          mealId: meal._id,
                          itemId,
                          personId: meal.personId,
                          date: meal.eatenOn,
                        })
                      }
                    />
                  ) : null}
                </div>
              ))}
              {loadingPerson ||
              (selected && meals.status === 'LoadingFirstPage') ? (
                <LoadingRows
                  label={t.loadingMeals}
                  rows={
                    focused ? Math.min(3, Math.max(1, focused.mealCount)) : 3
                  }
                  inset
                  rowClassName={MEAL_ROW_HEIGHT}
                />
              ) : null}
            </div>
            {meals.status === 'CanLoadMore' ||
            meals.status === 'LoadingMore' ? (
              <Button
                className="mt-3"
                variant="outline"
                size="sm"
                disabled={meals.status === 'LoadingMore'}
                aria-busy={meals.status === 'LoadingMore'}
                onClick={() => meals.loadMore(PAGE_SIZE)}
              >
                {t.loadMoreMeals}
              </Button>
            ) : null}
          </div>
        </div>
      </PageShell>
      {editor ? (
        <EditorDialog
          title={
            editor.mealId || (draft?.editingMealId && editor.resume)
              ? t.editMeal
              : t.logMeal
          }
          onClose={closeEditor}
          pending={editorPending}
        >
          <Suspense fallback={<EditorSkeleton />}>
            <MealEditor
              initialPersonId={editor.personId}
              initialDate={editor.date}
              mealId={editor.mealId}
              editItemId={editor.itemId}
              resumeDraft={editor.resume}
              onDone={closeEditor}
              onPendingChange={setEditorPending}
            />
          </Suspense>
        </EditorDialog>
      ) : null}
      <ConfirmDestructiveDialog
        open={discardDraft}
        onOpenChange={setDiscardDraft}
        title={t.discardDraftTitle}
        description={t.discardDraftDescription}
        confirmLabel={t.discardDraft}
        onConfirm={() => {
          if (userId) writeMealDraft(userId, null)
          setDraft(null)
          setDiscardDraft(false)
          setDraftConflict(false)
        }}
      />
    </>
  )
}

// An opened meal's foods: a recessed well inset within the meal's cell, from
// the meal name's left edge to its chevron's right edge. It clips a pressed
// row's fill to its corners.
const foodGroupClass =
  'mr-3.5 ml-4 overflow-hidden rounded-xl bg-recessed [--row-inset:1rem]'

function MealDetails({
  meal,
  onEdit,
}: {
  meal: Meal
  /** Opens the editor: on the whole meal, or on one food to correct. */
  onEdit: (itemId?: Id<'mealItems'>) => void
}) {
  const locale = useLocale()
  const t = messages[locale]
  const detail = useQuery(api.meals.getDetail, { mealId: meal._id })
  const archive = useMutation(api.nutrition.setMealArchived)
  const remove = useMutation(api.nutrition.deleteMeal)
  const {
    isRunning,
    runAction,
    confirmAndRunAction,
    isConfirmDialogOpen,
    handleConfirmDialogOpenChange,
    confirmPendingAction,
    pendingConfirmation,
  } = useConfirmableAction()
  // The Log meal sheet's cue, above the same kind of rows: a food's row
  // opens it for correcting. It ends on the kcal column.
  const tapToEdit = (
    <p className="mr-3.5 ml-4 group-label pr-5.5 text-right font-normal">
      {t.tapToEdit}
    </p>
  )
  // The cue, a row per food, as tall as it will be (one line each), the
  // meal's note, which the row already has, and room for the actions row, so
  // the foods replace it in place and the meals below stay. A food's own note
  // isn't known yet; those are rare enough to leave.
  if (detail === undefined)
    return (
      <div className="pb-0.5">
        {tapToEdit}
        <div
          role="status"
          aria-label={t.loadingMealDetails}
          className={cn(foodGroupClass, 'divide-y pr-5.5 pl-4')}
        >
          <SkeletonRows rows={meal.itemCount} className="h-11" />
        </div>
        {meal.notes ? (
          <p className="py-2.5 pr-4 pl-8 type-subhead whitespace-pre-wrap text-muted-foreground">
            {meal.notes}
          </p>
        ) : null}
        <div aria-hidden="true" className="h-15" />
      </div>
    )
  if (!detail)
    return (
      <p className="px-4 pb-4 type-subhead text-muted-foreground">
        {t.mealUnavailable}
      </p>
    )
  // The foods nest under the meal in a quiet recessed group, then the
  // meal's actions. The kcal column and the action group end where the meal
  // row's kcal does (its chevron column, 14 + 16 + 6px, from the cell edge).
  return (
    <div className="pb-0.5">
      {tapToEdit}
      {/* One line per food, as the assistant's meal card lists them: name,
          amount, kcal. The rows share the group's columns, so amounts and
          kcal line up down the meal. */}
      <div
        className={cn(
          foodGroupClass,
          'grid grid-cols-[minmax(0,1fr)_auto_auto] gap-x-3 inset-rows',
        )}
      >
        {detail.items.map((item) => {
          const amount =
            item.sourceType !== 'fixedCalories'
              ? `${formatAmount(item.consumedWeightGrams, locale)} g`
              : item.foodIdentity?.servingLabel
                ? `${formatAmount(item.servingCount ?? 1, locale)} ${item.foodIdentity.servingLabel}`
                : null
          const kcal = `${item.caloriesSnapshot.toFixed(0)} kcal`
          return (
            <div
              key={item._id}
              className="relative col-span-full grid grid-cols-subgrid py-3 pr-5.5 pl-4 type-subhead"
            >
              {/* The whole row corrects that food: the editor opens on its
                  amount, skipping Edit meal and finding the food again. The
                  button lies under the row's text and reads it out itself;
                  the estimate mark stays a target of its own above it. */}
              <button
                type="button"
                disabled={isRunning}
                aria-label={t.editFood(
                  item.nameSnapshot,
                  amount ? `${amount} · ${kcal}` : kcal,
                )}
                onClick={() => onEdit(item._id)}
                className="absolute inset-0 transition-colors hover:bg-accent active:bg-accent focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
              />
              {/* A food without an amount lets its name run into that
                  column. A word too long for the column breaks, so it never
                  runs under the amount. */}
              <p
                className={cn(
                  'pointer-events-none relative wrap-break-word',
                  !amount && 'col-span-2',
                )}
              >
                <span aria-hidden="true">{item.nameSnapshot}</span>{' '}
                <span className="pointer-events-auto">
                  <EstimateNoticeIcon provenance={item.nutritionProvenance} />
                </span>
              </p>
              {amount ? (
                <p
                  aria-hidden="true"
                  className="pointer-events-none relative max-w-28 truncate text-right text-muted-foreground tabular-nums"
                >
                  <span className="type-footnote">{amount}</span>
                </p>
              ) : null}
              <p
                aria-hidden="true"
                className="pointer-events-none relative text-right"
              >
                <Value size="child" value={item.caloriesSnapshot.toFixed(0)} />
              </p>
              {item.notes ? (
                <p className="pointer-events-none relative col-span-full mt-0.5 whitespace-pre-wrap type-footnote text-muted-foreground">
                  {item.notes}
                </p>
              ) : null}
            </div>
          )
        })}
      </div>
      {detail.meal.notes ? (
        <p className="py-2.5 pr-4 pl-8 type-subhead whitespace-pre-wrap text-muted-foreground">
          {detail.meal.notes}
        </p>
      ) : null}
      <fieldset
        disabled={isRunning}
        className="flex flex-wrap items-center justify-end gap-2 py-2.5 pr-9 pl-8"
      >
        {/* One tight right-aligned group: overflow, then Archive, then Edit
            meal, ending on the foods' kcal column. The ghost actions trim
            their side padding (the overflow overlaps the gap), so the visible
            gaps match the 8px one before Edit meal instead of spreading the
            group across the row. */}
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                size="icon-sm"
                variant="ghost"
                className="-mr-2 text-muted-foreground"
                aria-label={t.moreMealActions}
              />
            }
          >
            <Ellipsis />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem
              variant="destructive"
              onClick={() =>
                confirmAndRunAction(t.deleteConfirm, t.mealDeleted, () =>
                  remove({
                    mealId: meal._id,
                    expectedEditRevision: detail.meal.editRevision,
                  }),
                )
              }
            >
              {t.deletePermanently}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <Button
          variant="ghost"
          size="sm"
          className="px-2.5 text-muted-foreground"
          onClick={() =>
            void runAction(
              meal.archived ? t.mealRestored : t.mealArchived,
              () =>
                archive({
                  mealId: meal._id,
                  expectedEditRevision: detail.meal.editRevision,
                  archived: !meal.archived,
                }),
              // The meal leaves this list at once, so a slip costs one tap.
              // Archiving moves the revision on by one.
              {
                action: {
                  label: t.undo,
                  onClick: () => {
                    archive({
                      mealId: meal._id,
                      expectedEditRevision: detail.meal.editRevision + 1,
                      archived: Boolean(meal.archived),
                    }).catch((error: unknown) =>
                      toast.error(toErrorMessage(error, locale)),
                    )
                  },
                },
              },
            )
          }
        >
          <Archive />
          {meal.archived ? t.restore : t.archive}
        </Button>
        <Button variant="outline" size="sm" onClick={() => onEdit()}>
          <Pencil />
          {t.editMeal}
        </Button>
      </fieldset>
      <ConfirmDestructiveDialog
        open={isConfirmDialogOpen}
        onOpenChange={handleConfirmDialogOpenChange}
        onConfirm={confirmPendingAction}
        description={pendingConfirmation?.message}
        disabled={isRunning}
      />
    </div>
  )
}
