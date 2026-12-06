import { vMcpUser } from '@convex-dev/mcp'
import { v, type Infer } from 'convex/values'
import type { Doc } from './_generated/dataModel'
import { internalMutation, type MutationCtx } from './_generated/server'
import { readCheckInData } from './energy'
import { assertOwnedOrThrow, type AuthenticatedOwner } from './lib/auth'
import { assertCanChangeGoal } from './lib/personPrivacy'
import { normalizeMacroGoals } from './lib/macros'
import {
  ageInYearOf,
  buildCheckIn,
  calculatorReason,
  closeness,
  energyPlanProblem,
  formulaMaintenance,
  GOAL_SETTLE_DAYS,
  goalForPlan,
  keepsGoal,
  MAX_GOAL_STEP_KCAL,
  MIN_ADULT_AGE,
  MIN_GOAL_KCAL,
  MIN_LOGGED_DAYS,
  MIN_WEIGH_INS,
  roundKcal,
  weeksToTarget,
  type Estimate,
  type GoalPlan,
  type SuggestionLimit,
} from './lib/energy'
import {
  DomainError,
  isTodaySomewhere,
  MAX_DESCRIPTION_LENGTH,
  normalizeOptionalText,
  normalizeRequiredDate,
} from './lib/validation'
import {
  domainResult,
  getPreferences,
  localCalendarDate,
  requireMcpOwner,
} from './mcpContext'
import { appUrl, canonical, limiter } from './mcpOperations'
import {
  goalChangeInput,
  goalChangePreview,
  goalChangeResult,
  goalStatusResult,
} from './mcpValidators'
import {
  assertExpectedEditRevision,
  goalStartDate,
  updatePersonForOwner,
} from './nutrition'

const GOAL_HISTORY_ROWS = 10
const STATED_REASON = 'Set through an AI assistant'

/**
 * Goals apply from today, so earlier days keep the goal they had. "Today" is
 * the local date in the saved time zone, otherwise the one a change gives. A
 * change must have one, because otherwise any date within a day of UTC would
 * pass and could rewrite yesterday's goal. A read without one accepts any
 * date within a day of the UTC date, which covers every time zone.
 */
async function requireToday(
  ctx: MutationCtx,
  owner: AuthenticatedOwner,
  date: string,
  field: string,
  change?: { timeZone: string | undefined },
) {
  const day = normalizeRequiredDate(date, field)
  const now = Date.now()
  const preferences = await getPreferences(ctx, owner.userId)
  // get_logging_context uses the saved zone only for its own household.
  const saved =
    preferences?.householdId === owner.householdId
      ? preferences.timeZone
      : undefined
  // The saved zone wins, so a caller can't pick a zone where it's yesterday.
  const timeZone = saved ?? change?.timeZone
  if (timeZone) {
    // Named, so a caller who passed another zone can correct the date.
    const today = localCalendarDate(timeZone, now)
    if (day !== today)
      throw new DomainError(
        `${field} must be today, ${today} in the ${saved ? 'saved ' : ''}time zone ${timeZone}. Goal changes apply from today and earlier days keep their goals.`,
      )
    return day
  }
  if (change)
    throw new DomainError(
      'Give timeZone, the user’s IANA time zone such as Europe/Budapest: no time zone is saved, and a goal change applies from the user’s today.',
    )
  if (!isTodaySomewhere(day, now))
    throw new DomainError(
      `${field} must be today. Use localDate from get_logging_context: goal changes apply from today and earlier days keep their goals.`,
    )
  return day
}

const round2 = (value: number) => Math.round(value * 100) / 100

function goalState(person: Doc<'people'>) {
  return {
    goalKcal: person.currentDailyGoalKcal,
    energyProfile: person.energyProfile,
    goalPlan: person.goalPlan,
    macroGoals: person.macroGoals,
  }
}

/** The macro goals a change leaves: omitted keeps them, null clears them. */
function nextMacroGoals(
  person: Doc<'people'>,
  input: Infer<typeof goalChangeInput>,
) {
  if (input.macroGoals === undefined) return person.macroGoals
  return input.macroGoals === null
    ? undefined
    : normalizeMacroGoals(input.macroGoals)
}

