// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react'
import {
  ConvexProvider,
  useAction,
  useMutation,
  usePaginatedQuery,
  useQuery,
} from 'convex/react'
import type { ReactNode } from 'react'
import { expect, it } from 'vitest'

import { api } from '../../../convex/_generated/api'
import type { Id } from '../../../convex/_generated/dataModel'
import { createDemoState } from './demo-backend'
import { createDemoClient } from './demo-client'
import {
  createFakeStore,
  readPage,
  readQuery,
  runMutation,
} from './fake-backend'

const now = new Date(2026, 10, 7, 18, 0).getTime()
const today = '2026-11-07'
const alex = 'aaaaaaaaaaaaaaaaaaaa' as Id<'people'>

function wrapper({ children }: { children: ReactNode }) {
  const client = createDemoClient(createFakeStore(createDemoState(now)))
  return <ConvexProvider client={client}>{children}</ConvexProvider>
}

it('answers the real hooks from sample data and updates them on writes', async () => {
  const { result } = renderHook(
    () => ({
      people: usePaginatedQuery(
        api.people.list,
        { archived: false },
        { initialNumItems: 20 },
      ),
      day: useQuery(api.meals.getDayNutrition, {
        personId: alex,
        eatenOn: today,
      }),
      createMeal: useMutation(api.nutrition.createMeal),
    }),
    { wrapper },
  )

  expect(result.current.people.status).toBe('Exhausted')
  expect(result.current.people.results.map((person) => person.name)).toEqual([
    'Alex',
    'Viki',
    'Sam',
  ])
  const before = result.current.day?.consumedCalories ?? 0

  await act(() =>
    result.current.createMeal({
      personId: alex,
      eatenOn: today,
      items: [{ sourceType: 'fixedCalories', name: 'Apple', calories: 80 }],
    }),
  )
  await waitFor(() =>
    expect(result.current.day?.consumedCalories).toBe(before + 80),
  )
})

it('keeps AI and account-only features out of the demo', async () => {
  const { result } = renderHook(
    () => ({
      aiEnabled: useQuery(api.aiMealDraft.isEnabled, {}),
      draft: useAction(api.aiMealDraft.draft),
      createWidget: useMutation(api.widgets.create),
    }),
    { wrapper },
  )

  expect(result.current.aiEnabled).toBe(false)
  await expect(
    result.current.draft({ text: 'two eggs', locale: 'en' }),
  ).rejects.toThrow('Sign up to use this')
  await expect(result.current.createWidget({ personId: alex })).rejects.toThrow(
    'Sign up to use this',
  )
})

it('searches sample foods and drops macros an edit replaces', async () => {
  const store = createFakeStore(createDemoState(now))
  const meal = store
    .getSnapshot()
    .dashboard.meals.find((m) => m.personId === alex && m.macros)
  if (!meal) throw new Error('Sample data needs a meal with macros.')
  const { result } = renderHook(
    () => ({
      found: useQuery(api.cooking.searchCookedFoods, {
        archived: false,
        search: 'chili',
      }),
      sessions: useQuery(api.cooking.searchSessions, {
        archived: false,
        search: 'chili',
      }),
      day: useQuery(api.meals.getDayNutrition, {
        personId: alex,
        eatenOn: meal.eatenOn,
      }),
      updateMeal: useMutation(api.nutrition.updateMeal),
    }),
    {
      wrapper: ({ children }) => (
        <ConvexProvider client={createDemoClient(store)}>
          {children}
        </ConvexProvider>
      ),
    },
  )

  expect(result.current.found?.map((food) => food.name)).toEqual([
    'Chili con carne',
  ])
  expect(result.current.sessions?.map((session) => session.label)).toEqual([
    'Chili con carne',
  ])
  const proteinBefore = result.current.day?.macros?.proteinG ?? 0

  await act(() =>
    result.current.updateMeal({
      mealId: meal._id,
      personId: alex,
      eatenOn: meal.eatenOn,
      expectedEditRevision: meal.editRevision ?? 0,
      expectedMealItemIds: [],
      items: [{ sourceType: 'fixedCalories', name: 'Apple', calories: 80 }],
    }),
  )
  await waitFor(() =>
    expect(result.current.day?.macros?.proteinG ?? 0).toBeCloseTo(
      proteinBefore - (meal.macros?.proteinG ?? 0),
    ),
  )
})

