// @vitest-environment edge-runtime
import { afterEach, describe, expect, it } from 'vitest'

import { api } from './_generated/api'
import { engagementStatus, itemSourceTypes } from './admin'
import { shiftDay } from './lib/energy'
import { canonical } from './mcpOperations'
import {
  acceptPrivacyNotice,
  asTestUser,
  asTestUserWithToken,
  createConvexTest,
  insertCookSession,
  insertMeal,
  insertMealItem,
  insertPerson,
  testHouseholdId,
  testUserId,
} from '../src/tests/convex-test-utils'

// Rows get real creation times, so the window ends on the real date.
const today = new Date().toISOString().slice(0, 10)
const day = (offset: number) => shiftDay(today, offset)

afterEach(() => {
  delete process.env.SUPER_ADMIN_USER_IDS
})

describe('usage dashboard access', () => {
  it('opens only for accounts listed in SUPER_ADMIN_USER_IDS', async () => {
    const t = createConvexTest()
    const admin = asTestUser(t)
    const other = asTestUserWithToken(t, 'https://example.test|other')
    expect(await admin.query(api.admin.isSuperAdmin, {})).toBe(false)

    process.env.SUPER_ADMIN_USER_IDS = ` ${await testUserId(t)} ,`
    expect(await admin.query(api.admin.isSuperAdmin, {})).toBe(true)
    expect(await other.query(api.admin.isSuperAdmin, {})).toBe(false)
    expect(await t.query(api.admin.isSuperAdmin, {})).toBe(false)
    await expect(other.query(api.admin.engagement, { today })).rejects.toThrow(
      'Not found.',
    )
    await expect(t.query(api.admin.engagement, { today })).rejects.toThrow(
      'Not found.',
    )
  })
})

