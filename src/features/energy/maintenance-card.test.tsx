import '@/testing/resize-observer'
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react'
import type { FunctionReturnType } from 'convex/server'
import { getFunctionName } from 'convex/server'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { api } from '../../../convex/_generated/api'
import type { Id } from '../../../convex/_generated/dataModel'
import { MaintenanceCard } from './maintenance-card'

type CheckIn = FunctionReturnType<typeof api.energy.checkIn>

const { mutate, checkIn } = vi.hoisted(() => ({
  mutate: vi.fn<(name: string, args: unknown) => Promise<null>>(() =>
    Promise.resolve(null),
  ),
  checkIn: { current: undefined as unknown },
}))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
vi.mock('@/features/households/convex-hooks', () => ({
  useQuery: () => checkIn.current,
  useMutation:
    (reference: Parameters<typeof getFunctionName>[0]) => (args: unknown) =>
      mutate(getFunctionName(reference), args),
}))

const alex = {
  _id: 'person-alex' as Id<'people'>,
  _creationTime: 1,
  name: 'Alex',
  currentDailyGoalKcal: 2000,
  archived: false,
  editRevision: 4,
  createdAt: 1,
  energyProfile: {
    sex: 'female',
    birthYear: 1988,
    heightCm: 170,
    activity: 'lowActive',
  },
  goalPlan: { direction: 'lose', percentPerWeek: 0.5 },
  linkedAccount: 'you',
} as const

const ready = {
  latestWeightKg: 82.4,
  formula: { kcal: 2431.7, uncertaintyKcal: 246 },
  estimate: {
    status: 'ready',
    loggedDays: 22,
    weighIns: 20,
    weighInSpanDays: 27,
    incompleteDays: [{ date: '2026-10-22', kcal: 237 }],
    averageIntakeKcal: 1984.4,
    trendKgPerWeek: -0.16,
    trendWeightKg: 82.5,
    measuredKcal: 2160,
    maintenance: { kcal: 2183, uncertaintyKcal: 160 },
  },
  history: [
    { date: '2026-10-18', kcal: 2250, uncertaintyKcal: 190 },
    { date: '2026-11-08', kcal: 2183, uncertaintyKcal: 160 },
  ],
  suggestion: {
    goalKcal: 1850,
    limit: 'step',
    planGoalKcal: 1730,
    kgPerWeek: -0.412,
    adjustmentKcal: -450,
    heldAtMinimum: false,
    paceAtMinimum: null,
    targetReached: false,
    belowHealthyWeight: false,
  },
} satisfies CheckIn

function show(person: Parameters<typeof MaintenanceCard>[0]['person'] = alex) {
  const onOpenCalculator = vi.fn()
  render(
    <MaintenanceCard
      person={person}
      today="2026-11-08"
      onOpenCalculator={onOpenCalculator}
    />,
  )
  return onOpenCalculator
}

function openDetails() {
  fireEvent.click(
    screen.getByRole('button', {
      name: /^Estimate from your logs Maintenance ≈/,
    }),
  )
  return screen.getByRole('dialog', { name: 'Estimate from your logs' })
}

