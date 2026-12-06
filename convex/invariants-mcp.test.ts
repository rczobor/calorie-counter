// @vitest-environment edge-runtime
// Implicit invariants of the MCP layer that once had counterexamples, kept as
// regression tests.
import { describe, expect, it, vi } from 'vitest'
import rateLimiterTest from '@convex-dev/rate-limiter/test'
import { api, internal } from './_generated/api'
import type { Id } from './_generated/dataModel'
import {
  acceptPrivacyNotice,
  asTestUser,
  asTestUserWithToken,
  createConvexTest,
  insertIngredient,
  insertPerson,
  TEST_TOKEN_IDENTIFIER,
} from '../src/tests/convex-test-utils'

vi.hoisted(() => {
  process.env.MCP_CONSENT_URL = 'https://app.example.test/connect'
})

const scopes = ['nutrition:read', 'meals:write', 'cooking:write']
const mcpUser = (connectionId = 'invariants-mcp') => ({
  userId: TEST_TOKEN_IDENTIFIER,
  connectionId,
  scopes,
})
const provided = {
  kind: 'provided' as const,
  origin: 'label' as const,
  source: 'Package label',
  assumptions: 'As printed.',
}

async function setup() {
  const t = createConvexTest()
  rateLimiterTest.register(t)
  // Connecting an assistant happens inside the app, after consent.
  await acceptPrivacyNotice(t)
  return t
}
type Test = Awaited<ReturnType<typeof setup>>

async function activeSavedFoodsWithKey(t: Test, identityKey: string) {
  return await t.run(async (ctx) =>
    (await ctx.db.query('mcpSavedFoods').collect()).filter(
      (food) => food.identityKey === identityKey && !food.archived,
    ),
  )
}

async function mealMacros(t: Test, mealId: Id<'meals'>) {
  return (await t.run((ctx) => ctx.db.get(mealId)))?.macros
}