function weightPath(owner: AuthenticatedOwner, person: Doc<'people'>) {
  const path = `/weight?householdId=${owner.householdId}&personId=${person._id}`
  return { path, url: appUrl(path) }
}

function requireActivePerson(
  person: Doc<'people'> | null,
  owner: AuthenticatedOwner,
) {
  const owned = assertOwnedOrThrow(person, owner, 'Person not found.')
  if (owned.archived)
    throw new DomainError(
      'Person is archived. Restore them in the app before changing their goal.',
    )
  return owned
}

/** What a check-in's limit means for the goal it gives. */
function limitWarning(limit: SuggestionLimit, planGoalKcal: number) {
  switch (limit) {
    case 'rough':
      return 'The check-in is a rough estimate, so the current goal stays. Water changes and missed food can shift it by a few hundred kcal. Give goalKcal only for a goal the user states.'
    case 'recentChange':
      return `The goal changed less than ${GOAL_SETTLE_DAYS} days ago, so it stays for now. Give goalKcal only for a goal the user states.`
    case 'step':
      return `A check-in moves the goal at most ${MAX_GOAL_STEP_KCAL} kcal, so this is a step towards ${planGoalKcal} kcal.`
    case 'minimum':
      return 'The current goal is below the minimum, so this only raises it to the minimum.'
  }
}

function rangeOf(estimate: Estimate) {
  return {
    low: roundKcal(estimate.kcal - estimate.uncertaintyKcal),
    high: roundKcal(estimate.kcal + estimate.uncertaintyKcal),
  }
}

export const getGoal = internalMutation({
  args: {
    user: vMcpUser(),
    householdId: v.optional(v.id('households')),
    personId: v.id('people'),
    localDate: v.string(),
  },
  returns: goalStatusResult,
  handler: (ctx, args) =>
    domainResult(async () => {
      const owner = await requireMcpOwner(
        ctx,
        args.user,
        'nutrition:read',
        args.householdId,
      )
      const person = assertOwnedOrThrow(
        await ctx.db.get(args.personId),
        owner,
        'Person not found.',
      )
      const today = await requireToday(ctx, owner, args.localDate, 'Local date')
      const checkIn = buildCheckIn({
        today,
        ...(await readCheckInData(ctx, owner, person, today)),
        profile: person.energyProfile,
        plan: person.goalPlan,
      })
      const history = await ctx.db
        .query('personGoalHistory')
        .withIndex('by_householdId_and_personId_and_effectiveDate', (q) =>
          q.eq('householdId', owner.householdId).eq('personId', person._id),
        )
        .order('desc')
        .take(GOAL_HISTORY_ROWS)
      const { estimate, suggestion, formula } = checkIn
      return {
        householdId: owner.householdId,
        personId: person._id,
        person: person.name,
        editRevision: person.editRevision ?? 0,
        currentGoalKcal: person.currentDailyGoalKcal,
        energyProfile: person.energyProfile,
        goalPlan: person.goalPlan,
        macroGoals: person.macroGoals,
        history: history.map((entry) => ({
          effectiveDate: entry.effectiveDate,
          goalKcal: entry.goalKcal,
          reason: entry.reason,
        })),
        checkIn: {
          status: estimate.status,
          loggedDays: estimate.loggedDays,
          requiredLoggedDays: MIN_LOGGED_DAYS,
          weighIns: estimate.weighIns,
          requiredWeighIns: MIN_WEIGH_INS,
          skippedIncompleteDays: estimate.incompleteDays.map((day) => ({
            date: day.date,
            kcal: Math.round(day.kcal),
          })),
          formulaKcal: formula ? roundKcal(formula.kcal) : undefined,
          ...(estimate.status === 'ready'
            ? {
                maintenanceKcal: roundKcal(estimate.maintenance.kcal),
                likelyRangeKcal: rangeOf(estimate.maintenance),
                confidence: closeness(estimate.maintenance.uncertaintyKcal),
                averageLoggedKcal: Math.round(estimate.averageIntakeKcal),
                weightTrendKgPerWeek: round2(estimate.trendKgPerWeek),
              }
            : {}),
          // Left out when the check-in keeps the current goal.
          suggestion:
            suggestion && !keepsGoal(suggestion.limit)
              ? {
                  goalKcal: suggestion.goalKcal,
                  plannedKgPerWeek: round2(suggestion.kgPerWeek),
                  heldAtMinimum: suggestion.heldAtMinimum,
                  targetReached: suggestion.targetReached,
                  belowHealthyWeight: suggestion.belowHealthyWeight,
                }
              : undefined,
        },
        ...weightPath(owner, person),
      }
    }),
})