describe('usage dashboard', () => {
  it('reports who logs and how, without what anyone ate', async () => {
    const t = createConvexTest()
    const admin = asTestUser(t)
    const drifter = 'https://example.test|drifter'
    const quiet = asTestUserWithToken(t, 'https://example.test|quiet')
    await quiet.query(api.admin.isSuperAdmin, {})
    await admin.query(api.admin.isSuperAdmin, {})
    const personId = await insertPerson(t)
    const adminId = await testUserId(t)
    const householdId = testHouseholdId(t)
    process.env.SUPER_ADMIN_USER_IDS = adminId

    // Logged in the app, so it is tagged and updates the day's summary.
    await admin.mutation(api.nutrition.createMeal, {
      personId,
      eatenOn: day(-1),
      items: [{ sourceType: 'fixedCalories', name: 'Soup', calories: 2000 }],
    })
    const agentMeal = await insertMeal(t, personId, {
      eatenOn: day(-2),
      source: 'agent',
    })
    await insertMealItem(t, agentMeal)
    await insertMeal(t, personId, { eatenOn: day(-2), editRevision: 1 })
    // Archiving bumps the revision too, but is not an edit.
    await insertMeal(t, personId, {
      eatenOn: day(-3),
      source: 'web',
      archived: true,
      editRevision: 1,
    })
    await insertMeal(t, personId, { eatenOn: day(-30), source: 'web' })
    await insertMeal(t, personId, { eatenOn: day(-40), source: 'web' })
    // Planned ahead: neither activity nor the last logged day.
    await insertMeal(t, personId, { eatenOn: day(3), source: 'web' })
    const drifterPerson = await insertPerson(t, { account: drifter })
    await acceptPrivacyNotice(t, drifter)
    for (const offset of [-35, -36])
      await insertMeal(t, drifterPerson, {
        account: drifter,
        eatenOn: day(offset),
        source: 'web',
      })
    await insertCookSession(t)
    // Never accepted the privacy notice: left out entirely.
    const holdout = 'https://example.test|holdout'
    const holdoutPerson = await insertPerson(t, { account: holdout })
    const holdoutMeal = await insertMeal(t, holdoutPerson, {
      account: holdout,
      eatenOn: day(-1),
      source: 'agent',
    })
    await insertMealItem(t, holdoutMeal, { account: holdout })
    await insertCookSession(t, { account: holdout })

    await t.run(async (ctx) => {
      // Their first goal, as createPerson records it.
      await ctx.db.insert('personGoalHistory', {
        ownerUserId: adminId,
        householdId,
        personId,
        effectiveDate: day(-30),
        goalKcal: 2000,
        createdAt: Date.now(),
      })
      await ctx.db.insert('personGoalHistory', {
        ownerUserId: adminId,
        householdId,
        personId,
        effectiveDate: day(-2),
        goalKcal: 2600,
        // Later than the person, so a change rather than their first goal.
        createdAt: Date.now() + 1,
      })
      for (const [offset, consumedCalories] of [
        [-3, 1500],
        [-4, 2050],
        [-5, 2500],
        // Today is not over, so it does not count yet.
        [0, 5000],
      ])
        await ctx.db.insert('dailySummaries', {
          ownerUserId: adminId,
          householdId,
          personId,
          eatenOn: day(offset),
          consumedCalories,
          mealCount: 1,
          createdAt: Date.now(),
          updatedAt: Date.now(),
        })
      // The holdout's day would land far over any goal if it were counted.
      const holdoutOwner = await ctx.db.get(holdoutPerson)
      if (holdoutOwner)
        await ctx.db.insert('dailySummaries', {
          ownerUserId: holdoutOwner.ownerUserId,
          householdId: holdoutOwner.householdId,
          personId: holdoutPerson,
          eatenOn: day(-2),
          consumedCalories: 5000,
          mealCount: 1,
          createdAt: Date.now(),
          updatedAt: Date.now(),
        })
    })

    const result = await admin.query(api.admin.engagement, { today })

    const byId = new Map(result.accounts.map((row) => [row.userId, row]))
    expect(byId.get(adminId)).toEqual({
      userId: adminId,
      // The membership name, from the sign-in's name or email when present.
      name: 'Household creator',
      joinedAt: expect.any(Number),
      households: 1,
      lastLoggedOn: day(-1),
      daysLogged: 3,
      previousDaysLogged: 2,
      meals: 4,
      webMeals: 2,
      agentMeals: 1,
      untaggedMeals: 1,
      status: 'new',
      partial: false,
    })
    expect(byId.get(await testUserId(t, drifter))).toMatchObject({
      lastLoggedOn: day(-35),
      daysLogged: 0,
      previousDaysLogged: 2,
      meals: 0,
    })
    expect(
      byId.get(await testUserId(t, 'https://example.test|quiet')),
    ).toMatchObject({ lastLoggedOn: null, daysLogged: 0, meals: 0 })
    expect(byId.has(await testUserId(t, holdout))).toBe(false)
    expect(result.awaitingConsent).toBe(1)
    expect(result.partial).toBe(false)
    expect(result.totals).toEqual({
      meals: 4,
      webMeals: 2,
      agentMeals: 1,
      untaggedMeals: 1,
      editedMeals: 1,
      archivedMeals: 1,
      // Every meal was entered today for an earlier day.
      lateMeals: 4,
      calories: { total: 2200, withoutMacros: 2200 },
      agentItems: { reused: 0, typed: 0 },
      // The holdout's batch does not count.
      features: {
        weighIns: 0,
        goals: 1,
        savedFoods: 0,
        templates: 0,
        cooking: 1,
        recipes: 0,
      },
      items: {
        ingredient: 0,
        cookedFood: 0,
        customByWeight: 1,
        fixedCalories: 1,
      },
      cookSessions: 1,
      // Day -1: 2000 of a 2600 goal. Days -3 to -5 predate it: 2000.
      goalDays: { under: 2, near: 1, over: 1 },
    })
  })

  it('shows where logging is hard: late entries, missing macros, retyped foods', async () => {
    const t = createConvexTest()
    const admin = asTestUser(t)
    await admin.query(api.admin.isSuperAdmin, {})
    const adminId = await testUserId(t)
    const householdId = testHouseholdId(t)
    const personId = await insertPerson(t)
    process.env.SUPER_ADMIN_USER_IDS = adminId
    // Twelve hours behind UTC: 06:00 UTC today is still yesterday there.
    const timeZone = 'Etc/GMT+12'
    const holdout = 'https://example.test|holdout'
    await insertPerson(t, { account: holdout })
    const holdoutId = await testUserId(t, holdout)
    await t.run(async (ctx) => {
      // The goal a new person starts with is not a goal change.
      const person = await ctx.db.get(personId)
      if (person)
        await ctx.db.insert('personGoalHistory', {
          ownerUserId: adminId,
          householdId,
          personId,
          effectiveDate: day(-1),
          goalKcal: 2000,
          createdAt: person.createdAt,
        })
      await ctx.db.insert('mcpPreferences', {
        userId: adminId,
        householdId,
        personId,
        timeZone,
        confirmationMode: 'always',
      })
      await ctx.db.insert('weightEntries', {
        ownerUserId: adminId,
        householdId,
        personId,
        measuredOn: day(-1),
        weightKg: 70,
        editRevision: 0,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      })
    })
    const onTime = await insertMeal(t, personId, {
      eatenOn: day(-1),
      createdAt: Date.parse(`${today}T06:00:00Z`),
      source: 'agent',
      totalCalories: 500,
      macros: { proteinG: 20, carbsG: 30, fatG: 10, coveredCalories: 300 },
    })
    await insertMeal(t, personId, {
      eatenOn: day(-3),
      source: 'agent',
      totalCalories: 200,
    })
    await insertMeal(t, personId, {
      eatenOn: day(-2),
      archived: true,
      totalCalories: 1000,
    })
    const receipt = (
      ownerUserId: typeof adminId,
      operation: 'meal' | 'savedFood',
      sourceTypes: Array<string>,
    ) =>
      t.run((ctx) =>
        ctx.db.insert('mcpOperations', {
          ownerUserId,
          householdId,
          connectionId: 'connection',
          operation,
          key: `${operation}:${sourceTypes.join()}`,
          input: canonical({
            personId,
            eatenOn: day(-1),
            items: sourceTypes.map((sourceType) => ({ sourceType })),
          }),
          result: {
            mealId: onTime,
            personId,
            eatenOn: day(-1),
            totalCalories: 500,
            path: '/',
          },
        }),
      )
    await receipt(adminId, 'meal', [
      'historical',
      'customByWeight',
      'savedFood',
    ])
    // Another kind of save, and an account outside the report.
    await receipt(adminId, 'savedFood', ['customByWeight'])
    await receipt(holdoutId, 'meal', ['fixedCalories'])
    // Cooking from a recipe someone else wrote is still using recipes.
    const sessionId = await insertCookSession(t)
    await t.run(async (ctx) => {
      const recipeId = await ctx.db.insert('recipes', {
        ownerUserId: holdoutId,
        householdId,
        name: 'Stew',
        archived: false,
        latestVersionNumber: 1,
        createdAt: Date.now(),
      })
      const recipeVersionId = await ctx.db.insert('recipeVersions', {
        ownerUserId: holdoutId,
        householdId,
        recipeId,
        versionNumber: 1,
        name: 'Stew',
        createdAt: Date.now(),
      })
      await ctx.db.insert('cookedFoods', {
        ownerUserId: adminId,
        householdId,
        cookSessionId: sessionId,
        name: 'Stew',
        recipeId,
        recipeVersionId,
        finishedWeightGrams: 1000,
        totalRawWeightGrams: 1100,
        totalCalories: 1200,
        kcalPer100: 120,
        archived: false,
        createdAt: Date.now(),
      })
    })

    const { totals } = await admin.query(api.admin.engagement, { today })
    expect(totals).toMatchObject({
      meals: 3,
      archivedMeals: 1,
      lateMeals: 2,
      calories: { total: 700, withoutMacros: 400 },
      agentItems: { reused: 2, typed: 1 },
      // The assistant logged a saved food; no new one was saved.
      features: {
        weighIns: 1,
        goals: 0,
        savedFoods: 1,
        cooking: 1,
        recipes: 1,
      },
    })
  })

  it('reads the newest meals first and says when an account was cut short', async () => {
    const t = createConvexTest()
    const admin = asTestUser(t)
    await admin.query(api.admin.isSuperAdmin, {})
    const userId = await testUserId(t)
    const householdId = testHouseholdId(t)
    const personId = await insertPerson(t)
    process.env.SUPER_ADMIN_USER_IDS = userId
    // 280 meals in the last 28 days and 336 before: more than the 500 read.
    // Reading oldest first would miss the last ten days.
    await t.run(async (ctx) => {
      for (let offset = 0; offset < 56; offset += 1)
        for (let index = 0; index < (offset < 28 ? 10 : 12); index += 1)
          await ctx.db.insert('meals', {
            ownerUserId: userId,
            householdId,
            personId,
            eatenOn: day(-offset),
            archived: false,
            totalCalories: 100,
            itemCount: 1,
            createdAt: Date.now(),
            source: 'web',
          })
    })
    const result = await admin.query(api.admin.engagement, { today })
    expect(result.partial).toBe(true)
    expect(result.accounts[0]).toMatchObject({
      daysLogged: 28,
      meals: 280,
      status: 'new',
      partial: true,
    })
  })

  it('reads the newest accounts first', async () => {
    const t = createConvexTest()
    await t.run(async (ctx) => {
      for (let index = 0; index < 200; index += 1)
        await ctx.db.insert('users', {
          tokenIdentifier: `https://example.test|early-${index}`,
        })
    })
    const admin = asTestUser(t)
    await admin.query(api.admin.isSuperAdmin, {})
    await acceptPrivacyNotice(t)
    process.env.SUPER_ADMIN_USER_IDS = await testUserId(t)
    const result = await admin.query(api.admin.engagement, { today })
    expect(result.accounts).toHaveLength(1)
    expect(result.partial).toBe(true)
  })

  it('counts days before the first goal against that goal, not the current one', async () => {
    const t = createConvexTest()
    const admin = asTestUser(t)
    await admin.query(api.admin.isSuperAdmin, {})
    const adminId = await testUserId(t)
    const householdId = testHouseholdId(t)
    const personId = await insertPerson(t)
    process.env.SUPER_ADMIN_USER_IDS = adminId
    await t.run(async (ctx) => {
      // Created today with 2000, then changed to 2600 the same day.
      for (const goalKcal of [2000, 2600])
        await ctx.db.insert('personGoalHistory', {
          ownerUserId: adminId,
          householdId,
          personId,
          effectiveDate: today,
          goalKcal,
          createdAt: Date.now(),
        })
      await ctx.db.patch(personId, { currentDailyGoalKcal: 2600 })
      await ctx.db.insert('dailySummaries', {
        ownerUserId: adminId,
        householdId,
        personId,
        eatenOn: day(-1),
        consumedCalories: 2000,
        mealCount: 1,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      })
    })
    const result = await admin.query(api.admin.engagement, { today })
    expect(result.totals.goalDays).toEqual({ under: 0, near: 1, over: 0 })
  })

  it('rejects a malformed date', async () => {
    const t = createConvexTest()
    const admin = asTestUser(t)
    await admin.query(api.admin.isSuperAdmin, {})
    process.env.SUPER_ADMIN_USER_IDS = await testUserId(t)
    await expect(
      admin.query(api.admin.engagement, { today: 'yesterday' }),
    ).rejects.toThrow('Today must be in YYYY-MM-DD format.')
  })
})