describe('MCP implicit invariants', () => {
  // Invariant: at most one non-archived mcpSavedFoods per (householdId, identityKey).
  it('restoring an archived saved food keeps one active food per identityKey', async () => {
    const t = await setup()
    const account = asTestUser(t)
    const personId = await account.mutation(api.nutrition.createPerson, {
      name: 'Alex',
      currentDailyGoalKcal: 2000,
      effectiveDate: '2026-11-01',
    })
    const mealId = await account.mutation(api.nutrition.createMeal, {
      personId,
      eatenOn: '2026-11-01',
      items: [{ sourceType: 'fixedCalories', name: 'Vitamins', calories: 14 }],
    })
    const detail = await account.query(api.meals.getDetail, { mealId })
    if (!detail) throw new Error('Expected source meal.')
    const save = {
      user: mcpUser(),
      mealId,
      itemId: detail.items[0]._id,
    }
    const first = await t.mutation(internal.mcpFoodReuse.saveFoodFromMeal, {
      ...save,
      operationKey: 'save-1',
    })
    await account.mutation(api.savedFoods.setArchived, {
      foodId: first.foodId,
      archived: true,
    })
    // The archived food no longer blocks a new one with the same identity.
    const second = await t.mutation(internal.mcpFoodReuse.saveFoodFromMeal, {
      ...save,
      operationKey: 'save-2',
    })
    expect(second.foodId).not.toBe(first.foodId)
    await expect(
      account.mutation(api.savedFoods.setArchived, {
        foodId: first.foodId,
        archived: false,
      }),
    ).rejects.toThrow('An active saved food has the same details.')
    const identityKey = (await t.run((ctx) => ctx.db.get(first.foodId)))
      ?.identityKey
    if (!identityKey) throw new Error('Expected an identity key.')
    expect(await activeSavedFoodsWithKey(t, identityKey)).toHaveLength(1)
  })

  // Invariant: at most one non-archived mcpSavedFoods per (householdId, identityKey).
  it('auto-saving a repeated food reuses a saved food whose name differs only in case', async () => {
    const t = await setup()
    const personId = await insertPerson(t)
    const skyr = (name: string) => ({
      sourceType: 'fixedCalories' as const,
      name,
      calories: 100,
      servingCount: 1,
      foodIdentity: { brand: 'Acme', basis: 'serving' as const },
      macros: { proteinG: 10, carbsG: 4, fatG: 2 },
      nutritionProvenance: provided,
    })
    const log = (eatenOn: string, name: string) =>
      t.mutation(internal.mcpOperations.logMeal, {
        user: mcpUser(),
        operationKey: `log-${eatenOn}`,
        input: { personId, eatenOn, items: [skyr(name)] },
      })
    const first = await log('2026-11-01', 'Skyr')
    const firstItem = await t.run(async (ctx) =>
      (await ctx.db.query('mealItems').collect()).find(
        (item) => item.mealId === first.mealId,
      ),
    )
    if (!firstItem) throw new Error('Expected a meal item.')
    const saved = await t.mutation(internal.mcpFoodReuse.saveFoodFromMeal, {
      user: mcpUser(),
      mealId: first.mealId,
      itemId: firstItem._id,
      operationKey: 'save',
    })
    await log('2026-11-02', 'skyr')
    // The second lowercase log repeats the first, so saveRepeatedFoods runs
    // and must find the saved "Skyr" despite the case.
    await log('2026-11-03', 'skyr')
    const identityKey = (await t.run((ctx) => ctx.db.get(saved.foodId)))
      ?.identityKey
    if (!identityKey) throw new Error('Expected an identity key.')
    expect(await activeSavedFoodsWithKey(t, identityKey)).toHaveLength(1)
  })

  // Invariant: retrying a save with the same operationKey and input writes nothing.
  it('a retried log_meal after reconnecting does not log the meal twice', async () => {
    const t = await setup()
    const personId = await insertPerson(t)
    const write = {
      operationKey: 'lunch-2026-11-10',
      input: {
        personId,
        eatenOn: '2026-11-10',
        items: [
          {
            sourceType: 'fixedCalories' as const,
            name: 'Sandwich',
            calories: 400,
            macros: { proteinG: 20, carbsG: 40, fatG: 15 },
          },
        ],
      },
    }
    const first = await t.mutation(internal.mcpOperations.logMeal, {
      ...write,
      user: mcpUser('connection-before-reconnect'),
    })
    // Reconnecting the assistant gives the same account a new connectionId.
    const retry = await t.mutation(internal.mcpOperations.logMeal, {
      ...write,
      user: mcpUser('connection-after-reconnect'),
    })
    const meals = await t.run((ctx) => ctx.db.query('meals').collect())
    expect(meals).toHaveLength(1)
    expect(retry.mealId).toBe(first.mealId)
  })

  // Another connection's receipt in another household leaves the key free.
  it('saves a reused key from another connection in another household', async () => {
    const t = await setup()
    const ownPersonId = await insertPerson(t)
    const sandwich = (personId: Id<'people'>, name: string) => ({
      personId,
      eatenOn: '2026-11-10',
      items: [
        {
          sourceType: 'fixedCalories' as const,
          name,
          calories: 400,
          macros: { proteinG: 20, carbsG: 40, fatG: 15 },
        },
      ],
    })
    await t.mutation(internal.mcpOperations.logMeal, {
      user: mcpUser('first-assistant'),
      operationKey: 'log-1',
      input: sandwich(ownPersonId, 'Sandwich'),
    })
    const partner = asTestUserWithToken(t, 'partner|token')
    const sharedHouseholdId = await partner.mutation(
      api.households.ensurePersonal,
      {},
    )
    await asTestUser(t).mutation(api.households.acceptInvitation, {
      token: await partner.mutation(api.households.invite, {
        householdId: sharedHouseholdId,
      }),
    })
    const sharedPersonId = await partner.mutation(api.nutrition.createPerson, {
      householdId: sharedHouseholdId,
      name: 'Sam',
      currentDailyGoalKcal: 2000,
      effectiveDate: '2026-11-01',
    })
    const saved = await t.mutation(internal.mcpOperations.logMeal, {
      householdId: sharedHouseholdId,
      user: mcpUser('second-assistant'),
      operationKey: 'log-1',
      input: sandwich(sharedPersonId, 'Soup'),
    })
    expect(saved).toMatchObject({ mealId: expect.any(String) })
  })

  // Invariant: a save of an approved preview records the nutrition the preview showed.
  // Invariant: a receipt from before receipts named a household replays only
  // in the account's original household, never one made after it left it.
  it('a legacy receipt does not replay in a replacement personal household', async () => {
    const t = await setup()
    const account = asTestUser(t)
    const householdId = await account.mutation(
      api.households.ensurePersonal,
      {},
    )
    const personId = await insertPerson(t)
    const log = {
      user: mcpUser(),
      input: {
        personId,
        eatenOn: '2026-11-02',
        items: [
          {
            sourceType: 'fixedCalories' as const,
            name: 'Dinner',
            calories: 300,
            macros: { proteinG: 15, carbsG: 30, fatG: 13 },
            nutritionProvenance: provided,
          },
        ],
      },
      operationKey: 'legacy-dinner',
    }
    await t.mutation(internal.mcpOperations.logMeal, log)
    const memberId = await t.run(async (ctx) => {
      const receipt = await ctx.db.query('mcpOperations').unique()
      await ctx.db.patch(receipt!._id, { householdId: undefined })
      const member = await ctx.db.query('householdMembers').unique()
      return member!._id
    })
    // Another admin takes over, then removes the creator.
    const partner = asTestUserWithToken(t, 'https://clerk.example|partner')
    await acceptPrivacyNotice(t, 'https://clerk.example|partner')
    await partner.mutation(api.households.acceptInvitation, {
      token: await account.mutation(api.households.invite, { householdId }),
    })
    const partnerRow = (
      await account.query(api.households.members, { householdId })
    ).find((row) => !row.isYou)!
    await account.mutation(api.households.updateMember, {
      householdId,
      memberId: partnerRow._id,
      role: 'admin',
    })
    await partner.mutation(api.households.updateMember, {
      householdId,
      memberId,
      role: 'remove',
    })
    expect(await account.mutation(api.households.ensurePersonal, {})).not.toBe(
      householdId,
    )
    await expect(
      t.mutation(internal.mcpOperations.logMeal, log),
    ).rejects.toThrow('belongs to a different household')
  })

  it('set_food_macros between preview and save cannot change the saved meal macros', async () => {
    const t = await setup()
    const personId = await insertPerson(t)
    const ingredientId = await insertIngredient(t, {
      name: 'Greek yogurt',
      kcalPer100: 100,
      macros: {
        proteinG: 10,
        carbsG: 4,
        fatG: 5,
        nutritionProvenance: provided,
      },
    })
    const preview = await t.mutation(internal.mcpOperations.previewMeal, {
      user: mcpUser(),
      input: {
        personId,
        eatenOn: '2026-11-10',
        items: [
          {
            sourceType: 'ingredient',
            ingredientId,
            consumedWeightGrams: 200,
          },
        ],
      },
    })
    expect(preview.macros).toMatchObject({ proteinG: 20 })
    const macrosPreview = await t.mutation(
      internal.mcpMacros.previewFoodMacros,
      {
        user: mcpUser(),
        input: {
          kind: 'ingredient',
          foodId: ingredientId,
          proteinG: 3,
          carbsG: 15,
          fatG: 1,
          nutritionProvenance: provided,
        },
      },
    )
    await t.mutation(internal.mcpMacros.setFoodMacros, {
      user: mcpUser(),
      input: macrosPreview.input,
    })
    // The food changed since the preview, so the save asks for a new one.
    await expect(
      t.mutation(internal.mcpOperations.logMeal, {
        user: mcpUser(),
        operationKey: 'log',
        input: preview.input,
      }),
    ).rejects.toThrow()
  })

  // Invariant: a save of an approved preview records the nutrition the preview showed.
  it('macros borrowed from an earlier log do not change between preview and save', async () => {
    const t = await setup()
    const personId = await insertPerson(t)
    const yogurt = (macros?: {
      proteinG: number
      carbsG: number
      fatG: number
    }) => ({
      sourceType: 'fixedCalories' as const,
      name: 'Yogurt',
      calories: 100,
      ...(macros ? { macros } : {}),
    })
    const log = (operationKey: string, items: ReturnType<typeof yogurt>[]) =>
      t.mutation(internal.mcpOperations.logMeal, {
        user: mcpUser(),
        operationKey,
        input: { personId, eatenOn: '2026-11-10', items },
      })
    await log('a', [yogurt({ proteinG: 10, carbsG: 10, fatG: 2 })])
    const preview = await t.mutation(internal.mcpOperations.previewMeal, {
      user: mcpUser(),
      input: { personId, eatenOn: '2026-11-10', items: [yogurt()] },
    })
    // The preview borrowed the earlier log's macros for the bare item.
    expect(preview.macros).toMatchObject({ proteinG: 10 })
    await log('c', [yogurt({ proteinG: 5, carbsG: 5, fatG: 5 })])
    const logged = await t.mutation(internal.mcpOperations.logMeal, {
      user: mcpUser(),
      operationKey: 'b',
      input: preview.input,
    })
    expect(await mealMacros(t, logged.mealId)).toMatchObject({
      proteinG: preview.macros?.proteinG,
    })
  })

  // Invariant: a template's ingredientIds list the catalog ingredients its items came from.
  it('editing a template without changing its foods keeps its ingredientIds', async () => {
    const t = await setup()
    const personId = await insertPerson(t)
    const ingredientId = await insertIngredient(t, {
      name: 'Oats',
      kcalPer100: 380,
      macros: {
        proteinG: 13,
        carbsG: 60,
        fatG: 7,
        nutritionProvenance: provided,
      },
    })
    const preview = await t.mutation(internal.mcpOperations.previewMeal, {
      user: mcpUser(),
      input: {
        personId,
        eatenOn: '2026-11-10',
        items: [
          { sourceType: 'ingredient', ingredientId, consumedWeightGrams: 60 },
        ],
      },
    })
    const { mealId } = await t.mutation(internal.mcpOperations.logMeal, {
      user: mcpUser(),
      operationKey: 'log',
      input: preview.input,
    })
    const { templateId } = await t.mutation(
      internal.mcpFoodReuse.manageMealTemplate,
      {
        user: mcpUser(),
        operationKey: 'save-template',
        input: { action: 'save', mealId, name: 'Breakfast' },
      },
    )
    const saved = await t.run((ctx) => ctx.db.get(templateId))
    if (!saved) throw new Error('Expected a template.')
    expect(saved.ingredientIds).toEqual([ingredientId])
    await t.mutation(internal.mcpFoodReuse.manageMealTemplate, {
      user: mcpUser(),
      operationKey: 'rename-template',
      input: {
        action: 'edit',
        templateId,
        expectedEditRevision: saved.editRevision,
        name: 'Oat breakfast',
        items: saved.items,
      },
    })
    const edited = await t.run((ctx) => ctx.db.get(templateId))
    expect(edited?.items).toEqual(saved.items)
    expect(edited?.ingredientIds).toEqual([ingredientId])
  })
})
