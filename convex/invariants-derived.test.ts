// @vitest-environment edge-runtime
import { describe, expect, it } from 'vitest'

import type { Id } from './_generated/dataModel'
import { api } from './_generated/api'
import {
  asTestUser,
  createConvexTest,
  insertPerson,
  readEditRevision,
  testHouseholdId,
} from '../src/tests/convex-test-utils'

// Implicit invariants of derived nutrition data that once had
// counterexamples, kept as regression tests.

type TestContext = ReturnType<typeof createConvexTest>
const DAY = '2026-12-01'

async function summaryFor(t: TestContext, personId: Id<'people'>) {
  return await t.run((ctx) =>
    ctx.db
      .query('dailySummaries')
      .withIndex('by_householdId_and_personId_and_eatenOn', (q) =>
        q
          .eq('householdId', testHouseholdId(t))
          .eq('personId', personId)
          .eq('eatenOn', DAY),
      )
      .unique(),
  )
}

// The aggregate the summary is meant to equal: every macro-carrying item of
// the day's non-archived meals.
async function itemMacroTotalsFor(t: TestContext, personId: Id<'people'>) {
  return await t.run(async (ctx) => {
    const meals = await ctx.db
      .query('meals')
      .withIndex('by_householdId_and_personId_and_eatenOn', (q) =>
        q
          .eq('householdId', testHouseholdId(t))
          .eq('personId', personId)
          .eq('eatenOn', DAY),
      )
      .collect()
    let proteinG = 0
    let consumedCalories = 0
    for (const meal of meals.filter((meal) => !meal.archived)) {
      const items = await ctx.db
        .query('mealItems')
        .withIndex('by_householdId_and_mealId', (q) =>
          q.eq('householdId', testHouseholdId(t)).eq('mealId', meal._id),
        )
        .collect()
      for (const item of items) {
        consumedCalories += item.caloriesSnapshot
        if (item.macrosSnapshot && item.sourceType === 'fixedCalories')
          proteinG += item.macrosSnapshot.proteinG
      }
    }
    return { proteinG, consumedCalories }
  })
}

function fixedMeal(
  personId: Id<'people'>,
  name: string,
  calories: number,
  macros?: { proteinG: number; carbsG: number; fatG: number },
) {
  return {
    personId,
    eatenOn: DAY,
    items: [{ sourceType: 'fixedCalories' as const, name, calories, macros }],
  }
}

describe('dailySummaries macros equal the day items macro totals', () => {
  // Invariant: dailySummaries.macros sums the macros of every food that has
  // them (validators.ts macroTotalsValidator), however the foods are grouped
  // into meals, including a 0 kcal food logged on its own.
  it('counts a 0 kcal food with macros logged as its own meal', async () => {
    const t = createConvexTest()
    const user = asTestUser(t)
    const personId = await insertPerson(t)
    await user.mutation(
      api.nutrition.createMeal,
      fixedMeal(personId, 'Protein bar', 100, {
        proteinG: 10,
        carbsG: 10,
        fatG: 2,
      }),
    )
    await user.mutation(
      api.nutrition.createMeal,
      fixedMeal(personId, 'Diet shake', 0, {
        proteinG: 5,
        carbsG: 0,
        fatG: 0,
      }),
    )
    const items = await itemMacroTotalsFor(t, personId)
    expect(items.proteinG).toBe(15)
    // The shake's 5 g counts whether or not it shares a meal with calories.
    expect((await summaryFor(t, personId))?.macros?.proteinG).toBe(
      items.proteinG,
    )
  })
})

describe('dailySummaries calories equal the day meal totals', () => {
  // Invariant: dailySummaries.consumedCalories equals the sum of the day's
  // non-archived meal totals. Running float deltas let a huge typo absorb a
  // small meal; recomputing the summary from the meals keeps it exact.
  it('keeps a small meal after a huge one is deleted', async () => {
    const t = createConvexTest()
    const user = asTestUser(t)
    const personId = await insertPerson(t)
    await user.mutation(api.nutrition.createMeal, fixedMeal(personId, 'Tea', 1))
    const typoId = await user.mutation(
      api.nutrition.createMeal,
      fixedMeal(personId, 'Typo', 1e17),
    )
    await user.mutation(api.nutrition.deleteMeal, {
      mealId: typoId,
      expectedEditRevision: await readEditRevision(t, typoId),
    })
    const items = await itemMacroTotalsFor(t, personId)
    expect(items.consumedCalories).toBe(1)
    expect((await summaryFor(t, personId))?.consumedCalories).toBe(
      items.consumedCalories,
    )
  })

  // Drift used to block archiving the remaining meal as well.
  it('lets the remaining meal be archived afterwards', async () => {
    const t = createConvexTest()
    const user = asTestUser(t)
    const personId = await insertPerson(t)
    const teaId = await user.mutation(
      api.nutrition.createMeal,
      fixedMeal(personId, 'Tea', 1),
    )
    const typoId = await user.mutation(
      api.nutrition.createMeal,
      fixedMeal(personId, 'Typo', 1e17),
    )
    await user.mutation(api.nutrition.deleteMeal, {
      mealId: typoId,
      expectedEditRevision: await readEditRevision(t, typoId),
    })
    await user.mutation(api.nutrition.setMealArchived, {
      mealId: teaId,
      expectedEditRevision: await readEditRevision(t, teaId),
      archived: true,
    })
    expect(await summaryFor(t, personId)).toBeNull()
  })
})
