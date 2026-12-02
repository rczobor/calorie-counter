import { useCallback, useSyncExternalStore, type ReactNode } from 'react'
import { mutationLatency, useArrived } from './latency'
import {
  getFunctionName,
  type FunctionArgs,
  type FunctionReference,
  type FunctionReturnType,
} from 'convex/server'

import type { Doc, Id } from '../../../convex/_generated/dataModel'
import { api } from '../../../convex/_generated/api'
import {
  createIngredientDoc,
  createCookSessionDoc,
  createCookedFoodDoc,
  createCookedFoodIngredientDoc,
} from '@/tests/factories'
import { createDesignData, withMacroStatus } from './design-scenario'
import { createUsageData } from './usage-scenario'
import {
  buildCheckIn,
  CHECK_IN_LOOKBACK_DAYS,
  shiftDay,
} from '../../../convex/lib/energy'
import { HINTS, type Hint } from '../../../convex/lib/hints'

type DashboardData = {
  people: Array<Doc<'people'>>
  ingredients: Array<Doc<'ingredients'>>
  cookSessions: Array<Doc<'cookSessions'>>
  cookedFoods: Array<Doc<'cookedFoods'>>
  meals: Array<Doc<'meals'>>
  mealItems: Array<Doc<'mealItems'>>
}

type CreateMealItem = (
  | {
      sourceType: 'ingredient'
      ingredientId: Id<'ingredients'>
      consumedWeightGrams: number
    }
  | {
      sourceType: 'customByWeight'
      name: string
      kcalPer100: number
      ignoreCalories: boolean
      consumedWeightGrams: number
      saveToCatalog?: boolean
    }
  | {
      sourceType: 'cookedFood'
      cookedFoodId: Id<'cookedFoods'>
      consumedWeightGrams: number
    }
  | {
      sourceType: 'fixedCalories'
      name: string
      calories: number
    }
) & {
  notes?: string | null
  nutritionProvenance?: Doc<'mealItems'>['nutritionProvenance'] | null
}

type CreateMealArgs = {
  personId: Id<'people'>
  name?: string
  eatenOn: string
  items: CreateMealItem[]
}

type MockMealDetail = {
  meal: Doc<'meals'>
  items: Array<Doc<'mealItems'>>
}

export type MockState = {
  templates: FunctionReturnType<typeof api.savedFoods.listTemplates>['page']
  dashboard: DashboardData
  mealDetails: Record<string, MockMealDetail>
  nextId: number
  savedFoodArchived: boolean
  preferences: FunctionReturnType<typeof api.mcpPreferences.get>
  connected: boolean
  widgets: Array<{ id: string; person: string; createdAt: number }>
  weights: Array<Doc<'weightEntries'>>
  locale: FunctionReturnType<typeof api.userPreferences.getLocale>
  privacyAccepted: boolean
  hasSavedFood: boolean
  /** Hints the account qualifies for; the server derives these from usage. */
  hints: Hint[]
  seenHints: Hint[]
}

// The account's language outlives a reload, as it does on the server.
const ACCOUNT_LOCALE_KEY = 'e2e-account-locale'

// `localStorage['e2e-privacy-consent'] = 'pending'` shows the consent screen;
// every other session starts with consent given.
function readPrivacyAccepted() {
  return (
    typeof localStorage === 'undefined' ||
    localStorage.getItem('e2e-privacy-consent') !== 'pending'
  )
}

// `localStorage['e2e-hints'] = 'assistant,history'` qualifies those hints.
function readHints(): Hint[] {
  if (typeof localStorage === 'undefined') return []
  const listed = (localStorage.getItem('e2e-hints') ?? '').split(',')
  return HINTS.filter((hint) => listed.includes(hint))
}

// `localStorage['e2e-new-account'] = 'true'` starts with people and goals but
// nothing logged, cooked or saved yet, for the empty states.
function asNewAccount(initial: MockState): MockState {
  if (
    typeof localStorage === 'undefined' ||
    localStorage.getItem('e2e-new-account') !== 'true'
  )
    return initial
  return {
    ...initial,
    dashboard: {
      ...initial.dashboard,
      ingredients: [],
      cookSessions: [],
      cookedFoods: [],
      meals: [],
      mealItems: [],
    },
    mealDetails: {},
    templates: [],
    hasSavedFood: false,
    // `localStorage['e2e-assistant'] = 'connected'` keeps an assistant.
    connected: localStorage.getItem('e2e-assistant') === 'connected',
  }
}

function readAccountLocale(): MockState['locale'] {
  // The dev server also renders this module, where there is no storage.
  const value =
    typeof localStorage === 'undefined'
      ? null
      : localStorage.getItem(ACCOUNT_LOCALE_KEY)
  return value === 'en' || value === 'hu' ? value : null
}

const ownerUserId = 'e2e-user' as Id<'users'>
const householdId = 'e2e-household' as Id<'households'>
const sessionId = 'cccccccccccccccccccc' as Id<'cookSessions'>
const cookedFoodId = 'dddddddddddddddddddd' as Id<'cookedFoods'>
const ingredientId = 'iiiiiiiiiiiiiiiiiiii' as Id<'ingredients'>
const savedFoodId = 'ffffffffffffffffffff' as Id<'mcpSavedFoods'>
const initialPreferences: FunctionReturnType<typeof api.mcpPreferences.get> = {
  householdId: 'e2e-household' as Id<'households'>,
  personId: 'aaaaaaaaaaaaaaaaaaaa' as Id<'people'>,
  timeZone: 'Europe/Budapest',
  confirmationMode: 'always',
  householdName: 'My household',
  personName: 'Alex',
  available: true,
}

function localDateString(timestamp: number) {
  const date = new Date(timestamp)
  const year = date.getFullYear()
  const month = `${date.getMonth() + 1}`.padStart(2, '0')
  const day = `${date.getDate()}`.padStart(2, '0')
  return `${year}-${month}-${day}`
}