/**
 * Resolves a goal change: a goal the user states, or one calculated for the
 * plan from the check-in when it is ready, within its limits, otherwise from
 * the formula and the latest weigh-in. Returns the exact input to save and what it changes.
 */
async function prepareGoalChange(
  ctx: MutationCtx,
  owner: AuthenticatedOwner,
  input: Infer<typeof goalChangeInput>,
): Promise<Infer<typeof goalChangePreview>> {
  const person = requireActivePerson(await ctx.db.get(input.personId), owner)
  assertCanChangeGoal(person, owner)
  assertExpectedEditRevision(person, input.expectedEditRevision, 'Person')
  const effectiveDate = await requireToday(
    ctx,
    owner,
    input.effectiveDate,
    'Effective date',
    { timeZone: input.timeZone },
  )
  const profile = input.energyProfile ?? person.energyProfile
  let plan: GoalPlan | undefined =
    input.goalPlan === undefined
      ? person.goalPlan
      : (input.goalPlan ?? undefined)
  const data = await readCheckInData(ctx, owner, person, effectiveDate)
  const warnings: string[] = []
  if (input.energyProfile !== undefined || input.goalPlan !== undefined) {
    if (plan && !profile)
      throw new DomainError(
        'Add sex, year of birth, height and activity before a goal plan.',
      )
    const problem = profile
      ? energyPlanProblem({
          profile,
          plan,
          date: effectiveDate,
          weightKg: data.latestWeightKg ?? undefined,
        })
      : null
    if (problem) throw new DomainError(problem)
  }

  let goalKcal: number
  let basis: 'stated' | 'checkIn' | 'formula'
  let working: Infer<typeof goalChangePreview>['working']
  // A goal that can't keep the plan's pace gets no date to reach its target.
  let offPace = false
  let reason = normalizeOptionalText(
    input.reason,
    'Goal reason',
    MAX_DESCRIPTION_LENGTH,
  )
  const macroGoals = nextMacroGoals(person, input)
  // A change to macro goals alone keeps the calorie goal as it is.
  const macroGoalsOnly =
    input.goalKcal === undefined &&
    input.goalPlan === undefined &&
    input.energyProfile === undefined &&
    input.macroGoals !== undefined
  if (macroGoalsOnly) {
    goalKcal = person.currentDailyGoalKcal
    basis = 'stated'
  } else if (input.goalKcal !== undefined) {
    if (!Number.isFinite(input.goalKcal) || input.goalKcal <= 0)
      throw new DomainError('Daily goal must be a positive number of kcal.')
    goalKcal = input.goalKcal
    basis = 'stated'
    reason ??= STATED_REASON
  } else {
    if (!plan)
      throw new DomainError(
        'Give goalKcal, or a goalPlan to calculate the goal from.',
      )
    if (!profile)
      throw new DomainError(
        'Add sex, year of birth, height and activity before a goal plan.',
      )
    const checkIn = buildCheckIn({
      today: effectiveDate,
      ...data,
      // A different direction or pace is the user's own change, so it needn't
      // wait. A target alone doesn't set the goal, so it still does.
      ...(canonical({ ...plan, targetWeightKg: undefined }) ===
      canonical({ ...person.goalPlan, targetWeightKg: undefined })
        ? {}
        : { goalChangedOn: null }),
      profile,
      plan,
    })
    let maintenance: Estimate
    let goal: ReturnType<typeof goalForPlan>
    let limit: SuggestionLimit | null = null
    if (checkIn.estimate.status === 'ready' && checkIn.suggestion) {
      maintenance = checkIn.estimate.maintenance
      goal = checkIn.suggestion
      limit = checkIn.suggestion.limit
      const { targetReached, belowHealthyWeight } = checkIn.suggestion
      const endsPlan =
        (targetReached || belowHealthyWeight) && plan.direction !== 'maintain'
      basis = 'checkIn'
      if (!keepsGoal(limit))
        reason ??= `Check-in: maintenance ≈ ${roundKcal(maintenance.kcal)} kcal`
      if (limit)
        warnings.push(limitWarning(limit, checkIn.suggestion.planGoalKcal))
      // A plan that has to stop ends, as the app's check-in does.
      if (endsPlan) {
        plan = { direction: 'maintain' }
        warnings.push(
          targetReached
            ? 'The target is reached, so the plan changes to keeping weight steady.'
            : 'Below a healthy weight for this height, so the plan changes to keeping weight steady.',
        )
      }
    } else {
      if (data.latestWeightKg === null)
        throw new DomainError(
          'Record a weight first with record_weight, or give goalKcal.',
        )
      // A saved plan can go stale (a target passed): check it as the app does.
      const problem = energyPlanProblem({
        profile,
        plan,
        date: effectiveDate,
        weightKg: data.latestWeightKg,
      })
      if (problem) throw new DomainError(problem)
      maintenance = formulaMaintenance(
        profile,
        data.latestWeightKg,
        effectiveDate,
      )
      goal = goalForPlan({
        maintenanceKcal: maintenance.kcal,
        weightKg: data.latestWeightKg,
        sex: profile.sex,
        plan,
      })
      basis = 'formula'
      reason ??= calculatorReason(plan)
      warnings.push(
        `A starting estimate from the formula. After ${MIN_LOGGED_DAYS} logged days and ${MIN_WEIGH_INS} weigh-ins, the check-in measures maintenance from the person's own data.`,
      )
    }
    goalKcal = goal.goalKcal
    offPace = limit !== null || goal.heldAtMinimum
    // A kept goal doesn't come from these figures.
    if (!keepsGoal(limit)) {
      working = {
        maintenanceKcal: roundKcal(maintenance.kcal),
        likelyRangeKcal: rangeOf(maintenance),
        confidence: closeness(maintenance.uncertaintyKcal),
        adjustmentKcal: goal.adjustmentKcal,
        plannedKgPerWeek: round2(goal.kgPerWeek),
        heldAtMinimum: goal.heldAtMinimum,
      }
      if (goal.heldAtMinimum) {
        const pace = goal.paceAtMinimum
        warnings.push(
          `The plan's goal is held at the ${MIN_GOAL_KCAL[profile.sex]} kcal minimum, ${
            pace
              ? `where the pace is about ${round2(pace.percentPerWeek)}% a week.${
                  pace.fittingPercentPerWeek === null
                    ? ''
                    : ` A plan of ${pace.fittingPercentPerWeek}% a week fits better.`
                }`
              : 'so the pace will be slower.'
          }`,
        )
      }
    }
  }
  if (basis === 'stated' && !macroGoalsOnly) {
    const minimum = profile ? MIN_GOAL_KCAL[profile.sex] : MIN_GOAL_KCAL.female
    if (goalKcal < minimum)
      warnings.push(
        `Below ${minimum} kcal a day, the lowest goal suggested without medical supervision.`,
      )
    if (
      profile &&
      ageInYearOf(profile.birthYear, effectiveDate) < MIN_ADULT_AGE
    )
      warnings.push(
        'This person is under 18. Teens need energy to grow; a doctor or dietitian should suggest their goal.',
      )
  }
  const before = goalState(person)
  const after = { goalKcal, energyProfile: profile, goalPlan: plan, macroGoals }
  if (canonical(after) === canonical(before))
    warnings.push(
      'This matches the saved goal, plan and profile: saving changes nothing.',
    )
  const startsOn = await goalStartDate(ctx.db, owner, person._id, effectiveDate)
  if (goalKcal !== before.goalKcal && startsOn !== effectiveDate)
    warnings.push(
      `Another goal change is already dated ${startsOn}, so this calorie goal applies from ${startsOn}. Days before keep their goals.`,
    )
  const weeks =
    plan && data.latestWeightKg !== null && !offPace
      ? weeksToTarget(plan, data.latestWeightKg)
      : null
  // The plan as it will be saved: omitted keeps it, null clears it.
  const goalPlan =
    plan === person.goalPlan && input.goalPlan === undefined
      ? undefined
      : (plan ?? null)
  return {
    householdId: owner.householdId,
    personId: person._id,
    person: person.name,
    input: {
      personId: person._id,
      expectedEditRevision: input.expectedEditRevision,
      effectiveDate,
      ...(input.timeZone ? { timeZone: input.timeZone } : {}),
      goalKcal,
      ...(input.energyProfile ? { energyProfile: input.energyProfile } : {}),
      ...(goalPlan !== undefined ? { goalPlan } : {}),
      ...(input.macroGoals !== undefined
        ? { macroGoals: macroGoals ?? null }
        : {}),
      ...(reason ? { reason } : {}),
    },
    before,
    after,
    basis,
    working,
    targetProjection:
      weeks !== null &&
      plan &&
      plan.direction !== 'maintain' &&
      plan.targetWeightKg !== undefined
        ? { targetWeightKg: plan.targetWeightKg, weeks: Math.round(weeks) }
        : undefined,
    warnings,
  }
}

