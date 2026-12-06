// @vitest-environment edge-runtime
//
// Implicit invariants of people, goal history and the energy math that once
// had counterexamples, kept as regression tests.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import rateLimiterTest from '@convex-dev/rate-limiter/test'

import { api, internal } from './_generated/api'
import {
  acceptPrivacyNotice,
  asTestUser,
  createConvexTest,
  readEditRevision,
  TEST_TOKEN_IDENTIFIER,
} from '../src/tests/convex-test-utils'
import { buildCheckIn, formulaMaintenance, shiftDay } from './lib/energy'

const TODAY = '2026-12-05'

describe('goal history invariants', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(`${TODAY}T12:00:00Z`))
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllEnvs()
  })

  async function setup(effectiveDate: string) {
    const t = createConvexTest()
    rateLimiterTest.register(t)
    const user = asTestUser(t)
    const personId = await user.mutation(api.nutrition.createPerson, {
      name: 'Alex',
      currentDailyGoalKcal: 2000,
      effectiveDate,
    })
    const goalOn = async (eatenOn: string) =>
      (await user.query(api.meals.getDayNutrition, { personId, eatenOn }))
        .goalKcal
    const logMeal = (eatenOn: string) =>
      user.mutation(api.nutrition.createMeal, {
        personId,
        eatenOn,
        items: [{ sourceType: 'fixedCalories', name: 'Toast', calories: 300 }],
      })
    return { t, user, personId, goalOn, logMeal }
  }

  // Invariant: editing a goal never changes the goal shown for a past day.
  // Days before the first history row keep that first goal.
  it('keeps the goal of a backdated meal before the first goal row', async () => {
    const { t, user, personId, goalOn, logMeal } = await setup(TODAY)
    await logMeal('2026-12-01')
    expect(await goalOn('2026-12-01')).toBe(2000)
    await user.mutation(api.nutrition.updatePersonGoal, {
      personId,
      expectedEditRevision: await readEditRevision(t, personId),
      goalKcal: 2500,
      effectiveDate: TODAY,
    })
    expect(await goalOn('2026-12-01')).toBe(2000)
  })

  // Same invariant on History: a range that ends before the first goal row
  // still gets that row, not the current goal.
  it('gives History the first goal for a range before it', async () => {
    const { t, user, personId } = await setup(TODAY)
    await user.mutation(api.nutrition.updatePersonGoal, {
      personId,
      expectedEditRevision: await readEditRevision(t, personId),
      goalKcal: 2500,
      effectiveDate: TODAY,
    })
    const goals = await user.query(api.history.goalsForRange, {
      personId,
      startDate: '2026-11-01',
      endDate: '2026-11-30',
    })
    expect(goals.map((goal) => goal.goalKcal)).toEqual([2000])
  })

  // Invariant: editing a goal never changes the goal shown for a past day.
  // The public mutations accept only today as effectiveDate.
  it('rejects a goal change dated before today in the app mutation', async () => {
    const { t, user, personId, goalOn, logMeal } = await setup('2026-11-01')
    await logMeal('2026-11-15')
    expect(await goalOn('2026-11-15')).toBe(2000)
    await user
      .mutation(api.nutrition.updatePersonGoal, {
        personId,
        expectedEditRevision: await readEditRevision(t, personId),
        goalKcal: 2500,
        effectiveDate: '2026-11-10',
      })
      .catch(() => undefined)
    expect(await goalOn('2026-11-15')).toBe(2000)
  })

  // Invariant: people.currentDailyGoalKcal equals the goal in force today
  // (the latest history row on or before today), so a far future-dated row
  // is refused.
  it('keeps the cached goal equal to the goal in force today', async () => {
    const { t, user, personId, goalOn } = await setup(TODAY)
    await user
      .mutation(api.nutrition.updatePersonGoal, {
        personId,
        expectedEditRevision: await readEditRevision(t, personId),
        goalKcal: 2500,
        effectiveDate: '2026-12-20',
      })
      .catch(() => undefined)
    const person = await t.run((ctx) => ctx.db.get(personId))
    expect(person?.currentDailyGoalKcal).toBe(await goalOn(TODAY))
  })

  // Same invariant from the first goal: later changes start no earlier than
  // it, so a future first goal would hide them until its date.
  it('refuses a first goal dated after today everywhere', async () => {
    // Already tomorrow from UTC+12; the day after is no one's today.
    const { personId } = await setup(shiftDay(TODAY, 1))
    expect(personId).toBeDefined()
    await expect(setup(shiftDay(TODAY, 2))).rejects.toThrow(
      'Effective date can’t be after today.',
    )
  })

  // Invariant: an assistant's goal change never rewrites a past day
  // ("earlier days keep the goal they had"), even without a saved time zone.
  it('keeps yesterday’s goal when an assistant without a saved time zone sets a goal', async () => {
    const { t, personId, goalOn, logMeal } = await setup('2026-12-01')
    const yesterday = shiftDay(TODAY, -1)
    await logMeal(yesterday)
    expect(await goalOn(yesterday)).toBe(2000)
    vi.stubEnv('MCP_CONSENT_URL', 'https://app.example.test/connect')
    vi.stubEnv('CONVEX_SITE_URL', 'https://mcp.example.test')
    await acceptPrivacyNotice(t)
    await t
      .mutation(internal.mcpGoals.setGoal, {
        user: {
          userId: TEST_TOKEN_IDENTIFIER,
          scopes: ['nutrition:read', 'meals:write'],
          connectionId: 'test-connection',
        },
        input: {
          personId,
          expectedEditRevision: await readEditRevision(t, personId),
          effectiveDate: yesterday,
          goalKcal: 2500,
        },
      })
      .catch(() => undefined)
    expect(await goalOn(yesterday)).toBe(2000)
  })

  // Invariant: the newest goal change is the current goal, even when an
  // earlier change was dated a day later in another time zone, and earlier
  // days keep their goals.
  it('keeps the newest goal change current when an earlier one is dated later', async () => {
    vi.setSystemTime(new Date(`${TODAY}T22:30:00Z`))
    const { t, user, personId, goalOn } = await setup(TODAY)
    const tomorrow = shiftDay(TODAY, 1)
    const change = async (goalKcal: number, effectiveDate: string) =>
      user.mutation(api.nutrition.updatePersonGoal, {
        personId,
        expectedEditRevision: await readEditRevision(t, personId),
        goalKcal,
        effectiveDate,
      })
    // Already tomorrow east of UTC+1:30.
    await change(1800, tomorrow)
    await change(2100, TODAY)
    const person = await t.run((ctx) => ctx.db.get(personId))
    expect(person?.currentDailyGoalKcal).toBe(2100)
    expect(await goalOn(tomorrow)).toBe(2100)
    expect(await goalOn(TODAY)).toBe(2000)
    expect(await goalOn(shiftDay(TODAY, -1))).toBe(2000)
  })

  // Invariant: a goal plan is only saved for an adult (energyPlanIssue
  // adultsOnly), whatever effectiveDate the client sends.
  it('refuses a weight-loss plan for a child whatever effectiveDate says', async () => {
    const { t, user, personId } = await setup(TODAY)
    await expect(
      user.mutation(api.nutrition.updatePerson, {
        personId,
        expectedEditRevision: await readEditRevision(t, personId),
        name: 'Alex',
        effectiveDate: '2040-01-01',
        energyProfile: {
          sex: 'female',
          birthYear: 2016,
          heightCm: 140,
          activity: 'active',
        },
        goalPlan: { direction: 'lose', percentPerWeek: 0.5 },
      }),
    ).rejects.toThrow()
    const person = await t.run((ctx) => ctx.db.get(personId))
    expect(person?.goalPlan).toBeUndefined()
  })
})

