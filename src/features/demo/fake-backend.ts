// An in-memory stand-in for the Convex backend: one household's synthetic
// data, the read queries the app subscribes to, and the writes it makes. The
// browser smoke tests and the signed-out demo both run on it, so nothing here
// reaches a server. Answers follow the real functions' shapes closely enough
// for the interface, not their every rule.
import { createContext } from 'react'
import { type FunctionArgs, type FunctionReturnType } from 'convex/server'

import type { Doc, Id } from '../../../convex/_generated/dataModel'
import type { api } from '../../../convex/_generated/api'
import {
  createCookedFoodIngredientDoc,
  createIngredientDoc,
  createPersonGoalHistoryDoc,
} from '@/tests/factories'
import type { Locale } from '@/i18n/locale'
import {
  combineMacroTotals,
  resolveInputMacros,
  scaleMacros,
  settleMacroTotals,
} from '../../../convex/lib/macros'
import { sampleText, withMacroStatus } from './sample-data'
import {
  buildCheckIn,
  CHECK_IN_LOOKBACK_DAYS,
  shiftDay,
} from '../../../convex/lib/energy'
import type { Hint } from '../../../convex/lib/hints'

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
      /** Per 100 g; null clears them. */
      macros?: MacroGrams | null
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
      /** For the whole item; null clears them. */
      macros?: MacroGrams | null
    }
) & {
  notes?: string | null
  nutritionProvenance?: Doc<'mealItems'>['nutritionProvenance'] | null
}

type MacroGrams = { proteinG: number; carbsG: number; fatG: number }