describe('agent item counts', () => {
  it('reads source types and skips anything unreadable', () => {
    expect(
      itemSourceTypes(
        canonical({
          items: [{ sourceType: 'savedFood' }, null, { name: 'no source' }],
        }),
      ),
    ).toEqual(['savedFood'])
    expect(itemSourceTypes('not json')).toEqual([])
    expect(itemSourceTypes(canonical({ items: 'none' }))).toEqual([])
  })
})

describe('engagement status', () => {
  const base = {
    today: '2026-11-09',
    joinedOn: '2026-08-01',
    lastLoggedOn: '2026-11-08',
    daysLogged: 20,
    previousDaysLogged: 20,
  }
  it.each([
    ['active', {}],
    ['new', { joinedOn: '2026-11-01' }],
    ['new', { joinedOn: '2026-11-01', lastLoggedOn: null, daysLogged: 0 }],
    [
      'neverStarted',
      { lastLoggedOn: null, daysLogged: 0, previousDaysLogged: 0 },
    ],
    ['lapsed', { lastLoggedOn: '2026-10-01', daysLogged: 0 }],
    // Logged yesterday, but the read budget ran out before this account.
    ['active', { daysLogged: 0, previousDaysLogged: 0 }],
    ['slipping', { lastLoggedOn: '2026-11-02', daysLogged: 12 }],
    ['active', { lastLoggedOn: '2026-11-03' }],
    ['slipping', { daysLogged: 8, previousDaysLogged: 16 }],
    // Too little history to call a halving a drop.
    ['active', { daysLogged: 3, previousDaysLogged: 6 }],
  ] as const)('%s for %o', (status, change) => {
    expect(engagementStatus({ ...base, ...change })).toBe(status)
  })
})