function createInitialState(): MockState {
  const now = Date.now()
  const today = localDateString(now)
  const personId = 'aaaaaaaaaaaaaaaaaaaa' as Id<'people'>
  const mealId = 'e2e-meal-breakfast' as Id<'meals'>
  const mealItemId = 'e2e-meal-item-breakfast' as Id<'mealItems'>

  const person: Doc<'people'> = {
    _id: personId,
    _creationTime: now - 10_000,
    ownerUserId,
    householdId,
    name: 'Alex',
    currentDailyGoalKcal: 2100,
    archived: false,
    editRevision: 0,
    createdAt: now - 10_000,
  }
  const meal: Doc<'meals'> = {
    _id: mealId,
    _creationTime: now - 5_000,
    ownerUserId,
    householdId,
    personId,
    name: 'Seeded breakfast',
    eatenOn: today,
    archived: false,
    totalCalories: 250,
    itemCount: 1,
    editRevision: 0,
    createdAt: now - 5_000,
  }
  const mealItem: Doc<'mealItems'> = {
    _id: mealItemId,
    _creationTime: now - 5_000,
    ownerUserId,
    householdId,
    mealId,
    sourceType: 'fixedCalories',
    nameSnapshot: 'Seeded oatmeal',
    caloriesSnapshot: 250,
  }

  return {
    dashboard: {
      people: [
        person,
        {
          ...person,
          _id: 'bbbbbbbbbbbbbbbbbbbb' as Id<'people'>,
          name: 'Viki',
        },
      ],
      ingredients: [
        createIngredientDoc(ingredientId, 'Beans', {
          ownerUserId,
          householdId,
          kcalPer100: 100,
        }),
      ],
      cookSessions: [
        createCookSessionDoc(sessionId, 'Weekend cooking', {
          ownerUserId,
          householdId,
          cookedAt: now - 86400000,
        }),
      ],
      cookedFoods: [
        createCookedFoodDoc(cookedFoodId, sessionId, 'Homemade chili', {
          ownerUserId,
          householdId,
          finishedWeightGrams: 1000,
          totalCalories: 1200,
          kcalPer100: 120,
        }),
      ],
      meals: [meal],
      mealItems: [],
    },
    mealDetails: {
      [mealId]: { meal, items: [mealItem] },
    },
    nextId: 1,
    templates: [
      withMacroStatus({
        _id: 'e2e-template' as Id<'mealTemplates'>,
        _creationTime: 1,
        name: 'Regular breakfast',
        sourceMealId: mealId,
        sourceItemIds: [mealItemId],
        ingredientIds: [],
        cookedFoodIds: [],
        savedFoodIds: [],
        editRevision: 0,
        createdAt: 1,
        items: [
          {
            sourceType: 'customByWeight',
            name: 'Oats',
            kcalPer100: 350,
            ignoreCalories: false,
            consumedWeightGrams: 50,
            foodIdentity: { basis: 'g', brand: 'Oat Brand' },
            nutritionProvenance: {
              kind: 'provided',
              origin: 'label',
              source: 'Packaging',
              assumptions: '350 kcal / 100 g.',
            },
          },
          {
            sourceType: 'fixedCalories',
            name: 'Cookies',
            calories: 200,
            servingCount: 2,
            foodIdentity: {
              basis: 'serving',
              servingLabel: 'cookies',
              brand: 'Cookie Brand',
            },
          },
        ],
      }),
    ],
    savedFoodArchived: false,
    preferences: initialPreferences,
    connected: true,
    widgets: [],
    weights: [],
    locale: readAccountLocale(),
    privacyAccepted: readPrivacyAccepted(),
    hasSavedFood: true,
    hints: readHints(),
    seenHints: [],
  }
}

let state: MockState = asNewAccount(
  import.meta.env.VITE_E2E_SCENARIO === 'design'
    ? {
        ...createInitialState(),
        ...createDesignData(Date.now(), ownerUserId, householdId),
      }
    : createInitialState(),
)
const listeners = new Set<() => void>()

// `?e2eHold=session|household|data` freezes one loading layer so design
// captures can photograph it: session keeps auth pending, household keeps the
// household list pending, and data keeps every other read pending.
const hold =
  typeof window === 'undefined'
    ? null
    : new URLSearchParams(window.location.search).get('e2eHold')

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

function getSnapshot() {
  return state
}

function publish(nextState: MockState) {
  state = nextState
  for (const listener of listeners) {
    listener()
  }
}

function caloriesForItem(item: CreateMealItem) {
  if (item.sourceType === 'fixedCalories') {
    return item.calories
  }
  if (item.sourceType === 'customByWeight') {
    return item.ignoreCalories
      ? 0
      : (item.consumedWeightGrams * item.kcalPer100) / 100
  }
  if (item.sourceType === 'ingredient') {
    const ingredient = state.dashboard.ingredients.find(
      (candidate) => candidate._id === item.ingredientId,
    )
    if (!ingredient || ingredient.ignoreCalories) {
      return 0
    }
    return (item.consumedWeightGrams * ingredient.kcalPer100) / 100
  }
  const cookedFood = state.dashboard.cookedFoods.find(
    (candidate) => candidate._id === item.cookedFoodId,
  )
  return cookedFood
    ? (item.consumedWeightGrams * cookedFood.kcalPer100) / 100
    : 0
}

