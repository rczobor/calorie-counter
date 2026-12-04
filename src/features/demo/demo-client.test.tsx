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
      cookedFood: { kcalPer100: number; totalCalories: number }
      ingredients: Array<{
        _id: Id<'cookedFoodIngredients'>
        ingredientId: Id<'ingredients'>
        ingredientNameSnapshot: string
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
    finishedWeightGrams: 1000,
    ingredients: [
      {
        sourceType: 'ingredient',
        existingCookedFoodIngredientId: standIn._id,
        ingredientId: standIn.ingredientId,
        referenceAmount: standIn.countedAmount,
        referenceUnit: 'g',
        countedAmount: standIn.countedAmount,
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