/** Only the grams of catalog macros, which also carry their evidence. */
const gramsOf = (macros: MacroGrams | undefined) =>
  macros && {
    proteinG: macros.proteinG,
    carbsG: macros.carbsG,
    fatG: macros.fatG,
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

export type FakeState = {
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
  /** The language of the sample household's text. */
  sampleLocale: Locale
  privacyAccepted: boolean
  hasSavedFood: boolean
  /** Hints the account qualifies for; the server derives these from usage. */
  hints: Hint[]
  seenHints: Hint[]
  households: FunctionReturnType<typeof api.households.list>
  /** Describing meals to Claude and connecting assistants. */
  aiFeatures: boolean
  superAdmin: boolean
  /** Meals logged since the data was seeded. */
  loggedMeals: number
  /** Ingredient lines saved for a cooked food; others show a stand-in line. */
  cookedFoodLines?: Record<string, Array<Doc<'cookedFoodIngredients'>>>
  /** Goal history per person once a goal changes; before that, seeded rows. */
  goalHistory?: Record<string, Array<Doc<'personGoalHistory'>>>
}

type CookedFood = DashboardData['cookedFoods'][number]

/**
 * A cooked food's ingredient lines. Sample foods have no recorded lines, so
 * one stand-in line carries the food's whole raw weight and calories.
 */
function cookedFoodLines(state: FakeState, food: CookedFood) {
  const saved = state.cookedFoodLines?.[food._id]
  if (saved) return saved
  const grams = food.totalRawWeightGrams || food.finishedWeightGrams
  return [
    createCookedFoodIngredientDoc('e2e-cooking-line', food._id, {
      ingredientId,
      ingredientNameSnapshot: sampleText('Beans', state.sampleLocale),
      ingredientKcalPer100Snapshot: (food.totalCalories / grams) * 100,
      ingredientKcalBasisUnitSnapshot: 'g',
      referenceAmount: grams,
      referenceUnit: 'g',
      countedAmount: grams,
      ingredientCaloriesSnapshot: food.totalCalories,
    }),
  ]
}

function replaceCookedFoodLines(
  state: FakeState,
  food: CookedFood,
  lines: FunctionArgs<typeof api.nutrition.updateCookedFood>['ingredients'],
) {
  const existing = new Map(
    cookedFoodLines(state, food).map((line) => [line._id, line]),
  )
  return lines.map((line, index) => {
    const id =
      line.existingCookedFoodIngredientId ??
      `e2e-cooking-line-${state.nextId}-${index}`
    const prior = line.existingCookedFoodIngredientId
      ? existing.get(line.existingCookedFoodIngredientId)
      : undefined
    const amounts = {
      referenceAmount: line.referenceAmount,
      referenceUnit: line.referenceUnit,
      countedAmount: line.countedAmount,
      notes: line.notes ?? undefined,
    }
    const calories = (kcalPer100: number, ignore: boolean) =>
      ignore || line.countedAmount === undefined
        ? 0
        : (line.countedAmount * kcalPer100) / 100
    if (line.sourceType === 'custom') {
      return createCookedFoodIngredientDoc(id, food._id, {
        sourceType: 'custom',
        ingredientNameSnapshot: line.name,
        ingredientKcalPer100Snapshot: line.kcalPer100,
        ingredientKcalBasisUnitSnapshot: line.kcalBasisUnit ?? 'g',
        ignoreCaloriesSnapshot: line.ignoreCalories,
        ingredientCaloriesSnapshot: calories(
          line.kcalPer100,
          line.ignoreCalories,
        ),
        ...amounts,
      })
    }
    const catalog = state.dashboard.ingredients.find(
      (candidate) => candidate._id === line.ingredientId,
    )
    const kcalPer100 =
      prior?.ingredientKcalPer100Snapshot ?? catalog?.kcalPer100 ?? 0
    const ignore =
      prior?.ignoreCaloriesSnapshot ?? catalog?.ignoreCalories ?? false
    return createCookedFoodIngredientDoc(id, food._id, {
      ingredientId: line.ingredientId,
      ingredientNameSnapshot:
        prior?.ingredientNameSnapshot ?? catalog?.name ?? 'Ingredient',
      ingredientKcalPer100Snapshot: kcalPer100,
      ingredientKcalBasisUnitSnapshot:
        prior?.ingredientKcalBasisUnitSnapshot ?? catalog?.kcalBasisUnit ?? 'g',
      ignoreCaloriesSnapshot: ignore,
      ingredientCaloriesSnapshot: calories(kcalPer100, ignore),
      ...amounts,
    })
  })
}

/** A write the stand-in has no answer for. */
export class UnsupportedOperationError extends Error {
  constructor(readonly functionName: string) {
    super(`The in-memory backend does not implement ${functionName}.`)
    this.name = 'UnsupportedOperationError'
  }
}

export const ownerUserId = 'e2e-user' as Id<'users'>
export const householdId = 'e2e-household' as Id<'households'>
export const ingredientId = 'iiiiiiiiiiiiiiiiiiii' as Id<'ingredients'>
export const savedFoodId = 'ffffffffffffffffffff' as Id<'mcpSavedFoods'>

/** One copy of the data and its subscribers. */
export function createFakeStore(initial: FakeState) {
  let state = initial
  const listeners = new Set<() => void>()
  return {
    getSnapshot: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    publish(next: FakeState) {
      state = next
      for (const listener of listeners) listener()
    },
  }
}
export type FakeStore = ReturnType<typeof createFakeStore>

/** Lets the browser-test hooks, which stand in for `convex/react`, read the
 * demo's store instead of their own. */
export const FakeStoreContext = createContext<FakeStore | null>(null)

function caloriesForItem(state: FakeState, item: CreateMealItem) {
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
  state: FakeState,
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
    caloriesSnapshot: caloriesForItem(state, item),
    notes: item.notes ?? undefined,
    nutritionProvenance: item.nutritionProvenance ?? undefined,
  }

  if (item.sourceType === 'fixedCalories') {
    return {
      ...common,
      sourceType: 'fixedCalories',
      nameSnapshot: item.name,
      macrosSnapshot: item.macros ?? undefined,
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
      macrosSnapshot: item.macros ?? undefined,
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
      macrosSnapshot: gramsOf(ingredient?.macros),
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
    macrosSnapshot: gramsOf(cookedFood?.macros),
  }
}

/** A meal's macros from its items, as the server sums them. */
function mealMacros(items: Array<Doc<'mealItems'>>) {
  return settleMacroTotals(
    items.reduce<ReturnType<typeof combineMacroTotals>>((total, item) => {
      if (!item.macrosSnapshot) return total
      const grams =
        item.sourceType === 'fixedCalories'
          ? item.macrosSnapshot
          : scaleMacros(item.macrosSnapshot, item.consumedWeightGrams / 100)
      return combineMacroTotals(total, {
        ...grams,
        coveredCalories: item.caloriesSnapshot,
      })
    }, undefined),
  )
}

/** The catalog with the custom foods a meal asked to save added to it. */
function withSavedIngredients(
  state: FakeState,
  items: readonly CreateMealItem[],
  createdAt: number,
) {
  // As the server: one new food per distinct entry in this save, even when
  // the catalog already has a food with that name.
  const added = new Map<string, Doc<'ingredients'>>()
  items.forEach((item, index) => {
    if (item.sourceType !== 'customByWeight' || !item.saveToCatalog) return
    const name = item.name.trim()
    const key = [
      name.toLowerCase(),
      item.kcalPer100,
      item.ignoreCalories ? 'ignore' : 'count',
    ].join('::')
    if (added.has(key)) return
    added.set(
      key,
      createIngredientDoc(`e2e-ingredient-${state.nextId}-${index}`, name, {
        ownerUserId,
        householdId,
        kcalPer100: item.kcalPer100,
        ignoreCalories: item.ignoreCalories,
        createdAt,
      }),
    )
  })
  const ingredients = [...state.dashboard.ingredients, ...added.values()]
  return ingredients
}

function createMeal(store: FakeStore, args: CreateMealArgs) {
  const state = store.getSnapshot()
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
    createMealItemDocument(state, item, index, mealId, createdAt),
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
    macros: mealMacros(items),
    editRevision: 0,
    createdAt,
  }

  store.publish({
    ...state,
    dashboard: {
      ...state.dashboard,
      ingredients: withSavedIngredients(state, args.items, createdAt),
      meals: [meal, ...state.dashboard.meals],
    },
    mealDetails: {
      ...state.mealDetails,
      [mealId]: { meal, items },
    },
    nextId: state.nextId + 1,
    loggedMeals: state.loggedMeals + 1,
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

function weightsFor(snapshot: FakeState, personId: Id<'people'>) {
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

/** A person's goal history, newest first, as the server orders it. */
function goalRows(snapshot: FakeState, personId: Id<'people'>) {
  const saved = snapshot.goalHistory?.[personId]
  if (saved) return saved
  const goalKcal =
    snapshot.dashboard.people.find((p) => p._id === personId)
      ?.currentDailyGoalKcal ?? 2100
  const goal = (
    id: string,
    effectiveDate: string,
    kcal: number,
    createdAt: string,
    reason?: string,
  ) =>
    createPersonGoalHistoryDoc(id, personId, {
      ownerUserId,
      householdId,
      _creationTime: Date.parse(createdAt),
      effectiveDate,
      goalKcal: kcal,
      reason,
      createdAt: Date.parse(createdAt),
    })
  // The second goal was replaced the same day.
  return [
    goal('goal-current', '2026-02-01', goalKcal, '2026-02-01T18:05'),
    goal(
      'goal-replaced',
      '2026-02-01',
      goalKcal + 20,
      '2026-02-01T08:40',
      sampleText('Calculator: lose 1% a week', snapshot.sampleLocale),
    ),
    goal(
      'goal-initial',
      '2026-01-01',
      goalKcal,
      '2026-01-01T10:00',
      sampleText('Initial goal', snapshot.sampleLocale),
    ),
  ]
}

function dayNutrition(
  snapshot: FakeState,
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
  const rows = goalRows(snapshot, personId)
  const goalKcal =
    rows.find((row) => row.effectiveDate <= eatenOn)?.goalKcal ??
    rows.at(-1)?.goalKcal ??
    person?.currentDailyGoalKcal ??
    0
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

/** One query's whole result list; the stand-in never splits pages. */
export function readPage(
  snapshot: FakeState,
  functionName: string,
  args: object,
): unknown[] {
  if (functionName === 'people:listForDay') {
    const input = args as { archived: boolean; eatenOn: string }
    return snapshot.dashboard.people
      .filter((p) => p.archived === input.archived)
      .map((p) => ({
        ...personView(p),
        ...dayNutrition(snapshot, p._id, input.eatenOn),
      }))
  } else if (functionName === 'savedFoods:listTemplates') {
    const input = args as { search?: string }
    return snapshot.templates.filter(
      (template) =>
        !input.search ||
        template.name.toLowerCase().includes(input.search.toLowerCase()),
    )
  } else if (functionName === 'savedFoods:list') {
    const input = args as { archived: boolean; search?: string }
    return snapshot.hasSavedFood &&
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
    return dates.map((date) => ({
      _id: 'summary-' + date,
      _creationTime: 1,
      ...dayNutrition(snapshot, input.personId, date),
      createdAt: 1,
      updatedAt: 1,
    }))
  } else if (functionName === 'cooking:listCookedFoods') {
    const input = args as { archived: boolean }
    return snapshot.dashboard.cookedFoods
      .filter((food) => food.archived === input.archived)
      .map(withoutOwner)
  } else if (functionName === 'people:listGoalHistory') {
    const input = args as { personId: Id<'people'> }
    return goalRows(snapshot, input.personId).map(withoutOwner)
  } else if (functionName === 'people:list') {
    const archived = (args as { archived: boolean }).archived
    return snapshot.dashboard.people
      .filter((person) => person.archived === archived)
      .map(personView)
  } else if (functionName === 'catalog:listIngredients') {
    const queryArgs = args as {
      archived: boolean
      kcalBasisUnit?: string
    }
    return snapshot.dashboard.ingredients
      .filter(
        (ingredient) =>
          ingredient.archived === queryArgs.archived &&
          (queryArgs.kcalBasisUnit === undefined ||
            ingredient.kcalBasisUnit === queryArgs.kcalBasisUnit),
      )
      .map(withoutOwner)
  } else if (functionName === 'cooking:listSessions') {
    const archived = (args as { archived: boolean }).archived
    return snapshot.dashboard.cookSessions
      .filter((session) => session.archived === archived)
      .map(withoutOwner)
  } else if (functionName === 'cooking:listCookedFoodsForSession') {
    const { archived, cookSessionId } = args as {
      archived: boolean
      cookSessionId: Id<'cookSessions'>
    }
    return snapshot.dashboard.cookedFoods
      .filter(
        (food) =>
          food.cookSessionId === cookSessionId && food.archived === archived,
      )
      .map(withoutOwner)
  } else if (functionName === 'weight:list') {
    const { personId } = args as { personId: Id<'people'> }
    return weightsFor(snapshot, personId).reverse().map(weightDto)
  } else if (functionName === 'meals:listForDay') {
    const { archived, eatenOn, personId } = args as {
      archived?: boolean
      eatenOn: string
      personId: Id<'people'>
    }
    return snapshot.dashboard.meals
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
  return []
}

// Each search answers from the list it filters by name (a session's label).
const searchedLists: Partial<Record<string, string>> = {
  'catalog:searchFoodGroups': 'catalog:listFoodGroups',
  'catalog:searchIngredients': 'catalog:listIngredients',
  'catalog:searchRecipes': 'catalog:listRecipes',
  'cooking:searchCookedFoods': 'cooking:listCookedFoods',
  'cooking:searchCookedFoodsBySession': 'cooking:listCookedFoodsForSession',
  'cooking:searchSessions': 'cooking:listSessions',
}

/** A query's result, or undefined for one the stand-in doesn't answer. */
export function readQuery(
  snapshot: FakeState,
  functionName: string,
  args: object,
): unknown {
  const listName = searchedLists[functionName]
  if (listName) {
    const { search, ...listArgs } = args as { search: string }
    const term = search.toLowerCase()
    return readPage(snapshot, listName, listArgs).filter((row) => {
      const { name, label } = row as { name?: string; label?: string }
      return (name ?? label ?? '').toLowerCase().includes(term)
    })
  }
  if (functionName === 'households:list') return snapshot.households
  if (functionName === 'households:members')
    return [{ _id: 'e2e-member', name: 'Alex', role: 'admin', isYou: true }]
  if (functionName === 'households:inspectInvitation') return null
  if (functionName === 'aiMealDraft:isEnabled') return snapshot.aiFeatures
  if (functionName === 'mcp:getConfiguration')
    return {
      enabled: snapshot.aiFeatures,
      url: 'https://example.invalid/mcp',
    }
  if (functionName === 'mcp:listConnections')
    return snapshot.connected
      ? [
          {
            id: 'e2e-connection',
            name: 'ChatGPT',
            scopes: ['nutrition:read', 'meals:write', 'cooking:write'],
          },
        ]
      : []
  if (functionName === 'hints:assistantConnected') return snapshot.connected
  if (functionName === 'hints:eligible')
    return snapshot.hints.filter((hint) => !snapshot.seenHints.includes(hint))
  if (functionName === 'widgets:list') return snapshot.widgets
  if (functionName === 'widgets:count') return snapshot.widgets.length
  if (functionName === 'mcpPreferences:get') return snapshot.preferences
  if (functionName === 'userPreferences:getLocale') return snapshot.locale
  if (functionName === 'admin:isSuperAdmin') return snapshot.superAdmin
  if (functionName === 'privacy:consent')
    return {
      accepted: snapshot.privacyAccepted,
    }
  if (functionName === 'meals:getDayNutrition') {
    const input = args as { personId: Id<'people'>; eatenOn: string }
    return dayNutrition(snapshot, input.personId, input.eatenOn)
  }
  if (functionName === 'history:goalsForRange') {
    const { personId, startDate, endDate } = args as {
      personId: Id<'people'>
      startDate: string
      endDate: string
    }
    const rows = goalRows(snapshot, personId)
    const preceding = rows.find((row) => row.effectiveDate < startDate)
    return [
      ...rows.filter(
        (row) => row.effectiveDate >= startDate && row.effectiveDate <= endDate,
      ),
      ...(preceding ? [preceding] : []),
    ].map(withoutOwner)
  }

  if (functionName === 'cooking:getCookedFoodDetail') {
    const input = args as { cookedFoodId: Id<'cookedFoods'> }
    const food = snapshot.dashboard.cookedFoods.find(
      (f) => f._id === input.cookedFoodId,
    )
    return food
      ? {
          cookedFood: withoutOwner(food),
          cookSession: withoutOwner(
            snapshot.dashboard.cookSessions.find(
              (session) => session._id === food.cookSessionId,
            ) ?? snapshot.dashboard.cookSessions[0],
          ),
          ingredients: cookedFoodLines(snapshot, food).map(withoutOwner),
          group: null,
          linkedRecipe: null,
        }
      : null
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
      .map(weightDto)
  }
  if (functionName === 'weight:latestOnOrBefore') {
    const { personId, date } = args as { personId: Id<'people'>; date: string }
    const latest = weightsFor(snapshot, personId)
      .filter((entry) => entry.measuredOn <= date)
      .at(-1)
    return latest ? weightDto(latest) : null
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
      goalChangedOn: goalRows(snapshot, personId)[0]?.effectiveDate ?? null,
      profile: person?.energyProfile,
      plan: person?.goalPlan,
    })
  }
  if (functionName === 'mcp:getAuthRequest') return null
  if (functionName === 'people:tracksMacros')
    return snapshot.dashboard.people.some(
      (person) => !person.archived && person.macroGoals,
    )
  if (functionName === 'people:linkedToMe')
    return (
      snapshot.dashboard.people.find((person) => person.userId === ownerUserId)
        ?._id ?? null
    )
  if (functionName === 'people:get') {
    const personId = (args as { personId: Id<'people'> }).personId
    const person = snapshot.dashboard.people.find(
      (candidate) => candidate._id === personId,
    )
    return person ? personView(person) : null
  }
  if (functionName === 'cooking:getSession') {
    const sessionId = (args as { sessionId: Id<'cookSessions'> }).sessionId
    const session = snapshot.dashboard.cookSessions.find(
      (candidate) => candidate._id === sessionId,
    )
    return session ? withoutOwner(session) : null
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
      return null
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
    }
  }
  if (functionName === 'meals:getDetail') {
    const mealId = (args as { mealId?: Id<'meals'> } | undefined)?.mealId
    const detail = mealId ? snapshot.mealDetails[mealId] : undefined
    return detail
      ? {
          meal: withoutOwner(detail.meal),
          items: detail.items.map(withoutOwner),
        }
      : null
  }
  return undefined
}

/** Applies a write and returns its result, as the mutation would. */
export function runMutation(
  store: FakeStore,
  functionName: string,
  args: object,
): unknown {
  const state = store.getSnapshot()
  const publish = store.publish
  if (functionName === 'households:ensurePersonal') return householdId
  if (functionName === 'hints:setSeen') {
    const { hint } = args as FunctionArgs<typeof api.hints.setSeen>
    publish({ ...state, seenHints: [...state.seenHints, hint] })
    return null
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
    if (existing) return existing._id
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
    return entry._id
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
    return null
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
    const goalChanged =
      input.goalKcal !== undefined &&
      input.goalKcal !== person.currentDailyGoalKcal
    const next: Doc<'people'> = {
      ...person,
      name: input.name?.trim() ?? person.name,
      notes:
        input.notes === undefined ? person.notes : (input.notes ?? undefined),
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
    const now = Date.now()
    const goalHistory =
      goalChanged && input.goalKcal !== undefined
        ? {
            ...state.goalHistory,
            [person._id]: [
              createPersonGoalHistoryDoc(
                `e2e-goal-${state.nextId}`,
                person._id,
                {
                  ownerUserId,
                  householdId,
                  _creationTime: now,
                  effectiveDate: input.effectiveDate,
                  goalKcal: input.goalKcal,
                  reason: input.reason?.trim() || undefined,
                  createdAt: now,
                },
              ),
              ...goalRows(state, person._id),
            ].sort(
              (a, b) =>
                b.effectiveDate.localeCompare(a.effectiveDate) ||
                b.createdAt - a.createdAt,
            ),
          }
        : state.goalHistory
    // As setPersonLinkedToMe: linking moves the account off anyone else.
    const linked = (candidate: Doc<'people'>) =>
      input.linkedToMe === undefined
        ? candidate.userId
        : candidate._id === person._id
          ? input.linkedToMe
            ? ownerUserId
            : undefined
          : input.linkedToMe && candidate.userId === ownerUserId
            ? undefined
            : candidate.userId
    publish({
      ...state,
      nextId: state.nextId + 1,
      goalHistory,
      dashboard: {
        ...state.dashboard,
        people: state.dashboard.people.map((candidate) => ({
          ...(candidate._id === person._id ? next : candidate),
          userId: linked(candidate),
        })),
      },
    })
    return null
  }
  if (functionName === 'weight:remove') {
    const { entryId } = args as FunctionArgs<typeof api.weight.remove>
    publish({
      ...state,
      weights: state.weights.filter((entry) => entry._id !== entryId),
    })
    return null
  }
  if (functionName === 'savedFoods:setArchived') {
    const savedFoodArchived = (
      args as FunctionArgs<typeof api.savedFoods.setArchived>
    ).archived
    publish({ ...state, savedFoodArchived })
    return null
  }
  if (functionName === 'savedFoods:updateTemplate') {
    const { input } = args as FunctionArgs<typeof api.savedFoods.updateTemplate>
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
                14 * ('servings' in item.portion ? item.portion.servings : 1),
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
    }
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
    return null
  }
  if (functionName === 'userPreferences:setLocale') {
    const { locale } = args as FunctionArgs<
      typeof api.userPreferences.setLocale
    >
    publish({ ...state, locale })
    return null
  }
  if (functionName === 'privacy:accept') {
    publish({ ...state, privacyAccepted: true })
    return null
  }
  if (functionName === 'account:deleteMyAccount') {
    publish({ ...state, privacyAccepted: false })
    return null
  }
  if (functionName === 'widgets:create') {
    const { personId } = args as FunctionArgs<typeof api.widgets.create>
    const person = state.dashboard.people.find((row) => row._id === personId)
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
    }
  }
  if (functionName === 'widgets:remove') {
    const { id } = args as FunctionArgs<typeof api.widgets.remove>
    publish({
      ...state,
      widgets: state.widgets.filter((row) => row.id !== id),
    })
    return null
  }
  if (functionName === 'mcp:revokeConnection') {
    publish({ ...state, connected: false })
    return null
  }
  if (functionName === 'nutrition:updateCookedFood') {
    const input = args as FunctionArgs<typeof api.nutrition.updateCookedFood>
    const food = state.dashboard.cookedFoods.find(
      (f) => f._id === input.cookedFoodId,
    )
    if (!food) throw new Error('Cooked food not found.')
    const lines = replaceCookedFoodLines(state, food, input.ingredients)
    const totalCalories = lines.reduce(
      (sum, line) => sum + line.ingredientCaloriesSnapshot,
      0,
    )
    const editRevision = (food.editRevision ?? 0) + 1
    const updated = {
      ...food,
      name: input.name,
      finishedWeightGrams: input.finishedWeightGrams,
      notes: input.notes,
      totalCalories,
      totalRawWeightGrams: lines.reduce(
        (sum, line) =>
          line.ingredientKcalBasisUnitSnapshot === 'g'
            ? sum + (line.countedAmount ?? 0)
            : sum,
        0,
      ),
      kcalPer100: (totalCalories / input.finishedWeightGrams) * 100,
      // Macros per 100 g follow the weight; changed lines have no macros here.
      macros:
        food.macros && totalCalories === food.totalCalories
          ? scaleMacros(
              food.macros,
              food.finishedWeightGrams / input.finishedWeightGrams,
            )
          : undefined,
      editRevision,
    }
    publish({
      ...state,
      nextId: state.nextId + 1,
      cookedFoodLines: { ...state.cookedFoodLines, [food._id]: lines },
      dashboard: {
        ...state.dashboard,
        cookedFoods: state.dashboard.cookedFoods.map((f) =>
          f._id === food._id ? updated : f,
        ),
      },
    })
    return {
      cookedFoodId: food._id,
      cookedFoodIngredientIds: lines.map((line) => line._id),
      editRevision,
    }
  }
  if (functionName === 'nutrition:updateMeal') {
    const input = args as FunctionArgs<typeof api.nutrition.updateMeal>
    const current = state.dashboard.meals.find((m) => m._id === input.mealId)
    if (!current) throw new Error('Meal not found.')
    const recorded = new Map(
      (state.mealDetails[input.mealId]?.items ?? []).map((item) => [
        item._id,
        item,
      ]),
    )
    const items = input.items.map((item, i): Doc<'mealItems'> => {
      if (item.sourceType === 'historical')
        throw new Error('Historical repeats use MCP previews.')
      const existing = item.existingMealItemId
        ? recorded.get(item.existingMealItemId)
        : undefined
      const built = buildItem(item, existing, i)
      // As the server: a kept item keeps its food identity and servings,
      // scaling servings by weight; a catalog food's identity can't change.
      return {
        ...built,
        foodIdentity:
          item.sourceType === 'ingredient'
            ? (existing?.foodIdentity ?? built.foodIdentity)
            : (item.foodIdentity ??
              existing?.foodIdentity ??
              built.foodIdentity),
        servingCount:
          item.servingCount ??
          (existing?.servingCount !== undefined &&
          existing.sourceType !== 'fixedCalories' &&
          built.sourceType !== 'fixedCalories' &&
          existing.consumedWeightGrams > 0
            ? existing.servingCount *
              (built.consumedWeightGrams / existing.consumedWeightGrams)
            : existing?.servingCount),
      }
    })
    function buildItem(
      item: Exclude<(typeof input.items)[number], { sourceType: 'historical' }>,
      existing: Doc<'mealItems'> | undefined,
      i: number,
    ): Doc<'mealItems'> {
      // Like the server, a kept catalog item keeps its recorded calories and
      // scales them with a new portion, whatever the catalog says now.
      if (
        (item.sourceType === 'ingredient' ||
          item.sourceType === 'cookedFood') &&
        existing?.sourceType === item.sourceType
      )
        return {
          ...existing,
          consumedWeightGrams: item.consumedWeightGrams,
          caloriesSnapshot:
            existing.consumedWeightGrams > 0
              ? (existing.caloriesSnapshot * item.consumedWeightGrams) /
                existing.consumedWeightGrams
              : 0,
          notes: item.notes ?? undefined,
        }
      const created = createMealItemDocument(
        state,
        item,
        i,
        input.mealId,
        Date.now(),
      )
      // As the server: omitted macros on a kept custom item stay only while
      // its calories (fixed) or calorie density (by weight) are unchanged.
      if (item.sourceType === 'customByWeight')
        return {
          ...created,
          macrosSnapshot: resolveInputMacros(item.macros, {
            per100Grams: true,
            ignoreCalories: item.ignoreCalories,
            existing:
              existing?.sourceType === 'customByWeight'
                ? {
                    macros: existing.macrosSnapshot,
                    caloriesUnchanged:
                      existing.kcalPer100Snapshot === item.kcalPer100,
                  }
                : undefined,
          }),
        }
      if (item.sourceType === 'fixedCalories')
        return {
          ...created,
          macrosSnapshot: resolveInputMacros(item.macros, {
            per100Grams: false,
            ignoreCalories: false,
            existing: existing && {
              macros: existing.macrosSnapshot,
              caloriesUnchanged: existing.caloriesSnapshot === item.calories,
            },
          }),
        }
      return created
    }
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
      macros: mealMacros(items),
      editRevision: (current.editRevision ?? 0) + 1,
    }
    publish({
      ...state,
      dashboard: {
        ...state.dashboard,
        ingredients: withSavedIngredients(
          state,
          input.items.flatMap((item) =>
            item.sourceType === 'historical' ? [] : [item],
          ),
          Date.now(),
        ),
        meals: state.dashboard.meals.map((m) =>
          m._id === meal._id ? meal : m,
        ),
      },
      mealDetails: { ...state.mealDetails, [meal._id]: { meal, items } },
      nextId: state.nextId + 1,
    })
    return null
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
    return null
  }
  if (functionName === 'nutrition:createMeal') {
    return createMeal(store, args as CreateMealArgs)
  }
  throw new UnsupportedOperationError(functionName)
}