function createMealItemDocument(
  item: CreateMealItem,
  index: number,
  mealId: Id<'meals'>,
  createdAt: number,
): Doc<'mealItems'> {
  const id = `e2e-meal-item-${state.nextId}-${index}` as Id<'mealItems'>
  const common = {
    _id: id,
    _creationTime: createdAt,
    ownerUserId,
    householdId,
    mealId,
    caloriesSnapshot: caloriesForItem(item),
    notes: item.notes ?? undefined,
    nutritionProvenance: item.nutritionProvenance ?? undefined,
  }

  if (item.sourceType === 'fixedCalories') {
    return {
      ...common,
      sourceType: 'fixedCalories',
      nameSnapshot: item.name,
    }
  }
  if (item.sourceType === 'customByWeight') {
    return {
      ...common,
      sourceType: 'customByWeight',
      nameSnapshot: item.name,
      consumedWeightGrams: item.consumedWeightGrams,
      kcalPer100Snapshot: item.kcalPer100,
      kcalBasisUnitSnapshot: 'g',
      ignoreCaloriesSnapshot: item.ignoreCalories,
    }
  }
  if (item.sourceType === 'ingredient') {
    const ingredient = state.dashboard.ingredients.find(
      (candidate) => candidate._id === item.ingredientId,
    )
    return {
      ...common,
      sourceType: 'ingredient',
      ingredientId: item.ingredientId,
      nameSnapshot: ingredient?.name ?? 'Ingredient',
      consumedWeightGrams: item.consumedWeightGrams,
      kcalPer100Snapshot: ingredient?.kcalPer100 ?? 0,
      kcalBasisUnitSnapshot: ingredient?.kcalBasisUnit ?? 'g',
      ignoreCaloriesSnapshot: ingredient?.ignoreCalories ?? false,
    }
  }
  const cookedFood = state.dashboard.cookedFoods.find(
    (candidate) => candidate._id === item.cookedFoodId,
  )
  return {
    ...common,
    sourceType: 'cookedFood',
    cookedFoodId: item.cookedFoodId,
    nameSnapshot: cookedFood?.name ?? 'Cooked food',
    consumedWeightGrams: item.consumedWeightGrams,
    kcalPer100Snapshot: cookedFood?.kcalPer100 ?? 0,
    kcalBasisUnitSnapshot: 'g',
    ignoreCaloriesSnapshot: false,
  }
}

function createMeal(args: CreateMealArgs) {
  const person = state.dashboard.people.find(
    (candidate) => candidate._id === args.personId && !candidate.archived,
  )
  if (!person) {
    throw new Error('Person not found.')
  }
  if (args.items.length === 0) {
    throw new Error('A meal must contain at least one item.')
  }

  const createdAt = Date.now()
  const mealId = `e2e-meal-${state.nextId}` as Id<'meals'>
  const items = args.items.map((item, index) =>
    createMealItemDocument(item, index, mealId, createdAt),
  )
  const meal: Doc<'meals'> = {
    _id: mealId,
    _creationTime: createdAt,
    ownerUserId,
    householdId,
    personId: args.personId,
    name: args.name,
    eatenOn: args.eatenOn,
    archived: false,
    totalCalories: items.reduce(
      (total, item) => total + item.caloriesSnapshot,
      0,
    ),
    itemCount: items.length,
    editRevision: 0,
    createdAt,
  }

  publish({
    ...state,
    dashboard: {
      ...state.dashboard,
      meals: [meal, ...state.dashboard.meals],
    },
    mealDetails: {
      ...state.mealDetails,
      [mealId]: { meal, items },
    },
    nextId: state.nextId + 1,
  })
  return mealId
}

function weightDto(entry: Doc<'weightEntries'>) {
  return {
    _id: entry._id,
    personId: entry.personId,
    measuredOn: entry.measuredOn,
    weightKg: entry.weightKg,
    editRevision: entry.editRevision,
  }
}

function weightsFor(snapshot: MockState, personId: Id<'people'>) {
  return snapshot.weights
    .filter((entry) => entry.personId === personId)
    .sort((a, b) => a.measuredOn.localeCompare(b.measuredOn))
}

function withoutOwner<T extends { ownerUserId?: string }>(document: T) {
  const copy: Partial<T> = { ...document }
  delete copy.ownerUserId
  return copy as Omit<T, 'ownerUserId'>
}

/** A person as the people queries return it to the e2e account. */
function personView({ userId, ...person }: Doc<'people'>) {
  return {
    ...withoutOwner(person),
    ...(userId && {
      linkedAccount: userId === ownerUserId ? 'you' : 'other',
    }),
  }
}

function dayNutrition(
  snapshot: MockState,
  personId: Id<'people'>,
  eatenOn: string,
) {
  const person = snapshot.dashboard.people.find((p) => p._id === personId)
  const meals = snapshot.dashboard.meals.filter(
    (meal) =>
      meal.personId === personId && meal.eatenOn === eatenOn && !meal.archived,
  )
  const consumedCalories = meals.reduce(
    (sum, meal) => sum + meal.totalCalories,
    0,
  )
  const goalKcal = person?.currentDailyGoalKcal ?? 0
  const covered = meals.flatMap((meal) => (meal.macros ? [meal.macros] : []))
  const macros = covered.length
    ? {
        proteinG: covered.reduce((sum, m) => sum + m.proteinG, 0),
        carbsG: covered.reduce((sum, m) => sum + m.carbsG, 0),
        fatG: covered.reduce((sum, m) => sum + m.fatG, 0),
        coveredCalories: covered.reduce((sum, m) => sum + m.coveredCalories, 0),
      }
    : undefined
  // As the server does: a per-kg protein goal and the intake per kg need a
  // weigh-in, and another member's weight stays private.
  const weight =
    person && (!person.userId || person.userId === ownerUserId)
      ? weightsFor(snapshot, personId)
          .filter((entry) => entry.measuredOn <= eatenOn)
          .at(-1)
      : undefined
  const goals = person?.macroGoals
  return {
    personId,
    person: person?.name ?? '',
    eatenOn,
    consumedCalories,
    macros,
    macroTargets: goals && {
      proteinG:
        goals.proteinG ??
        (goals.proteinGPerKg !== undefined && weight
          ? goals.proteinGPerKg * weight.weightKg
          : undefined),
      proteinGPerKg: goals.proteinGPerKg,
      carbsG: goals.carbsG,
      fatG: goals.fatG,
    },
    proteinPerKg:
      macros && weight ? macros.proteinG / weight.weightKg : undefined,
    goalKcal,
    remainingCalories: goalKcal - consumedCalories,
    mealCount: meals.length,
  }
}