it('writes the demo’s goal history in the visitor’s language', () => {
  const goals = readPage(createDemoState(now, 'hu'), 'people:listGoalHistory', {
    personId: alex,
  }) as Array<{ reason?: string }>
  expect(goals.map((goal) => goal.reason)).toEqual([
    undefined,
    'Kalkulátor: heti 1% fogyás',
    'Kezdő cél',
  ])
})

it('keeps a cooked food’s edited ingredients and recounts its calories', () => {
  const store = createFakeStore(createDemoState(now))
  const food = store.getSnapshot().dashboard.cookedFoods[0]
  const detail = () =>
    readQuery(store.getSnapshot(), 'cooking:getCookedFoodDetail', {
      cookedFoodId: food._id,
    }) as {
      cookedFood: { kcalPer100: number; totalCalories: number; notes?: string }
      ingredients: Array<{
        _id: Id<'cookedFoodIngredients'>
        ingredientId: Id<'ingredients'>
        ingredientNameSnapshot: string
        notes?: string
        countedAmount: number
      }>
    }
  const [standIn] = detail().ingredients

  runMutation(store, 'nutrition:updateCookedFood', {
    cookedFoodId: food._id,
    expectedCookedFoodIngredientIds: [standIn._id],
    expectedEditRevision: food.editRevision ?? 0,
    cookSessionId: food.cookSessionId,
    name: food.name,
    notes: 'Less salt next time',
    finishedWeightGrams: 1000,
    ingredients: [
      {
        sourceType: 'ingredient',
        existingCookedFoodIngredientId: standIn._id,
        ingredientId: standIn.ingredientId,
        referenceAmount: standIn.countedAmount,
        referenceUnit: 'g',
        countedAmount: standIn.countedAmount,
        notes: 'Soaked overnight',
      },
      {
        sourceType: 'custom',
        name: 'Olive oil',
        kcalPer100: 900,
        ignoreCalories: false,
        referenceAmount: 20,
        referenceUnit: 'g',
        countedAmount: 20,
      },
    ],
  })

  const saved = detail()
  expect(saved.ingredients.map((row) => row.ingredientNameSnapshot)).toEqual([
    'Beans',
    'Olive oil',
  ])
  expect(saved.cookedFood.notes).toBe('Less salt next time')
  expect(saved.ingredients[0].notes).toBe('Soaked overnight')
  expect(saved.cookedFood.totalCalories).toBeCloseTo(food.totalCalories + 180)
  expect(saved.cookedFood.kcalPer100).toBeCloseTo(
    (food.totalCalories + 180) / 10,
  )
})

