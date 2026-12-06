// Stands in for `convex/react` when the app runs with VITE_E2E_MOCKS: the
// hooks answer from the in-memory backend, seeded here for browser tests and
// design reviews, with optional latency and loading holds.
import {
  useCallback,
  useContext,
  useSyncExternalStore,
  type ReactNode,
} from 'react'
import { mutationLatency, queryLatency, useArrived } from './latency'
import {
  getFunctionName,
  type FunctionArgs,
  type FunctionReference,
  type FunctionReturnType,
} from 'convex/server'

import type { Doc, Id } from '../../../convex/_generated/dataModel'
import type { api } from '../../../convex/_generated/api'
import {
  createIngredientDoc,
  createCookSessionDoc,
  createCookedFoodDoc,
} from '@/tests/factories'
import { createSampleData, withMacroStatus } from '@/features/demo/sample-data'
import {
  createFakeStore,
  FakeStoreContext,
  householdId,
  ingredientId,
  ownerUserId,
  readPage,
  readQuery,
  runMutation,
  type FakeState,
} from '@/features/demo/fake-backend'
import { createUsageData } from './usage-scenario'
import { HINTS, type Hint } from '../../../convex/lib/hints'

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
function asNewAccount(initial: FakeState): FakeState {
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

function readAccountLocale(): FakeState['locale'] {
  // The dev server also renders this module, where there is no storage.
  const value =
    typeof localStorage === 'undefined'
      ? null
      : localStorage.getItem(ACCOUNT_LOCALE_KEY)
  return value === 'en' || value === 'hu' ? value : null
}

const sessionId = 'cccccccccccccccccccc' as Id<'cookSessions'>
const cookedFoodId = 'dddddddddddddddddddd' as Id<'cookedFoods'>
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

function createInitialState(): FakeState {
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
    // Design reviews compare builds on English sample text.
    sampleLocale: 'en',
    privacyAccepted: readPrivacyAccepted(),
    hasSavedFood: true,
    hints: readHints(),
    seenHints: [],
    households: [
      { _id: householdId, name: 'My household', role: 'admin' },
      {
        _id: 'e2e-shared-household' as Id<'households'>,
        name: 'Shared household',
        role: 'member',
      },
    ],
    aiFeatures: true,
    // `localStorage['e2e-super-admin'] = 'true'` signs in as the app's admin.
    superAdmin:
      typeof localStorage !== 'undefined' &&
      localStorage.getItem('e2e-super-admin') === 'true',
    loggedMeals: 0,
  }
}

const defaultStore = createFakeStore(
  asNewAccount(
    import.meta.env.VITE_E2E_SCENARIO === 'design'
      ? {
          ...createInitialState(),
          ...createSampleData(Date.now(), ownerUserId, householdId),
        }
      : createInitialState(),
  ),
)

// The signed-out demo brings its own store.
function useStore() {
  const store = useContext(FakeStoreContext) ?? defaultStore
  const snapshot = useSyncExternalStore(
    store.subscribe,
    store.getSnapshot,
    store.getSnapshot,
  )
  return { store, snapshot }
}

// `?e2eHold=session|household|data` freezes one loading layer so design
// captures can photograph it: session keeps auth pending, household keeps the
// household list pending, and data keeps every other read pending.
const hold =
  typeof window === 'undefined'
    ? null
    : new URLSearchParams(window.location.search).get('e2eHold')

type PaginatedItem<Query extends FunctionReference<'query'>> =
  FunctionReturnType<Query> extends { page: Array<infer Item> } ? Item : never

export function usePaginatedQuery<Query extends FunctionReference<'query'>>(
  query: Query,
  args: Omit<FunctionArgs<Query>, 'paginationOpts'> | 'skip',
  options: { initialNumItems: number },
) {
  const { snapshot } = useStore()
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
  return {
    results: readPage(
      snapshot,
      getFunctionName(query),
      args,
    ) as PaginatedItem<Query>[],
    status: 'Exhausted' as const,
    loadMore,
  }
}

export function useQuery<Query extends FunctionReference<'query'>>(
  query: Query,
  args?: FunctionArgs<Query> | 'skip',
): FunctionReturnType<Query> | undefined {
  const { snapshot } = useStore()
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
  return readQuery(snapshot, functionName, args ?? {}) as
    FunctionReturnType<Query> | undefined
}

export function useMutation<Mutation extends FunctionReference<'mutation'>>(
  mutation: Mutation,
) {
  const functionName = getFunctionName(mutation)
  const { store } = useStore()
  return useCallback(
    async (args: FunctionArgs<Mutation>) => {
      await mutationLatency()
      const result = runMutation(store, functionName, args)
      if (functionName === 'userPreferences:setLocale')
        localStorage.setItem(
          ACCOUNT_LOCALE_KEY,
          (args as FunctionArgs<typeof api.userPreferences.setLocale>).locale,
        )
      return result as FunctionReturnType<Mutation>
    },
    [functionName, store],
  )
}

// One client for every render, as Convex gives, so effects that depend on it
// run once.
const imperativeClient = {
  query: async <Query extends FunctionReference<'query'>>(
    query: Query,
    args: FunctionArgs<Query>,
  ): Promise<FunctionReturnType<Query>> => {
    // The data hold keeps these pending too.
    if (hold === 'data') return new Promise<never>(() => undefined)
    const functionName = getFunctionName(query)
    await queryLatency(functionName)
    if (functionName === 'admin:engagement')
      return createUsageData(
        (args as { today: string }).today,
      ) as FunctionReturnType<Query>
    throw new Error(
      `The browser smoke adapter does not implement imperative query ${functionName} (${JSON.stringify(args)}).`,
    )
  },
}

export function useConvex() {
  return imperativeClient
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
