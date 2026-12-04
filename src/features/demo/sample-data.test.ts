import { describe, expect, it } from 'vitest'

import type { Id } from '../../../convex/_generated/dataModel'
import { createSampleData } from './sample-data'
import { hungarianSampleText } from './sample-data.messages'

const now = new Date(2026, 10, 7, 18, 0).getTime()
const data = createSampleData(
  now,
  'owner' as Id<'users'>,
  'household' as Id<'households'>,
)

function dayTotal(personId: string, eatenOn: string) {
  return data.dashboard.meals
    .filter(
      (m) => m.personId === personId && m.eatenOn === eatenOn && !m.archived,
    )
    .reduce((sum, m) => sum + m.totalCalories, 0)
}

describe('design scenario', () => {
  it('keeps meals, details and catalog references consistent', () => {
    const ingredientIds = new Set(data.dashboard.ingredients.map((i) => i._id))
    const cookedIds = new Set(data.dashboard.cookedFoods.map((f) => f._id))

    for (const meal of data.dashboard.meals) {
      const detail = data.mealDetails[meal._id]
      expect(detail.meal).toBe(meal)
      expect(meal.itemCount).toBe(detail.items.length)
      expect(meal.totalCalories).toBe(
        detail.items.reduce((sum, item) => sum + item.caloriesSnapshot, 0),
      )
      for (const item of detail.items) {
        if (item.sourceType === 'ingredient')
          expect(ingredientIds).toContain(item.ingredientId)
        if (item.sourceType === 'cookedFood')
          expect(cookedIds).toContain(item.cookedFoodId)
      }
    }
  })

  it('covers the states design reviews capture', () => {
    const [alex] = data.dashboard.people
    const day = (daysAgo: number) => {
      const date = new Date(2026, 10, 7 - daysAgo)
      const pad = (n: number) => String(n).padStart(2, '0')
      return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
    }
    const goal = alex.currentDailyGoalKcal

    // Shots: today, yesterday (over goal), and ten days back (nothing logged).
    expect(day(0)).toBe('2026-11-07')
    expect(dayTotal(alex._id, day(0))).toBeGreaterThan(0)
    expect(dayTotal(alex._id, day(0))).toBeLessThan(goal)
    expect(dayTotal(alex._id, day(1))).toBeGreaterThan(goal)
    expect(dayTotal(alex._id, day(10))).toBe(0)
    expect(data.dashboard.meals.some((m) => m.archived)).toBe(true)
    expect(
      Math.max(...data.dashboard.meals.map((m) => m.itemCount)),
    ).toBeGreaterThanOrEqual(6)
    expect(
      Math.max(...data.dashboard.meals.map((m) => m.name?.length ?? 0)),
    ).toBeGreaterThan(70)
  })
})

/** Every food, meal, saved meal and nutrition note a visitor can read. */
function visibleText(sample: typeof data) {
  const { dashboard, mealDetails, templates } = sample
  const items = Object.values(mealDetails).flatMap((detail) => detail.items)
  return [
    ...dashboard.meals.map((meal) => meal.name),
    ...dashboard.ingredients.map((ingredient) => ingredient.name),
    ...dashboard.cookSessions.map((session) => session.label),
    ...dashboard.cookedFoods.map((food) => food.name),
    ...items.flatMap((item) => [
      item.nameSnapshot,
      item.nutritionProvenance?.source,
      item.nutritionProvenance?.assumptions,
      item.foodIdentity?.servingLabel,
    ]),
    ...templates.flatMap((template) => [
      template.name,
      ...template.items.map((item) => ('name' in item ? item.name : '')),
    ]),
  ].filter((text): text is string => Boolean(text))
}

it('translates every sample text a Hungarian visitor reads', () => {
  const hungarian = createSampleData(
    now,
    'owner' as Id<'users'>,
    'household' as Id<'households'>,
    'hu',
  )
  const english = new Set(visibleText(data))
  const missing = [...english].filter((text) => !(text in hungarianSampleText))
  expect(missing).toEqual([])
  expect(visibleText(hungarian)).toContain('Chili con carne rizzsel')
})