export const previewGoalChange = internalMutation({
  args: {
    user: vMcpUser(),
    householdId: v.optional(v.id('households')),
    input: goalChangeInput,
  },
  returns: goalChangePreview,
  handler: (ctx, args) =>
    domainResult(async () =>
      prepareGoalChange(
        ctx,
        await requireMcpOwner(
          ctx,
          args.user,
          'nutrition:read',
          args.householdId,
        ),
        args.input,
      ),
    ),
})

export const setGoal = internalMutation({
  args: {
    user: vMcpUser(),
    householdId: v.optional(v.id('households')),
    input: goalChangeInput,
  },
  returns: goalChangeResult,
  handler: (ctx, { user, householdId, input }) =>
    domainResult(async () => {
      const owner = await requireMcpOwner(ctx, user, 'meals:write', householdId)
      const person = requireActivePerson(
        await ctx.db.get(input.personId),
        owner,
      )
      // Before anything is echoed back: the reply carries the profile.
      assertCanChangeGoal(person, owner)
      if (input.goalKcal === undefined)
        throw new DomainError(
          'Send the exact input returned by preview_goal_change, including its goalKcal.',
        )
      const effectiveDate = await requireToday(
        ctx,
        owner,
        input.effectiveDate,
        'Effective date',
        { timeZone: input.timeZone },
      )
      const requested = {
        goalKcal: input.goalKcal,
        energyProfile: input.energyProfile ?? person.energyProfile,
        goalPlan:
          input.goalPlan === undefined
            ? person.goalPlan
            : (input.goalPlan ?? undefined),
        macroGoals: nextMacroGoals(person, input),
      }
      // A calorie goal can start after today (see goalStartDate), as the
      // preview warned; a retry reports the same date.
      const startsOn = await goalStartDate(
        ctx.db,
        owner,
        person._id,
        effectiveDate,
      )
      const result = {
        householdId: owner.householdId,
        personId: person._id,
        person: person.name,
        effectiveDate: startsOn,
        ...weightPath(owner, person),
      }
      // A retry after a save that went through finds its state in place.
      if (canonical(requested) === canonical(goalState(person)))
        return {
          ...result,
          change: 'unchanged' as const,
          previous: goalState(person),
          current: requested,
          editRevision: person.editRevision ?? 0,
        }
      await limiter.limit(ctx, 'writes', {
        key: owner.userId,
        throws: true,
      })
      const { previous, editRevision } = await updatePersonForOwner(
        ctx,
        owner,
        {
          personId: person._id,
          expectedEditRevision: input.expectedEditRevision,
          name: person.name,
          goalKcal: input.goalKcal,
          effectiveDate,
          reason: input.reason ?? STATED_REASON,
          energyProfile: input.energyProfile,
          goalPlan: input.goalPlan,
          macroGoals: input.macroGoals,
        },
      )
      return {
        ...result,
        // Macro goals and the profile apply at once.
        effectiveDate:
          input.goalKcal === person.currentDailyGoalKcal
            ? effectiveDate
            : startsOn,
        change: 'updated' as const,
        previous: goalState(previous),
        current: requested,
        editRevision,
      }
    }),
})
