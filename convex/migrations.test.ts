// @vitest-environment edge-runtime
import { describe, expect, it, vi } from 'vitest'
import rateLimiterTest from '@convex-dev/rate-limiter/test'
import { api, internal } from './_generated/api'
import {
  asTestUser,
  createConvexTest,
  TEST_TOKEN_IDENTIFIER,
} from '../src/tests/convex-test-utils'

vi.hoisted(() => {
  process.env.MCP_CONSENT_URL = 'https://app.example.test/connect'
})

const user = {
  userId: TEST_TOKEN_IDENTIFIER,
  connectionId: 'test-connection',
  scopes: ['nutrition:read', 'meals:write'],
}

describe('repairTemplateFixedMacros', () => {
  it('scales the macros a template multiplier left unscaled, and nothing else', async () => {
    const t = createConvexTest()
    rateLimiterTest.register(t)
    const account = asTestUser(t)
    const personId = await account.mutation(api.nutrition.createPerson, {
      name: 'Alex',
      currentDailyGoalKcal: 2000,
      effectiveDate: '2026-11-01',
    })
    const bar = {
      sourceType: 'fixedCalories' as const,
      name: 'Protein bar',
      calories: 200,
      servingCount: 1,
      macros: { proteinG: 20, carbsG: 20, fatG: 5 },
    }
    const sourceMealId = await account.mutation(api.nutrition.createMeal, {
      personId,
      eatenOn: '2026-11-01',
      items: [bar],
    })
    const template = await t.mutation(
      internal.mcpFoodReuse.manageMealTemplate,
      {
        user,
        input: { action: 'save', mealId: sourceMealId, name: 'Bar' },
        operationKey: 'template',
      },
    )
    const preview = await t.mutation(
      internal.mcpFoodReuse.previewMealTemplate,
      {
        user,
        templateId: template.templateId,
        personId,
        eatenOn: '2026-11-02',
        multiplier: 2,
      },
    )
    const saved = await t.mutation(internal.mcpOperations.logMeal, {
      user,
      input: preview.input,
      operationKey: 'log',
    })
    // What the preview saved before the fix: doubled calories, template macros.
    const itemId = await t.run(async (ctx) => {
      const item = await ctx.db
        .query('mealItems')
        .withIndex('by_householdId_and_mealId')
        .filter((q) => q.eq(q.field('mealId'), saved.mealId))
        .unique()
      if (!item) throw new Error('missing item')
      await ctx.db.patch(item._id, { macrosSnapshot: bar.macros })
      await ctx.db.patch(saved.mealId, {
        macros: { ...bar.macros, coveredCalories: 400 },
      })
      return item._id
    })
    const macrosOf = () =>
      t.run(async (ctx) => (await ctx.db.get(itemId))?.macrosSnapshot)

    const dryRun = await t.mutation(
      internal.migrations.repairTemplateFixedMacros,
      { dryRun: true },
    )
    expect(dryRun).toMatchObject({
      isDone: true,
      items: [{ mealId: saved.mealId, itemId, multiplier: 2 }],
    })
    expect(await macrosOf()).toEqual(bar.macros)

    await t.mutation(internal.migrations.repairTemplateFixedMacros, {
      dryRun: false,
    })
    expect(await macrosOf()).toEqual({ proteinG: 40, carbsG: 40, fatG: 10 })
    const day = await account.query(api.meals.getDaySummary, {
      personId,
      eatenOn: '2026-11-02',
    })
    expect(day?.macros).toMatchObject({ proteinG: 40, carbsG: 40, fatG: 10 })
    // The source meal matches the template exactly, so it stays as it was.
    const source = await account.query(api.meals.getDetail, {
      mealId: sourceMealId,
    })
    expect(source?.items[0].macrosSnapshot).toEqual(bar.macros)
    // A repaired item no longer matches, so a rerun changes nothing.
    expect(
      await t.mutation(internal.migrations.repairTemplateFixedMacros, {
        dryRun: true,
      }),
    ).toMatchObject({ items: [] })
  })
})