it('keeps a meal’s recorded calories when its cooked food changes later', () => {
  const store = createFakeStore(createDemoState(now))
  const { mealDetails, dashboard } = store.getSnapshot()
  const detail = Object.values(mealDetails).find((d) =>
    d.items.some((item) => item.sourceType === 'cookedFood'),
  )
  if (!detail) throw new Error('Sample data needs a meal with a cooked food.')
  const item = detail.items.find((row) => row.sourceType === 'cookedFood')
  if (item?.sourceType !== 'cookedFood') throw new Error('Unreachable.')
  const food = dashboard.cookedFoods.find((f) => f._id === item.cookedFoodId)
  if (!food) throw new Error('Sample data needs the cooked food.')
  const [standIn] = (
    readQuery(store.getSnapshot(), 'cooking:getCookedFoodDetail', {
      cookedFoodId: food._id,
    }) as {
      ingredients: Array<{
        _id: Id<'cookedFoodIngredients'>
        ingredientId: Id<'ingredients'>
        countedAmount: number
      }>
    }
  ).ingredients

  runMutation(store, 'nutrition:updateCookedFood', {
    cookedFoodId: food._id,
    expectedCookedFoodIngredientIds: [standIn._id],
    expectedEditRevision: food.editRevision ?? 0,
    cookSessionId: food.cookSessionId,
    name: food.name,
    finishedWeightGrams: food.finishedWeightGrams / 2,
    ingredients: [
      {
        sourceType: 'ingredient',
        existingCookedFoodIngredientId: standIn._id,
        ingredientId: standIn.ingredientId,
        referenceAmount: standIn.countedAmount,
        referenceUnit: 'g',
        countedAmount: standIn.countedAmount,
      },
    ],
  })
  runMutation(store, 'nutrition:updateMeal', {
    mealId: detail.meal._id,
    expectedEditRevision: detail.meal.editRevision ?? 0,
    expectedMealItemIds: detail.items.map((row) => row._id),
    personId: detail.meal.personId,
    eatenOn: detail.meal.eatenOn,
    name: 'Renamed',
    items: [
      {
        sourceType: 'cookedFood',
        existingMealItemId: item._id,
        cookedFoodId: item.cookedFoodId,
        consumedWeightGrams: item.consumedWeightGrams,
      },
    ],
  })

  const meal = store
    .getSnapshot()
    .dashboard.meals.find((m) => m._id === detail.meal._id)
  expect(meal?.totalCalories).toBeCloseTo(item.caloriesSnapshot)
})

it('saves a custom food to the catalog when the meal asks', () => {
  const store = createFakeStore(createDemoState(now))
  runMutation(store, 'nutrition:createMeal', {
    personId: alex,
    eatenOn: today,
    items: [
      {
        sourceType: 'customByWeight',
        name: 'Buckwheat',
        kcalPer100: 100,
        ignoreCalories: false,
        consumedWeightGrams: 50,
        saveToCatalog: true,
      },
    ],
  })
  expect(
    readQuery(store.getSnapshot(), 'catalog:searchIngredients', {
      search: 'buckwheat',
      archived: false,
    }),
  ).toMatchObject([{ name: 'Buckwheat', kcalPer100: 100 }])
})

it('starts a new goal on its date and keeps earlier days and history', () => {
  const store = createFakeStore(createDemoState(now))
  const person = store
    .getSnapshot()
    .dashboard.people.find((candidate) => candidate._id === alex)
  if (!person) throw new Error('Sample data needs Alex.')
  const goalOn = (eatenOn: string) =>
    (
      readQuery(store.getSnapshot(), 'meals:getDayNutrition', {
        personId: alex,
        eatenOn,
      }) as { goalKcal: number }
    ).goalKcal
  const before = goalOn('2026-11-06')

  runMutation(store, 'nutrition:updatePerson', {
    personId: alex,
    expectedEditRevision: person.editRevision ?? 0,
    name: person.name,
    goalKcal: before + 250,
    effectiveDate: today,
    reason: 'More running',
  })

  expect(goalOn('2026-11-06')).toBe(before)
  expect(goalOn(today)).toBe(before + 250)
  const history = readPage(store.getSnapshot(), 'people:listGoalHistory', {
    personId: alex,
  }) as Array<{ goalKcal: number; reason?: string }>
  expect(history[0]).toMatchObject({
    goalKcal: before + 250,
    reason: 'More running',
  })
  expect(history.slice(1).map((row) => row.goalKcal)).toEqual([
    before,
    before + 20,
    before,
  ])
})