type PaginatedItem<Query extends FunctionReference<'query'>> =
  FunctionReturnType<Query> extends { page: Array<infer Item> } ? Item : never

export function usePaginatedQuery<Query extends FunctionReference<'query'>>(
  query: Query,
  args: Omit<FunctionArgs<Query>, 'paginationOpts'> | 'skip',
  options: { initialNumItems: number },
) {
  const snapshot = useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
  const loadMore = useCallback((numItems: number) => {
    void numItems
  }, [])
  void options
  const arrived = useArrived(getFunctionName(query), args)

  if (args === 'skip') {
    return {
      results: [] as PaginatedItem<Query>[],
      status: 'Exhausted' as const,
      loadMore,
    }
  }
  if (hold === 'data' || !arrived) {
    return {
      results: [] as PaginatedItem<Query>[],
      status: 'LoadingFirstPage' as const,
      loadMore,
    }
  }

  const functionName = getFunctionName(query)
  let results: unknown[] = []
  if (functionName === 'people:listForDay') {
    const input = args as { archived: boolean; eatenOn: string }
    results = snapshot.dashboard.people
      .filter((p) => p.archived === input.archived)
      .map((p) => ({
        ...personView(p),
        ...dayNutrition(snapshot, p._id, input.eatenOn),
      }))
  } else if (functionName === 'savedFoods:listTemplates') {
    const input = args as { search?: string }
    results = snapshot.templates.filter(
      (template) =>
        !input.search ||
        template.name.toLowerCase().includes(input.search.toLowerCase()),
    )
  } else if (functionName === 'savedFoods:list') {
    const input = args as { archived: boolean; search?: string }
    results =
      snapshot.hasSavedFood &&
      input.archived === snapshot.savedFoodArchived &&
      (!input.search || 'vitamins'.includes(input.search.toLowerCase()))
        ? [
            {
              _id: savedFoodId,
              _creationTime: 1,
              name: 'Vitamins',
              nutrition: { kind: 'fixedCalories', calories: 14 },
              nutritionProvenance: {
                kind: 'provided',
                source: 'User-provided label',
                assumptions: 'One tablet',
              },
              createdAt: 1,
              ...(snapshot.savedFoodArchived ? { archivedAt: 1 } : {}),
            },
          ]
        : []
  } else if (functionName === 'history:list') {
    const input = args as {
      personId: Id<'people'>
      startDate: string
      endDate: string
    }
    const dates = [
      ...new Set(
        snapshot.dashboard.meals
          .filter(
            (m) =>
              m.personId === input.personId &&
              m.eatenOn >= input.startDate &&
              m.eatenOn <= input.endDate,
          )
          .map((m) => m.eatenOn),
      ),
    ]
    results = dates.map((date) => ({
      _id: 'summary-' + date,
      _creationTime: 1,
      ...dayNutrition(snapshot, input.personId, date),
      createdAt: 1,
      updatedAt: 1,
    }))
  } else if (functionName === 'cooking:listCookedFoods') {
    const input = args as { archived: boolean }
    results = snapshot.dashboard.cookedFoods
      .filter((food) => food.archived === input.archived)
      .map(withoutOwner)
  } else if (functionName === 'people:listGoalHistory') {
    const input = args as { personId: Id<'people'> }
    const goalKcal =
      snapshot.dashboard.people.find((p) => p._id === input.personId)
        ?.currentDailyGoalKcal ?? 2100
    const goal = (
      id: string,
      effectiveDate: string,
      kcal: number,
      createdAt: string,
      reason?: string,
    ) => ({
      _id: id,
      _creationTime: Date.parse(createdAt),
      personId: input.personId,
      effectiveDate,
      goalKcal: kcal,
      reason,
      createdAt: Date.parse(createdAt),
    })
    // Server order; the second goal was replaced the same day.
    results = [
      goal('goal-current', '2026-02-01', goalKcal, '2026-02-01T18:05'),
      goal(
        'goal-replaced',
        '2026-02-01',
        goalKcal + 20,
        '2026-02-01T08:40',
        'Calculator: lose 1% a week',
      ),
      goal(
        'goal-initial',
        '2026-01-01',
        goalKcal,
        '2026-01-01T10:00',
        'Initial goal',
      ),
    ]
  } else if (functionName === 'people:list') {
    const archived = (args as { archived: boolean }).archived
    results = snapshot.dashboard.people
      .filter((person) => person.archived === archived)
      .map(personView)
  } else if (functionName === 'catalog:listIngredients') {
    const queryArgs = args as {
      archived: boolean
      kcalBasisUnit?: string
    }
    results = snapshot.dashboard.ingredients
      .filter(
        (ingredient) =>
          ingredient.archived === queryArgs.archived &&
          (queryArgs.kcalBasisUnit === undefined ||
            ingredient.kcalBasisUnit === queryArgs.kcalBasisUnit),
      )
      .map(withoutOwner)
  } else if (functionName === 'cooking:listSessions') {
    const archived = (args as { archived: boolean }).archived
    results = snapshot.dashboard.cookSessions
      .filter((session) => session.archived === archived)
      .map(withoutOwner)
  } else if (functionName === 'cooking:listCookedFoodsForSession') {
    const { archived, cookSessionId } = args as {
      archived: boolean
      cookSessionId: Id<'cookSessions'>
    }
    results = snapshot.dashboard.cookedFoods
      .filter(
        (food) =>
          food.cookSessionId === cookSessionId && food.archived === archived,
      )
      .map(withoutOwner)
  } else if (functionName === 'weight:list') {
    const { personId } = args as { personId: Id<'people'> }
    results = weightsFor(snapshot, personId).reverse().map(weightDto)
  } else if (functionName === 'meals:listForDay') {
    const { archived, eatenOn, personId } = args as {
      archived?: boolean
      eatenOn: string
      personId: Id<'people'>
    }
    results = snapshot.dashboard.meals
      .filter(
        (meal) =>
          meal.personId === personId &&
          meal.eatenOn === eatenOn &&
          (archived === undefined || meal.archived === archived),
      )
      .map((meal) => ({
        ...withoutOwner(meal),
        estimateCount: (snapshot.mealDetails[meal._id]?.items ?? []).filter(
          (item) =>
            item.nutritionProvenance &&
            item.nutritionProvenance.kind !== 'provided',
        ).length,
        amountLineCount: (snapshot.mealDetails[meal._id]?.items ?? []).filter(
          (item) =>
            item.sourceType !== 'fixedCalories' ||
            Boolean(item.foodIdentity?.servingLabel),
        ).length,
      }))
  }

  return {
    results: results as PaginatedItem<Query>[],
    status: 'Exhausted' as const,
    loadMore,
  }
}

