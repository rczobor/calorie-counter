// @vitest-environment edge-runtime
import rateLimiterTest from '@convex-dev/rate-limiter/test'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { api, internal } from './_generated/api'
import type { Id } from './_generated/dataModel'
import {
  asTestUser,
  createConvexTest,
  insertCookSession,
  insertIngredient,
  readEditRevision,
  TEST_TOKEN_IDENTIFIER,
  testHouseholdId,
} from '../src/tests/convex-test-utils'

// Catalog invariants the schema does not enforce, kept as regression tests for
// the counterexamples once found.

function setup() {
  const t = createConvexTest()
  rateLimiterTest.register(t)
  return t
}

const mcpUser = {
  userId: TEST_TOKEN_IDENTIFIER,
  connectionId: 'invariants-catalog',
  scopes: ['nutrition:read', 'meals:write', 'cooking:write'],
}

const provenance = {
  kind: 'provided' as const,
  origin: 'label' as const,
  source: 'Package label',
  assumptions: 'Per 100 g as printed',
}

afterEach(() => {
  vi.useRealTimers()
})

describe('catalog invariants', () => {
  // Invariant: every content change to an ingredient advances editRevision, so
  // an edit started before it fails instead of silently overwriting it.
  it('rejects a stale ingredient edit after an assistant saves macros', async () => {
    const t = setup()
    const user = asTestUser(t)
    // Bootstrap the household the ingredient belongs to.
    await user.mutation(api.households.ensurePersonal, {})
    const ingredientId = await insertIngredient(t, {
      name: 'Chicken breast',
      kcalPer100: 165,
    })
    // The web form opens at revision 0 with no macros shown.
    const formRevision = await readEditRevision(t, ingredientId)

    await t.mutation(internal.mcpMacros.setFoodMacros, {
      user: mcpUser,
      input: {
        kind: 'ingredient',
        foodId: ingredientId,
        proteinG: 31,
        carbsG: 0,
        fatG: 3.6,
        nutritionProvenance: provenance,
        expectedSnapshot: { kcal: 165, basis: 'g', macros: null },
      },
    })

    // Saving the stale form (empty macro fields send null) must conflict.
    await expect(
      user.mutation(api.nutrition.updateIngredient, {
        ingredientId,
        expectedEditRevision: formRevision,
        name: 'Chicken breast, skinless',
        kcalPer100: 165,
        kcalBasisUnit: 'g',
        ignoreCalories: false,
        macros: null,
      }),
    ).rejects.toThrow('changed since editing began')
  })

  // Invariant: every content change to a cooked food advances editRevision
  // (MCP cooking reuse and the app's edit form both check it).
  it('advances a cooked food revision when an assistant saves its macros', async () => {
    const t = setup()
    const user = asTestUser(t)
    await user.mutation(api.households.ensurePersonal, {})
    const cookSessionId = await insertCookSession(t)
    const { cookedFoodId } = await user.mutation(
      api.nutrition.createCookedFood,
      {
        cookSessionId,
        name: 'Stew',
        finishedWeightGrams: 1000,
        ingredients: [
          {
            sourceType: 'custom',
            name: 'Beef',
            kcalPer100: 200,
            ignoreCalories: false,
            referenceAmount: 500,
            referenceUnit: 'g',
            countedAmount: 500,
          },
        ],
      },
    )
    const before = await readEditRevision(t, cookedFoodId)

    await t.mutation(internal.mcpMacros.setFoodMacros, {
      user: mcpUser,
      input: {
        kind: 'cookedFood',
        foodId: cookedFoodId,
        proteinG: 13,
        carbsG: 0,
        fatG: 5.3,
        nutritionProvenance: provenance,
        expectedSnapshot: { kcal: 100, basis: 'g', macros: null },
      },
    })

    expect(await readEditRevision(t, cookedFoodId)).toBeGreaterThan(before)
  })

  // Invariant (account.ts householdTables comment): a half-finished household
  // deletion never leaves a child pointing at a missing parent.
  it('keeps template meal item references resolvable mid-deletion', async () => {
    vi.useFakeTimers()
    const t = setup()
    const user = asTestUser(t)
    const personId = await user.mutation(api.nutrition.createPerson, {
      name: 'Alex',
      currentDailyGoalKcal: 2000,
      effectiveDate: '2026-04-04',
    })
    const mealId = await user.mutation(api.nutrition.createMeal, {
      personId,
      eatenOn: '2026-04-04',
      items: [{ sourceType: 'fixedCalories', name: 'Soup', calories: 300 }],
    })
    await user.mutation(api.savedFoods.updateTemplate, {
      input: { action: 'save', mealId, name: 'Lunch' },
    })
    const householdId = testHouseholdId(t)
    await t.run(async (ctx) => {
      const members = await ctx.db
        .query('householdMembers')
        .withIndex('by_householdId', (q) => q.eq('householdId', householdId))
        .collect()
      for (const member of members) await ctx.db.delete(member._id)
    })

    // One batch; the scheduled continuation stays queued behind fake timers.
    await t.mutation(internal.account.deleteHousehold, { householdId })

    const dangling = await t.run(async (ctx) => {
      const templates = await ctx.db
        .query('mealTemplates')
        .withIndex('by_householdId_and_name', (q) =>
          q.eq('householdId', householdId),
        )
        .collect()
      const missing = []
      for (const template of templates)
        for (const itemId of template.sourceItemIds)
          if (!(await ctx.db.get(itemId))) missing.push(itemId)
      return missing
    })
    expect(dangling).toEqual([])
  })

  // Invariant: the meal items a template refreshes from stay
  // (mcpFoodReuse templateSources), from whichever meal they came.
  it('keeps the meal items a template refreshes from', async () => {
    const t = setup()
    const user = asTestUser(t)
    const personId = await user.mutation(api.nutrition.createPerson, {
      name: 'Alex',
      currentDailyGoalKcal: 2000,
      effectiveDate: '2026-04-04',
    })
    const logMeal = (name: string) =>
      user.mutation(api.nutrition.createMeal, {
        personId,
        eatenOn: '2026-04-04',
        items: [{ sourceType: 'fixedCalories', name, calories: 300 }],
      })
    const deleteMeal = async (mealId: Id<'meals'>) =>
      user.mutation(api.nutrition.deleteMeal, {
        mealId,
        expectedEditRevision: await readEditRevision(t, mealId),
      })
    const soup = await logMeal('Soup')
    const salad = await logMeal('Salad')
    const { templateId } = await user.mutation(api.savedFoods.updateTemplate, {
      input: { action: 'save', mealId: soup, name: 'Lunch' },
    })
    await expect(deleteMeal(soup)).rejects.toThrow('Archive instead')

    // Swapping the soup for the salad moves the template onto the salad.
    const saladItem = await t.run(async (ctx) =>
      ctx.db
        .query('mealItems')
        .withIndex('by_householdId_and_mealId', (q) =>
          q.eq('householdId', testHouseholdId(t)).eq('mealId', salad),
        )
        .first(),
    )
    await user.mutation(api.savedFoods.updateTemplate, {
      input: {
        action: 'edit',
        templateId,
        expectedEditRevision: 0,
        items: [
          { sourceType: 'historical', itemId: saladItem!._id, multiplier: 1 },
        ],
      },
    })
    await expect(deleteMeal(salad)).rejects.toThrow('Archive instead')
    await deleteMeal(soup)
    expect(await t.run((ctx) => ctx.db.get(soup))).toBeNull()
  })
})