describe('energy math invariants', () => {
  // Invariant: formula maintenance is positive for every profile and weight
  // the server accepts (birth year ≥ 1900, height ≥ 100 cm, weight ≥ 1 kg).
  it('gives positive formula maintenance for accepted inputs', () => {
    const estimate = formulaMaintenance(
      { sex: 'male', birthYear: 1900, heightCm: 100, activity: 'veryActive' },
      1,
      TODAY,
    )
    expect(estimate.kcal).toBeGreaterThan(0)
  })

  // Invariant: the check-in never shows a non-positive maintenance as a
  // ready estimate. A steady 0.2 kg/day gain against 1500 kcal logged would
  // measure −40 kcal/day.
  it('never reports a non-positive maintenance', () => {
    const days = Array.from({ length: 28 }, (_, index) =>
      shiftDay(TODAY, index - 27),
    )
    const result = buildCheckIn({
      today: TODAY,
      intake: days.map((date) => ({ date, kcal: 1500 })),
      weights: days.map((date, index) => ({ date, kg: 70 + 0.2 * index })),
      latestWeightKg: 70 + 0.2 * 27,
      goalKcal: 2000,
      goalChangedOn: null,
    })
    if (result.estimate.status === 'ready')
      expect(result.estimate.maintenance.kcal).toBeGreaterThan(0)
  })
})