export function useQuery<Query extends FunctionReference<'query'>>(
  query: Query,
  args?: FunctionArgs<Query> | 'skip',
): FunctionReturnType<Query> | undefined {
  const snapshot = useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
  const arrived = useArrived(getFunctionName(query), args ?? {})
  if (args === 'skip' || !arrived) {
    return undefined
  }

  const functionName = getFunctionName(query)
  // Consent is checked before the household list, so it waits with it.
  if (
    functionName === 'households:list' || functionName === 'privacy:consent'
      ? hold === 'household'
      : hold === 'data'
  )
    return undefined
  if (functionName === 'households:list')
    return [
      { _id: 'e2e-household', name: 'My household', role: 'admin' },
      { _id: 'e2e-shared-household', name: 'Shared household', role: 'member' },
    ] as FunctionReturnType<Query>
  if (functionName === 'households:members')
    return [
      { _id: 'e2e-member', name: 'Alex', role: 'admin', isYou: true },
    ] as FunctionReturnType<Query>
  if (functionName === 'households:inspectInvitation')
    return null as FunctionReturnType<Query>
  if (functionName === 'aiMealDraft:isEnabled')
    return true as FunctionReturnType<Query>
  if (functionName === 'mcp:getConfiguration')
    return {
      enabled: true,
      url: 'https://example.invalid/mcp',
    } as FunctionReturnType<Query>
  if (functionName === 'mcp:listConnections')
    return (
      snapshot.connected
        ? [
            {
              id: 'e2e-connection',
              name: 'ChatGPT',
              scopes: ['nutrition:read', 'meals:write', 'cooking:write'],
            },
          ]
        : []
    ) as FunctionReturnType<Query>
  if (functionName === 'hints:assistantConnected')
    return snapshot.connected as FunctionReturnType<Query>
  if (functionName === 'hints:eligible')
    return snapshot.hints.filter(
      (hint) => !snapshot.seenHints.includes(hint),
    ) as FunctionReturnType<Query>
  if (functionName === 'widgets:list')
    return snapshot.widgets as FunctionReturnType<Query>
  if (functionName === 'widgets:count')
    return snapshot.widgets.length as FunctionReturnType<Query>
  if (functionName === 'mcpPreferences:get')
    return snapshot.preferences as FunctionReturnType<Query>
  if (functionName === 'userPreferences:getLocale')
    return snapshot.locale as FunctionReturnType<Query>
  // `localStorage['e2e-super-admin'] = 'true'` signs in as the app's admin.
  if (functionName === 'admin:isSuperAdmin')
    return (typeof localStorage !== 'undefined' &&
      localStorage.getItem('e2e-super-admin') ===
        'true') as FunctionReturnType<Query>
  if (functionName === 'admin:engagement')
    return createUsageData(
      (args as { today: string }).today,
    ) as FunctionReturnType<Query>
  if (functionName === 'privacy:consent')
    return {
      accepted: snapshot.privacyAccepted,
    } as FunctionReturnType<Query>
  if (functionName === 'meals:getDayNutrition') {
    const input = args as { personId: Id<'people'>; eatenOn: string }
    return dayNutrition(
      snapshot,
      input.personId,
      input.eatenOn,
    ) as FunctionReturnType<Query>
  }
  if (functionName === 'history:goalsForRange') {
    const input = args as { personId: Id<'people'> }
    return [
      {
        _id: 'e2e-goal',
        _creationTime: 1,
        personId: input.personId,
        effectiveDate: '2026-01-01',
        goalKcal:
          snapshot.dashboard.people.find((p) => p._id === input.personId)
            ?.currentDailyGoalKcal ?? 2100,
        createdAt: 1,
      },
    ] as FunctionReturnType<Query>
  }
  if (functionName === 'cooking:getCookedFoodDetail') {
    const input = args as { cookedFoodId: Id<'cookedFoods'> }
    const food = snapshot.dashboard.cookedFoods.find(
      (f) => f._id === input.cookedFoodId,
    )
    return (
      food
        ? {
            cookedFood: withoutOwner(food),
            cookSession: withoutOwner(snapshot.dashboard.cookSessions[0]),
            ingredients: [
              withoutOwner(
                createCookedFoodIngredientDoc('e2e-cooking-line', food._id, {
                  ingredientId,
                  ingredientNameSnapshot: 'Beans',
                  ingredientKcalPer100Snapshot: 100,
                  ingredientKcalBasisUnitSnapshot: 'g',
                  referenceAmount: 1200,
                  referenceUnit: 'g',
                  countedAmount: 1200,
                  ingredientCaloriesSnapshot: 1200,
                }),
              ),
            ],
            group: null,
            linkedRecipe: null,
          }
        : null
    ) as FunctionReturnType<Query>
  }
  if (functionName === 'weight:listRange') {
    const { personId, startDate, endDate } = args as {
      personId: Id<'people'>
      startDate: string
      endDate: string
    }
    return weightsFor(snapshot, personId)
      .filter(
        (entry) => entry.measuredOn >= startDate && entry.measuredOn <= endDate,
      )
      .map(weightDto) as FunctionReturnType<Query>
  }
  if (functionName === 'weight:latestOnOrBefore') {
    const { personId, date } = args as { personId: Id<'people'>; date: string }
    const latest = weightsFor(snapshot, personId)
      .filter((entry) => entry.measuredOn <= date)
      .at(-1)
    return (latest ? weightDto(latest) : null) as FunctionReturnType<Query>
  }
  if (functionName === 'energy:checkIn') {
    const { personId, today } = args as FunctionArgs<typeof api.energy.checkIn>
    const person = snapshot.dashboard.people.find((p) => p._id === personId)
    const firstDay = shiftDay(today, -CHECK_IN_LOOKBACK_DAYS)
    const totals = new Map<string, number>()
    for (const meal of snapshot.dashboard.meals)
      if (
        meal.personId === personId &&
        !meal.archived &&
        meal.eatenOn >= firstDay &&
        meal.eatenOn < today
      )
        totals.set(
          meal.eatenOn,
          (totals.get(meal.eatenOn) ?? 0) + meal.totalCalories,
        )
    const weights = weightsFor(snapshot, personId).filter(
      (entry) => entry.measuredOn <= today,
    )
    return buildCheckIn({
      today,
      intake: [...totals]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([date, kcal]) => ({ date, kcal })),
      weights: weights
        .filter((entry) => entry.measuredOn >= firstDay)
        .map((entry) => ({ date: entry.measuredOn, kg: entry.weightKg })),
      latestWeightKg: weights.at(-1)?.weightKg ?? null,
      goalKcal: person?.currentDailyGoalKcal ?? 2100,
      // As in the seeded goal history.
      goalChangedOn: '2026-02-01',
      profile: person?.energyProfile,
      plan: person?.goalPlan,
    }) as FunctionReturnType<Query>
  }
  if (functionName === 'mcp:getAuthRequest')
    return null as FunctionReturnType<Query>
  if (functionName === 'people:tracksMacros')
    return snapshot.dashboard.people.some(
      (person) => !person.archived && person.macroGoals,
    ) as FunctionReturnType<Query>
  if (functionName === 'people:linkedToMe')
    return (snapshot.dashboard.people.find(
      (person) => person.userId === ownerUserId,
    )?._id ?? null) as FunctionReturnType<Query>
  if (functionName === 'people:get') {
    const personId = (args as { personId: Id<'people'> }).personId
    const person = snapshot.dashboard.people.find(
      (candidate) => candidate._id === personId,
    )
    return (person ? personView(person) : null) as FunctionReturnType<Query>
  }
  if (functionName === 'cooking:getSession') {
    const sessionId = (args as { sessionId: Id<'cookSessions'> }).sessionId
    const session = snapshot.dashboard.cookSessions.find(
      (candidate) => candidate._id === sessionId,
    )
    return (session ? withoutOwner(session) : null) as FunctionReturnType<Query>
  }
  if (functionName === 'meals:getDaySummary') {
    const { eatenOn, personId } = args as {
      eatenOn: string
      personId: Id<'people'>
    }
    const meals = snapshot.dashboard.meals.filter(
      (meal) =>
        meal.personId === personId &&
        meal.eatenOn === eatenOn &&
        !meal.archived,
    )
    if (meals.length === 0) {
      return null as FunctionReturnType<Query>
    }
    const createdAt = Math.min(...meals.map((meal) => meal.createdAt))
    const updatedAt = Math.max(...meals.map((meal) => meal.createdAt))
    return {
      _id: `e2e-summary-${personId}-${eatenOn}` as Id<'dailySummaries'>,
      _creationTime: createdAt,
      personId,
      eatenOn,
      consumedCalories: meals.reduce(
        (total, meal) => total + meal.totalCalories,
        0,
      ),
      mealCount: meals.length,
      createdAt,
      updatedAt,
    } as FunctionReturnType<Query>
  }
  if (functionName === 'meals:getDetail') {
    const mealId = (args as { mealId?: Id<'meals'> } | undefined)?.mealId
    const detail = mealId ? snapshot.mealDetails[mealId] : undefined
    return (detail
      ? {
          meal: withoutOwner(detail.meal),
          items: detail.items.map(withoutOwner),
        }
      : null) as unknown as FunctionReturnType<Query>
  }
  return undefined
}