describe('MaintenanceCard', () => {
  afterEach(() => {
    cleanup()
    mutate.mockClear()
  })

  it("doesn't retire your maintenance hint with someone else's estimate", () => {
    checkIn.current = ready
    show({ ...alex, linkedAccount: 'other' })
    expect(screen.getByRole('button', { name: 'Update goal' })).toBeTruthy()
    expect(mutate).not.toHaveBeenCalled()
  })

  it('leads with the suggestion and keeps the working behind a tap', () => {
    checkIn.current = ready
    const onOpenCalculator = show()
    // "2000 → 1850 kcal a day"; the arrow is an icon, and screen readers
    // hear "Now 2000, 1850 kcal a day".
    expect(
      screen.getByRole('heading', { name: 'Suggested goal' }).nextSibling
        ?.textContent,
    ).toBe('Now 2000, 20001850 kcal a day')
    expect(
      screen.getByText('A step towards 1730, at most 150 kcal at a time.'),
    ).toBeTruthy()
    expect(screen.getByText(/Water changes and missed food/)).toBeTruthy()
    expect(screen.queryByText(/Likely 2020–2340/)).toBeNull()
    expect(screen.queryByRole('button', { name: 'Edit plan' })).toBeNull()

    const sheet = openDetails()
    expect(
      within(sheet).getByText('Likely 2020–2340: a fair estimate.'),
    ).toBeTruthy()
    expect(within(sheet).getByText('−0.16')).toBeTruthy()
    expect(
      within(sheet).getByText(
        /Skipped as incomplete: Oct 22 \(only 237 kcal logged\)\./,
      ),
    ).toBeTruthy()
    expect(
      within(sheet).getByText(
        '2180 − 450 kcal to lose 0.5% a week (0.41 kg); the trend is slower than planned.',
      ),
    ).toBeTruthy()
    // The sheet ends on the same decision as the card.
    expect(
      within(sheet).getByRole('button', { name: 'Update goal' }),
    ).toBeTruthy()
    fireEvent.click(within(sheet).getByRole('button', { name: 'Edit plan' }))
    expect(onOpenCalculator).toHaveBeenCalled()
  })

  it('updates the goal only when asked', () => {
    checkIn.current = ready
    show()
    // Seeing the measured maintenance retires Today's hint; the goal waits.
    expect(mutate.mock.calls).toEqual([
      ['hints:setSeen', { hint: 'maintenance' }],
    ])

    fireEvent.click(screen.getByRole('button', { name: 'Update goal' }))
    expect(mutate).toHaveBeenCalledWith('nutrition:updatePersonGoal', {
      personId: alex._id,
      expectedEditRevision: 4,
      goalKcal: 1850,
      effectiveDate: '2026-11-08',
      reason: 'Check-in: maintenance ≈ 2180 kcal',
    })
  })

  it('ends the plan when the target is reached, even near the current goal', () => {
    checkIn.current = {
      ...ready,
      suggestion: {
        ...ready.suggestion,
        goalKcal: 2020,
        limit: null,
        planGoalKcal: 2020,
        kgPerWeek: 0,
        adjustmentKcal: 0,
        targetReached: true,
      },
    }
    show({ ...alex, goalPlan: { ...alex.goalPlan, targetWeightKg: 83 } })
    expect(
      screen.getByText(/Alex reached 83 kg, so this keeps weight steady\./),
    ).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Update goal' }))
    expect(mutate).toHaveBeenCalledWith(
      'nutrition:updatePerson',
      expect.objectContaining({
        goalKcal: 2020,
        name: 'Alex',
        goalPlan: { direction: 'maintain' },
      }),
    )
  })

  it('ends a loss plan below a healthy weight', () => {
    checkIn.current = {
      ...ready,
      suggestion: {
        ...ready.suggestion,
        goalKcal: 2180,
        limit: null,
        planGoalKcal: 2180,
        kgPerWeek: 0,
        adjustmentKcal: 0,
        belowHealthyWeight: true,
      },
    }
    show()
    expect(
      screen.getByText(
        /Alex is below a healthy weight for their height, so this keeps weight steady\./,
      ),
    ).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Update goal' }))
    expect(mutate).toHaveBeenCalledWith(
      'nutrition:updatePerson',
      expect.objectContaining({ goalPlan: { direction: 'maintain' } }),
    )
  })

  it('calls a goal within 50 kcal of the suggestion on track', () => {
    checkIn.current = {
      ...ready,
      suggestion: {
        ...ready.suggestion,
        goalKcal: 1980,
        limit: null,
        planGoalKcal: 1980,
      },
    }
    show()
    expect(screen.getByText('On track')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Update goal' })).toBeNull()
  })

  it('suggests nothing from a rough estimate, in the card or its details', () => {
    checkIn.current = {
      ...ready,
      formula: { kcal: 3100, uncertaintyKcal: 339 },
      estimate: {
        ...ready.estimate,
        measuredKcal: 2204,
        maintenance: { kcal: 2500, uncertaintyKcal: 450 },
      },
      suggestion: {
        ...ready.suggestion,
        goalKcal: 2000,
        limit: 'rough',
        planGoalKcal: 1500,
        heldAtMinimum: true,
      },
    }
    show()
    expect(screen.getByText('Keep 2000 kcal a day for now')).toBeTruthy()
    const sheet = openDetails()
    expect(
      within(sheet).getByText(
        'Likely 2050–2950: a rough estimate. The logs alone point to 2200, the formula to 3100.',
      ),
    ).toBeTruthy()
    expect(
      within(sheet).getByText('The estimate is too rough to change it.'),
    ).toBeTruthy()
    expect(
      within(sheet).getByRole('button', { name: 'Edit plan' }),
    ).toBeTruthy()
    expect(screen.queryByText('Suggested goal')).toBeNull()
    expect(screen.queryByText('Update goal')).toBeNull()
    expect(screen.queryByText(/1500/)).toBeNull()
  })

  it('keeps a goal that changed recently', () => {
    checkIn.current = {
      ...ready,
      suggestion: {
        ...ready.suggestion,
        goalKcal: 2000,
        limit: 'recentChange',
      },
    }
    show()
    expect(
      screen.getByText(/^It changed less than two weeks ago\./),
    ).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Update goal' })).toBeNull()
  })

  it("explains the plan's full cut and the real pace at the minimum", () => {
    checkIn.current = {
      ...ready,
      estimate: {
        ...ready.estimate,
        maintenance: { kcal: 2200, uncertaintyKcal: 160 },
      },
      suggestion: {
        ...ready.suggestion,
        goalKcal: 1500,
        limit: null,
        planGoalKcal: 1500,
        kgPerWeek: -0.9,
        adjustmentKcal: -990,
        heldAtMinimum: true,
        paceAtMinimum: { percentPerWeek: 0.7, fittingPercentPerWeek: 0.5 },
      },
    }
    show({
      ...alex,
      currentDailyGoalKcal: 1600,
      energyProfile: { ...alex.energyProfile, sex: 'male' },
      goalPlan: { direction: 'lose', percentPerWeek: 1 },
    })
    const sheet = openDetails()
    expect(
      within(sheet).getByText(
        /^2200 − 990 kcal to lose 1% a week \(0\.90 kg\)/,
      ),
    ).toBeTruthy()
    expect(
      within(sheet).getByText(
        'At the 1500 kcal minimum, the pace is about 0.7% a week, not 1%. A 0.5% plan fits better.',
      ),
    ).toBeTruthy()
  })

  it('shows progress while learning and keeps the plan editable', () => {
    checkIn.current = {
      latestWeightKg: null,
      formula: null,
      estimate: {
        status: 'learning',
        loggedDays: 7,
        weighIns: 0,
        weighInSpanDays: 0,
        incompleteDays: [],
      },
      history: [],
      suggestion: null,
    } satisfies CheckIn
    const onOpenCalculator = show()
    expect(
      screen.getByRole('progressbar', { name: 'Logged days' }),
    ).toHaveProperty('ariaValueNow', '7')
    expect(screen.getByText('0 of 6')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Edit plan' }))
    expect(onOpenCalculator).toHaveBeenCalled()
    // Still learning, so Today's maintenance hint stays unseen.
    expect(mutate).not.toHaveBeenCalled()
    cleanup()

    show({ ...alex, energyProfile: undefined, goalPlan: undefined })
    expect(
      screen.getByText(
        'Add height and activity for a starting estimate and a suggested goal.',
      ),
    ).toBeTruthy()
    expect(
      screen.getByRole('button', { name: 'Find a daily goal' }),
    ).toBeTruthy()
  })
})