it('keeps a meal’s macros when only its name changes', () => {
  const store = createFakeStore(createDemoState(now))
  const detail = Object.values(store.getSnapshot().mealDetails).find(
    ({ meal, items }) =>
      meal.macros &&
      items.every(
        (item) =>
          item.sourceType === 'ingredient' || item.sourceType === 'cookedFood',
      ),
  )
  if (!detail) throw new Error('Sample data needs a catalog meal with macros.')
  runMutation(store, 'nutrition:updateMeal', {
    mealId: detail.meal._id,
    expectedEditRevision: detail.meal.editRevision ?? 0,
    expectedMealItemIds: detail.items.map((item) => item._id),
    personId: detail.meal.personId,
    eatenOn: detail.meal.eatenOn,
    name: 'Renamed',
    items: detail.items.map((item) =>
      item.sourceType === 'ingredient'
        ? {
            sourceType: 'ingredient',
            existingMealItemId: item._id,
            ingredientId: item.ingredientId,
            consumedWeightGrams: item.consumedWeightGrams,
          }
        : item.sourceType === 'cookedFood'
          ? {
              sourceType: 'cookedFood',
              existingMealItemId: item._id,
              cookedFoodId: item.cookedFoodId,
              consumedWeightGrams: item.consumedWeightGrams,
            }
          : undefined,
    ),
  })
  const meal = store
    .getSnapshot()
    .dashboard.meals.find((m) => m._id === detail.meal._id)
  expect(meal?.macros?.proteinG).toBeCloseTo(detail.meal.macros?.proteinG ?? 0)
  expect(meal?.macros?.coveredCalories).toBeCloseTo(
    detail.meal.macros?.coveredCalories ?? 0,
  )
})

it('applies a name change and “This is me” together', () => {
  const store = createFakeStore(createDemoState(now))
  const other = store
    .getSnapshot()
    .dashboard.people.find((person) => !person.userId)
  if (!other) throw new Error('Sample data needs an unlinked person.')
  runMutation(store, 'nutrition:updatePerson', {
    personId: other._id,
    expectedEditRevision: other.editRevision ?? 0,
    name: 'Renamed',
    effectiveDate: today,
    linkedToMe: true,
  })
  expect(readQuery(store.getSnapshot(), 'people:linkedToMe', {})).toBe(
    other._id,
  )
  expect(
    store.getSnapshot().dashboard.people.find((p) => p._id === other._id)?.name,
  ).toBe('Renamed')
})

it('keeps recorded macros on a renamed meal and counts catalog macros on a new one', () => {
  const store = createFakeStore(createDemoState(now))
  const shake = Object.values(store.getSnapshot().mealDetails).find(
    ({ meal }) => meal.name === 'Protein shake',
  )
  if (!shake) throw new Error('Sample data needs the protein shake.')
  runMutation(store, 'nutrition:updateMeal', {
    mealId: shake.meal._id,
    expectedEditRevision: shake.meal.editRevision ?? 0,
    expectedMealItemIds: shake.items.map((item) => item._id),
    personId: shake.meal.personId,
    eatenOn: shake.meal.eatenOn,
    name: 'Renamed shake',
    items: shake.items.map((item) => ({
      sourceType: 'fixedCalories',
      existingMealItemId: item._id,
      name: item.nameSnapshot,
      calories: item.caloriesSnapshot,
    })),
  })
  expect(
    store.getSnapshot().mealDetails[shake.meal._id].meal.macros?.proteinG,
  ).toBeCloseTo(shake.meal.macros?.proteinG ?? NaN)

  const banana = store
    .getSnapshot()
    .dashboard.ingredients.find((item) => item.name === 'Banana')
  if (!banana?.macros)
    throw new Error('Sample data needs a banana with macros.')
  const mealId = runMutation(store, 'nutrition:createMeal', {
    personId: alex,
    eatenOn: today,
    items: [
      {
        sourceType: 'ingredient',
        ingredientId: banana._id,
        consumedWeightGrams: 100,
      },
    ],
  }) as Id<'meals'>
  expect(
    store.getSnapshot().mealDetails[mealId].meal.macros?.proteinG,
  ).toBeCloseTo(banana.macros.proteinG)
})