export function useMutation<Mutation extends FunctionReference<'mutation'>>(
  mutation: Mutation,
) {
  const functionName = getFunctionName(mutation)
  return useCallback(
    async (args: FunctionArgs<Mutation>) => {
      await mutationLatency()
      if (functionName === 'households:ensurePersonal')
        return 'e2e-household' as FunctionReturnType<Mutation>
      if (functionName === 'hints:setSeen') {
        const { hint } = args as FunctionArgs<typeof api.hints.setSeen>
        publish({ ...state, seenHints: [...state.seenHints, hint] })
        return null as FunctionReturnType<Mutation>
      }
      if (functionName === 'weight:record') {
        const input = args as FunctionArgs<typeof api.weight.record>
        const existing = state.weights.find(
          (entry) =>
            entry.personId === input.personId &&
            entry.measuredOn === input.measuredOn,
        )
        if (existing && existing.weightKg !== input.weightKg) {
          if (input.expectedEditRevision !== existing.editRevision)
            throw new Error('Weight changed since it was read.')
          publish({
            ...state,
            weights: state.weights.map((entry) =>
              entry === existing
                ? {
                    ...entry,
                    weightKg: input.weightKg,
                    editRevision: entry.editRevision + 1,
                  }
                : entry,
            ),
          })
        }
        if (existing) return existing._id as FunctionReturnType<Mutation>
        const now = Date.now()
        const entry: Doc<'weightEntries'> = {
          _id: `e2e-weight-${state.nextId}` as Id<'weightEntries'>,
          _creationTime: now,
          ownerUserId,
          householdId,
          personId: input.personId,
          measuredOn: input.measuredOn,
          weightKg: input.weightKg,
          editRevision: 0,
          createdAt: now,
          updatedAt: now,
        }
        publish({
          ...state,
          nextId: state.nextId + 1,
          weights: [...state.weights, entry],
        })
        return entry._id as FunctionReturnType<Mutation>
      }
      if (functionName === 'nutrition:setPersonLinkedToMe') {
        const { personId, linked } = args as FunctionArgs<
          typeof api.nutrition.setPersonLinkedToMe
        >
        publish({
          ...state,
          dashboard: {
            ...state.dashboard,
            people: state.dashboard.people.map((person) => ({
              ...person,
              userId:
                person._id === personId
                  ? linked
                    ? ownerUserId
                    : undefined
                  : linked && person.userId === ownerUserId
                    ? undefined
                    : person.userId,
            })),
          },
        })
        return null as FunctionReturnType<Mutation>
      }
      if (
        functionName === 'nutrition:updatePerson' ||
        functionName === 'nutrition:updatePersonGoal'
      ) {
        const input = args as Partial<
          FunctionArgs<typeof api.nutrition.updatePerson>
        > &
          Pick<
            FunctionArgs<typeof api.nutrition.updatePersonGoal>,
            'personId' | 'expectedEditRevision'
          >
        const person = state.dashboard.people.find(
          (candidate) => candidate._id === input.personId,
        )
        if (!person) throw new Error('Person not found.')
        if ((person.editRevision ?? 0) !== input.expectedEditRevision)
          throw new Error('Person changed since it was read.')
        const next: Doc<'people'> = {
          ...person,
          name: input.name?.trim() ?? person.name,
          currentDailyGoalKcal: input.goalKcal ?? person.currentDailyGoalKcal,
          energyProfile: input.energyProfile ?? person.energyProfile,
          goalPlan:
            input.goalPlan === undefined
              ? person.goalPlan
              : (input.goalPlan ?? undefined),
          macroGoals:
            input.macroGoals === undefined
              ? person.macroGoals
              : (input.macroGoals ?? undefined),
          editRevision: (person.editRevision ?? 0) + 1,
        }
        publish({
          ...state,
          dashboard: {
            ...state.dashboard,
            people: state.dashboard.people.map((candidate) =>
              candidate._id === person._id ? next : candidate,
            ),
          },
        })
        return null as FunctionReturnType<Mutation>
      }
      if (functionName === 'weight:remove') {
        const { entryId } = args as FunctionArgs<typeof api.weight.remove>
        publish({
          ...state,
          weights: state.weights.filter((entry) => entry._id !== entryId),
        })
        return null as FunctionReturnType<Mutation>
      }
      if (functionName === 'savedFoods:setArchived') {
        const savedFoodArchived = (
          args as FunctionArgs<typeof api.savedFoods.setArchived>
        ).archived
        publish({ ...state, savedFoodArchived })
        return null as FunctionReturnType<Mutation>
      }
      if (functionName === 'savedFoods:updateTemplate') {
        const { input } = args as FunctionArgs<
          typeof api.savedFoods.updateTemplate
        >
        if (input.action === 'save')
          throw new Error('Create templates from MCP meal history.')
        if (input.action === 'refresh')
          throw new Error('Refresh templates from MCP.')
        const template = state.templates.find(
          (template) => template._id === input.templateId,
        )
        if (!template || template.editRevision !== input.expectedEditRevision)
          throw new Error('Template changed since editing began.')
        if (input.action === 'delete')
          publish({
            ...state,
            templates: state.templates.filter(
              (template) => template._id !== input.templateId,
            ),
          })
        else {
          const items =
            input.items?.map((item) => {
              if (item.sourceType === 'savedFood')
                return {
                  sourceType: 'fixedCalories' as const,
                  name: 'Vitamins',
                  calories:
                    14 *
                    ('servings' in item.portion ? item.portion.servings : 1),
                  servingCount:
                    'servings' in item.portion ? item.portion.servings : 1,
                }
              if (
                item.sourceType !== 'customByWeight' &&
                item.sourceType !== 'fixedCalories'
              )
                throw new Error('Choose a frozen or saved food.')
              return item
            }) ?? template.items
          publish({
            ...state,
            templates: state.templates.map((current) =>
              current._id === template._id
                ? withMacroStatus({
                    ...current,
                    name: input.name ?? current.name,
                    items,
                    editRevision: current.editRevision + 1,
                  })
                : current,
            ),
          })
        }
        return {
          templateId: template._id,
          name: template.name,
          deleted: input.action === 'delete',
        } as FunctionReturnType<Mutation>
      }
      if (functionName === 'mcpPreferences:update') {
        const input = (args as FunctionArgs<typeof api.mcpPreferences.update>)
          .preferences
        const preferences = input
          ? {
              ...input,
              householdName: 'My household',
              personName:
                state.dashboard.people.find((p) => p._id === input.personId)
                  ?.name ?? null,
              available: true,
            }
          : null
        publish({ ...state, preferences })
        return null as FunctionReturnType<Mutation>
      }
      if (functionName === 'userPreferences:setLocale') {
        const { locale } = args as FunctionArgs<
          typeof api.userPreferences.setLocale
        >
        localStorage.setItem(ACCOUNT_LOCALE_KEY, locale)
        publish({ ...state, locale })
        return null as FunctionReturnType<Mutation>
      }
      if (functionName === 'privacy:accept') {
        publish({ ...state, privacyAccepted: true })
        return null as FunctionReturnType<Mutation>
      }
      if (functionName === 'account:deleteMyAccount') {
        publish({ ...state, privacyAccepted: false })
        return null as FunctionReturnType<Mutation>
      }
      if (functionName === 'widgets:create') {
        const { personId } = args as FunctionArgs<typeof api.widgets.create>
        const person = state.dashboard.people.find(
          (row) => row._id === personId,
        )
        const id = `e2e-widget-${state.widgets.length + 1}`
        publish({
          ...state,
          widgets: [
            ...state.widgets,
            {
              id,
              person: person?.name ?? '',
              createdAt: Date.now(),
            },
          ],
        })
        return {
          id,
          token: 'ccw_e2e-synthetic-token',
          url: 'https://example.invalid/widget/today',
        } as FunctionReturnType<Mutation>
      }
      if (functionName === 'widgets:remove') {
        const { id } = args as FunctionArgs<typeof api.widgets.remove>
        publish({
          ...state,
          widgets: state.widgets.filter((row) => row.id !== id),
        })
        return null as FunctionReturnType<Mutation>
      }
      if (functionName === 'mcp:revokeConnection') {
        publish({ ...state, connected: false })
        return null as FunctionReturnType<Mutation>
      }
      if (functionName === 'nutrition:updateCookedFood') {
        const input = args as FunctionArgs<
          typeof api.nutrition.updateCookedFood
        >
        const foods = state.dashboard.cookedFoods.map((f) =>
          f._id === input.cookedFoodId
            ? {
                ...f,
                name: input.name,
                finishedWeightGrams: input.finishedWeightGrams,
                kcalPer100: (f.totalCalories / input.finishedWeightGrams) * 100,
                editRevision: (f.editRevision ?? 0) + 1,
              }
            : f,
        )
        publish({
          ...state,
          dashboard: { ...state.dashboard, cookedFoods: foods },
        })
        return {
          cookedFoodId: input.cookedFoodId,
          cookedFoodIngredientIds: ['e2e-cooking-line'],
          editRevision: 1,
        } as FunctionReturnType<Mutation>
      }
      if (functionName === 'nutrition:updateMeal') {
        const input = args as FunctionArgs<typeof api.nutrition.updateMeal>
        const current = state.dashboard.meals.find(
          (m) => m._id === input.mealId,
        )
        if (!current) throw new Error('Meal not found.')
        const items = input.items.map((item, i) => {
          if (item.sourceType === 'historical')
            throw new Error('Historical repeats use MCP previews.')
          return createMealItemDocument(item, i, input.mealId, Date.now())
        })
        const meal = {
          ...current,
          name: input.name,
          personId: input.personId,
          eatenOn: input.eatenOn,
          totalCalories: items.reduce(
            (sum, item) => sum + item.caloriesSnapshot,
            0,
          ),
          itemCount: items.length,
          editRevision: (current.editRevision ?? 0) + 1,
        }
        publish({
          ...state,
          dashboard: {
            ...state.dashboard,
            meals: state.dashboard.meals.map((m) =>
              m._id === meal._id ? meal : m,
            ),
          },
          mealDetails: { ...state.mealDetails, [meal._id]: { meal, items } },
          nextId: state.nextId + 1,
        })
        return null as FunctionReturnType<Mutation>
      }
      if (functionName === 'nutrition:setMealArchived') {
        const input = args as FunctionArgs<typeof api.nutrition.setMealArchived>
        const meals = state.dashboard.meals.map((m) =>
          m._id === input.mealId
            ? {
                ...m,
                archived: input.archived,
                editRevision: (m.editRevision ?? 0) + 1,
              }
            : m,
        )
        const meal = meals.find((m) => m._id === input.mealId)
        publish({
          ...state,
          dashboard: { ...state.dashboard, meals },
          mealDetails: meal
            ? {
                ...state.mealDetails,
                [meal._id]: { ...state.mealDetails[meal._id], meal },
              }
            : state.mealDetails,
        })
        return null as FunctionReturnType<Mutation>
      }
      if (functionName === 'nutrition:createMeal') {
        return createMeal(
          args as unknown as CreateMealArgs,
        ) as FunctionReturnType<Mutation>
      }
      throw new Error(
        `The browser smoke adapter does not implement ${functionName}.`,
      )
    },
    [functionName],
  )
}

export function useConvex() {
  return {
    query: async <Query extends FunctionReference<'query'>>(
      query: Query,
      args: FunctionArgs<Query>,
    ): Promise<FunctionReturnType<Query>> => {
      const functionName = getFunctionName(query)
      throw new Error(
        `The browser smoke adapter does not implement imperative query ${functionName} (${JSON.stringify(args)}).`,
      )
    },
  }
}

const synthesizedMealDraft = {
  status: 'ok',
  mealName: 'Breakfast',
  items: [
    {
      sourceType: 'fixedCalories',
      name: 'Scrambled eggs, 2 eggs',
      calories: 182,
      macros: { proteinG: 12.6, carbsG: 1.4, fatG: 13.8 },
      nutritionProvenance: {
        kind: 'estimate',
        origin: 'generic',
        source: 'Claude estimate',
        assumptions: 'Two large eggs scrambled with a little butter.',
      },
    },
    {
      sourceType: 'fixedCalories',
      name: 'Sourdough toast with butter',
      calories: 165,
      macros: { proteinG: 4.1, carbsG: 22.5, fatG: 6.3 },
      nutritionProvenance: {
        kind: 'estimate',
        origin: 'generic',
        source: 'Claude estimate',
        assumptions: 'One 40 g slice with 5 g butter.',
      },
    },
  ],
}

export function useAction<Action extends FunctionReference<'action'>>(
  action: Action,
) {
  const name = getFunctionName(action)
  return useCallback<
    (args: FunctionArgs<Action>) => Promise<FunctionReturnType<Action>>
  >(async () => {
    if (name === 'aiMealDraft:draft') {
      // Long enough to review the pending state.
      await new Promise((resolve) => setTimeout(resolve, 1_200))
      return synthesizedMealDraft as FunctionReturnType<Action>
    }
    throw new Error(`The browser smoke adapter does not implement ${name}.`)
  }, [name])
}

export function useConvexAuth() {
  const ready = useArrived('session', {}) && hold !== 'session'
  return { isLoading: !ready, isAuthenticated: ready }
}

export class ConvexReactClient {
  constructor(address: string) {
    void address
  }
}

type ProviderProps = {
  children: ReactNode
  client?: unknown
  useAuth?: unknown
}

export function ConvexProvider({ children }: ProviderProps) {
  return <>{children}</>
}

export function ConvexProviderWithClerk({ children }: ProviderProps) {
  return <>{children}</>
}