it('saves a custom food even when the catalog has one with that name', () => {
  const store = createFakeStore(createDemoState(now))
  runMutation(store, 'nutrition:createMeal', {
    personId: alex,
    eatenOn: today,
    items: [
      {
        sourceType: 'customByWeight',
        name: 'Banana',
        kcalPer100: 120,
        ignoreCalories: false,
        consumedWeightGrams: 50,
        saveToCatalog: true,
      },
    ],
  })
  expect(
    (
      readQuery(store.getSnapshot(), 'catalog:searchIngredients', {
        search: 'Banana',
        archived: false,
      }) as Array<{ kcalPer100: number }>
    ).map((row) => row.kcalPer100),
  ).toContain(120)
})

it('drops recorded macros when a meal’s calories are corrected', () => {
  const store = createFakeStore(createDemoState(now))
  const shake = Object.values(store.getSnapshot().mealDetails).find(
    ({ meal }) => meal.name === 'Protein shake',
  )
  if (!shake) throw new Error('Sample data needs the protein shake.')
  runMutation(store, 'nutrition:updateMeal', {
    mealId: shake.meal._id,
    expectedEditRevision: shake.meal.editRevision ?? 0,
    expectedMealItemIds: shake.items.map((item) => item._id),
    personId: shake.meal.personId,
    eatenOn: shake.meal.eatenOn,
    name: shake.meal.name,
    items: shake.items.map((item) => ({
      sourceType: 'fixedCalories',
      existingMealItemId: item._id,
      name: item.nameSnapshot,
      calories: item.caloriesSnapshot / 2,
    })),
  })
  expect(
    store.getSnapshot().mealDetails[shake.meal._id].meal.macros,
  ).toBeUndefined()
})

it('keeps an item’s serving when only the meal’s name changes', () => {
  const store = createFakeStore(createDemoState(now))
  const detail = Object.values(store.getSnapshot().mealDetails).find(
    ({ items }) =>
      items.some(
        (item) =>
          item.sourceType === 'fixedCalories' &&
          item.foodIdentity?.servingLabel &&
          item.servingCount,
      ),
  )
  if (!detail) throw new Error('Sample data needs a served fixed item.')
  runMutation(store, 'nutrition:updateMeal', {
    mealId: detail.meal._id,
    expectedEditRevision: detail.meal.editRevision ?? 0,
    expectedMealItemIds: detail.items.map((item) => item._id),
    personId: detail.meal.personId,
    eatenOn: detail.meal.eatenOn,
    name: 'Renamed',
    items: detail.items.map((item) =>
      item.sourceType === 'fixedCalories'
        ? {
            sourceType: 'fixedCalories',
            existingMealItemId: item._id,
            name: item.nameSnapshot,
            calories: item.caloriesSnapshot,
          }
        : item.sourceType === 'customByWeight'
          ? {
              sourceType: 'customByWeight',
              existingMealItemId: item._id,
              name: item.nameSnapshot,
              kcalPer100: item.kcalPer100Snapshot,
              ignoreCalories: item.ignoreCaloriesSnapshot,
              consumedWeightGrams: item.consumedWeightGrams,
            }
          : item.sourceType === 'ingredient'
            ? {
                sourceType: 'ingredient',
                existingMealItemId: item._id,
                ingredientId: item.ingredientId,
                consumedWeightGrams: item.consumedWeightGrams,
              }
            : {
                sourceType: 'cookedFood',
                existingMealItemId: item._id,
                cookedFoodId: item.cookedFoodId,
                consumedWeightGrams: item.consumedWeightGrams,
              },
    ),
  })
  const saved = store.getSnapshot().mealDetails[detail.meal._id].items
  expect(
    saved.map((item) => [item.foodIdentity?.servingLabel, item.servingCount]),
  ).toEqual(
    detail.items.map((item) => [
      item.foodIdentity?.servingLabel,
      item.servingCount,
    ]),
  )
})
