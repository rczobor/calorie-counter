/**
 * Daily energy needs and goal planning. Pure functions shared by the goal
 * calculator (client) and the maintenance check-in (server), so both show the
 * same numbers.
 *
 * The starting estimate uses the adult total energy expenditure equations of
 * the National Academies' Dietary Reference Intakes for Energy (2023), fitted
 * to doubly labelled water data. The check-in then measures maintenance from
 * the person's own logged intake against their weight trend. That absorbs any
 * consistent under- or over-logging, so it suits goals kept with the same
 * logs, but it is not what the person truly burns.
 */

export type EnergySex = 'female' | 'male'
export type ActivityLevel = 'inactive' | 'lowActive' | 'active' | 'veryActive'
export type EnergyProfile = {
  sex: EnergySex
  birthYear: number
  heightCm: number
  activity: ActivityLevel
}
export type GoalPlan =
  | { direction: 'maintain' }
  | {
      direction: 'lose' | 'gain'
      percentPerWeek: number
      targetWeightKg?: number
    }

export const ACTIVITY_LEVELS = [
  'inactive',
  'lowActive',
  'active',
  'veryActive',
] as const satisfies readonly ActivityLevel[]

/** Weekly paces offered, as a percentage of body weight. */
export const PACES = { lose: [0.25, 0.5, 0.75, 1], gain: [0.25, 0.5] } as const
export const DEFAULT_PACE = { lose: 0.5, gain: 0.25 } as const

/** Energy stored or released per kilogram of body weight change. */
export const KCAL_PER_KG = 7700
/** The equations are for adults; children and teens need energy to grow. */
export const MIN_ADULT_AGE = 18
/** The lowest goal suggested without medical supervision (AHA/ACC/TOS 2013). */
export const MIN_GOAL_KCAL = { female: 1200, male: 1500 } as const
export const MIN_HEALTHY_BMI = 18.5
export const MIN_HEIGHT_CM = 100
export const MAX_HEIGHT_CM = 250
export const MIN_BIRTH_YEAR = 1900

// TEE (kcal/day) = intercept − age × years + height × cm + weight × kg.
// `rmse` is the equations' standard error of the estimate.
const EQUATIONS = {
  female: {
    age: 7.01,
    rmse: 246,
    levels: {
      inactive: [584.9, 5.72, 11.71],
      lowActive: [575.77, 6.6, 12.14],
      active: [710.25, 6.54, 12.34],
      veryActive: [511.83, 9.07, 12.56],
    },
  },
  male: {
    age: 10.83,
    rmse: 339,
    levels: {
      inactive: [753.07, 6.5, 14.1],
      lowActive: [581.47, 8.3, 14.94],
      active: [1004.82, 6.52, 15.91],
      veryActive: [-517.88, 15.61, 19.11],
    },
  },
} satisfies Record<
  EnergySex,
  {
    age: number
    rmse: number
    levels: Record<ActivityLevel, [number, number, number]>
  }
>

export type Estimate = { kcal: number; uncertaintyKcal: number }

export function roundKcal(value: number) {
  return Math.round(value / 10) * 10
}

/** Age reached during the year of `date` (YYYY-MM-DD). */
export function ageInYearOf(birthYear: number, date: string) {
  return Number(date.slice(0, 4)) - birthYear
}

export function bmi(weightKg: number, heightCm: number) {
  return weightKg / (heightCm / 100) ** 2
}

/** The lowest weight with a healthy BMI at this height. */
export function minHealthyWeightKg(heightCm: number) {
  return MIN_HEALTHY_BMI * (heightCm / 100) ** 2
}

/** Maintenance calories from the equations: a starting point, not a measurement. */
export function formulaMaintenance(
  profile: EnergyProfile,
  weightKg: number,
  date: string,
): Estimate {
  const equation = EQUATIONS[profile.sex]
  const [intercept, perCm, perKg] = equation.levels[profile.activity]
  const kcal =
    intercept -
    equation.age * ageInYearOf(profile.birthYear, date) +
    perCm * profile.heightCm +
    perKg * weightKg
  // The equations come from adults of ordinary size and fall below any real
  // need, even below zero, for tiny or very old bodies. No goal goes below
  // the minimum either.
  return {
    kcal: Math.max(MIN_GOAL_KCAL[profile.sex], kcal),
    uncertaintyKcal: equation.rmse,
  }
}

/** Signed weekly weight change the plan aims for, in kilograms. */
export function plannedKgPerWeek(plan: GoalPlan, weightKg: number) {
  if (plan.direction === 'maintain') return 0
  const kg = (weightKg * plan.percentPerWeek) / 100
  return plan.direction === 'lose' ? -kg : kg
}

/**
 * The daily goal for a plan: maintenance plus the energy the planned weekly
 * change stores or releases. Never below the sex's minimum goal; a loss held
 * there gets its real pace and the fastest offered pace that still fits.
 */
export function goalForPlan({
  maintenanceKcal,
  weightKg,
  sex,
  plan,
}: {
  maintenanceKcal: number
  weightKg: number
  sex: EnergySex
  plan: GoalPlan
}) {
  const kgPerWeek = plannedKgPerWeek(plan, weightKg)
  const adjustmentKcal = roundKcal((kgPerWeek * KCAL_PER_KG) / 7)
  const planned = roundKcal(maintenanceKcal) + adjustmentKcal
  const minimum = MIN_GOAL_KCAL[sex]
  const heldAtMinimum = planned < minimum
  // Rounded down, so it never reads as a pace it can't keep.
  const percentAtMinimum =
    Math.floor(
      (((roundKcal(maintenanceKcal) - minimum) * 7) / KCAL_PER_KG / weightKg) *
        10_000,
    ) / 100
  return {
    goalKcal: Math.max(planned, minimum),
    kgPerWeek,
    adjustmentKcal,
    heldAtMinimum,
    /** Null when not held, or when even the minimum wouldn't lose weight. */
    paceAtMinimum:
      heldAtMinimum && plan.direction === 'lose' && percentAtMinimum > 0
        ? {
            percentPerWeek: percentAtMinimum,
            fittingPercentPerWeek:
              [...PACES.lose]
                .reverse()
                .find((pace) => pace <= percentAtMinimum) ?? null,
          }
        : null,
  }
}

/**
 * Weeks to reach the plan's target at a constant percentage pace, which the
 * check-ins keep by re-targeting as weight changes. Null without a reachable
 * target.
 */
export function weeksToTarget(plan: GoalPlan, weightKg: number) {
  if (plan.direction === 'maintain' || plan.targetWeightKg === undefined)
    return null
  const target = plan.targetWeightKg
  if (plan.direction === 'lose' ? target >= weightKg : target <= weightKg)
    return null
  const factor =
    plan.direction === 'lose'
      ? 1 - plan.percentPerWeek / 100
      : 1 + plan.percentPerWeek / 100
  return Math.log(target / weightKg) / Math.log(factor)
}

/** The goal history reason for a goal the calculator set. */
export function calculatorReason(plan: GoalPlan) {
  if (plan.direction === 'maintain') return 'Calculator: keep weight steady'
  return `Calculator: ${plan.direction} ${plan.percentPerWeek}% a week`
}

/** An estimate less certain than this is rough: too loose to set a goal. */
const ROUGH_FROM_KCAL = 200

export function isRough(uncertaintyKcal: number) {
  return uncertaintyKcal > ROUGH_FROM_KCAL
}

/** How tight a likely range is, in words. Four weeks of logs never get closer. */
export function closeness(uncertaintyKcal: number) {
  return isRough(uncertaintyKcal) ? 'a rough estimate' : 'a fair estimate'
}

/**
 * Why a profile or goal plan cannot be used. The server enforces it, and the
 * calculator words the same issue in place, in the person's language.
 */
export type EnergyPlanIssue =
  | { kind: 'birthYear'; latestYear: number }
  | { kind: 'height' }
  | { kind: 'adultsOnly' }
  | { kind: 'pace' }
  | { kind: 'lowBmi' }
  | { kind: 'targetInvalid' }
  | { kind: 'targetBelowHealthy'; minimumKg: number }
  | { kind: 'targetNotBelow' }
  | { kind: 'targetNotAbove' }

export function energyPlanIssue({
  profile,
  plan,
  date,
  weightKg,
}: {
  profile: EnergyProfile
  plan?: GoalPlan | null
  date: string
  weightKg?: number
}): EnergyPlanIssue | null {
  const year = Number(date.slice(0, 4))
  if (
    !Number.isInteger(profile.birthYear) ||
    profile.birthYear < MIN_BIRTH_YEAR ||
    profile.birthYear > year
  )
    return { kind: 'birthYear', latestYear: year }
  if (
    !Number.isFinite(profile.heightCm) ||
    profile.heightCm < MIN_HEIGHT_CM ||
    profile.heightCm > MAX_HEIGHT_CM
  )
    return { kind: 'height' }
  if (!plan) return null
  if (ageInYearOf(profile.birthYear, date) < MIN_ADULT_AGE)
    return { kind: 'adultsOnly' }
  if (plan.direction === 'maintain') return null
  if (
    !(PACES[plan.direction] as readonly number[]).includes(plan.percentPerWeek)
  )
    return { kind: 'pace' }
  if (
    plan.direction === 'lose' &&
    weightKg !== undefined &&
    bmi(weightKg, profile.heightCm) < MIN_HEALTHY_BMI
  )
    return { kind: 'lowBmi' }
  const target = plan.targetWeightKg
  if (target === undefined) return null
  if (!Number.isFinite(target)) return { kind: 'targetInvalid' }
  const minimum = minHealthyWeightKg(profile.heightCm)
  if (plan.direction === 'lose' && target < minimum)
    return { kind: 'targetBelowHealthy', minimumKg: minimum }
  if (weightKg !== undefined) {
    if (plan.direction === 'lose' && target >= weightKg)
      return { kind: 'targetNotBelow' }
    if (plan.direction === 'gain' && target <= weightKg)
      return { kind: 'targetNotAbove' }
  }
  return null
}

/** The issue in English, as the server and the assistant report it. */
export function energyPlanProblem(
  input: Parameters<typeof energyPlanIssue>[0],
) {
  const issue = energyPlanIssue(input)
  if (!issue) return null
  switch (issue.kind) {
    case 'birthYear':
      return `Year of birth must be between ${MIN_BIRTH_YEAR} and ${issue.latestYear}.`
    case 'height':
      return `Height must be between ${MIN_HEIGHT_CM} and ${MAX_HEIGHT_CM} cm.`
    case 'adultsOnly':
      return 'Goal plans are for adults.'
    case 'pace':
      return 'Choose one of the offered paces.'
    case 'lowBmi':
      return `Losing weight isn't offered below a BMI of ${MIN_HEALTHY_BMI}.`
    case 'targetInvalid':
      return 'Enter a target weight in kilograms.'
    case 'targetBelowHealthy':
      return `The target is below a healthy weight for this height (${issue.minimumKg.toFixed(1)} kg).`
    case 'targetNotBelow':
      return 'The target is not below the current weight.'
    case 'targetNotAbove':
      return 'The target is not above the current weight.'
  }
}

// ---- Check-in: maintenance measured from logs and weigh-ins ----

/** Days of logs and weigh-ins the check-in looks back over. */
export const CHECK_IN_DAYS = 28
export const MIN_LOGGED_DAYS = 14
export const MIN_WEIGH_INS = 6
export const MIN_WEIGH_IN_SPAN_DAYS = 14
/** A logged day under this share of the typical day is treated as unfinished. */
const INCOMPLETE_SHARE = 0.5
/** Day-to-day scale noise is rarely below this, even when a few points agree. */
const MIN_WEIGHT_NOISE_KG = 0.3
/**
 * Water can shift this much between the first and last weigh-in (creatine,
 * salt, carbs) and look like tissue. The line's own error can't show it,
 * because a slow shift is a straight line too.
 */
const WATER_SHIFT_KG = 0.5
/** Logging error that varies, so using the same logs doesn't cancel it. */
const LOGGING_ERROR_SHARE = 0.05

function dayNumber(date: string) {
  const [year, month, day] = date.split('-').map(Number)
  return Date.UTC(year, month - 1, day) / 86_400_000
}

/** The calendar date `days` after `date` (YYYY-MM-DD), free of time zones. */
export function shiftDay(date: string, days: number) {
  return new Date((dayNumber(date) + days) * 86_400_000)
    .toISOString()
    .slice(0, 10)
}

function median(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2
    ? sorted[middle]
    : (sorted[middle - 1] + sorted[middle]) / 2
}

/**
 * Least-squares slope in kg per day, its standard error, and the trend's
 * weight on the latest weigh-in's day.
 */
function weightTrend(weights: Array<{ date: string; kg: number }>) {
  const xs = weights.map((entry) => dayNumber(entry.date))
  const ys = weights.map((entry) => entry.kg)
  const n = xs.length
  const meanX = xs.reduce((sum, x) => sum + x, 0) / n
  const meanY = ys.reduce((sum, y) => sum + y, 0) / n
  let sxx = 0
  let sxy = 0
  for (let i = 0; i < n; i++) {
    sxx += (xs[i] - meanX) ** 2
    sxy += (xs[i] - meanX) * (ys[i] - meanY)
  }
  const slope = sxy / sxx
  let residuals = 0
  for (let i = 0; i < n; i++)
    residuals += (ys[i] - meanY - slope * (xs[i] - meanX)) ** 2
  const noise = Math.max(MIN_WEIGHT_NOISE_KG, Math.sqrt(residuals / (n - 2)))
  return {
    kgPerDay: slope,
    standardError: noise / Math.sqrt(sxx),
    latestKg: meanY + slope * (Math.max(...xs) - meanX),
  }
}

/**
 * The weight trend on each weigh-in's day, fitted as the check-in fits it: a
 * least-squares line through the weigh-ins in the CHECK_IN_DAYS up to that
 * day, read on that day. A chart draws it so the line it shows is the trend
 * the estimate reads. Null until a day has three weigh-ins behind it.
 */
export function trendWeightsByDay(
  weights: Array<{ date: string; kg: number }>,
) {
  // Each date parsed once: a chart redraws this on every scrub move.
  const days = weights.map((entry) => dayNumber(entry.date))
  return days.map((day) => {
    const window = weights.filter(
      (_, index) => days[index] <= day && days[index] > day - CHECK_IN_DAYS,
    )
    return window.length < 3 ? null : weightTrend(window).latestKg
  })
}

export type CheckInEstimate =
  | {
      status: 'learning'
      /** Every complete day in the window, for progress. */
      loggedDays: number
      weighIns: number
      weighInSpanDays: number
      incompleteDays: Array<{ date: string; kcal: number }>
    }
  | {
      status: 'ready'
      /** The complete days between the first and last weigh-in. */
      loggedDays: number
      weighIns: number
      weighInSpanDays: number
      incompleteDays: Array<{ date: string; kcal: number }>
      averageIntakeKcal: number
      trendKgPerWeek: number
      /** The trend line's weight now: steadier than the latest weigh-in. */
      trendWeightKg: number
      /** Maintenance from the logs alone. */
      measuredKcal: number
      /** The logs blended with the formula; the formula fades as data grows. */
      maintenance: Estimate
    }

/**
 * Days with nothing logged are left out rather than counted as zero, and so
 * are days far below the typical logged day, most likely unfinished.
 */
function splitByCompleteness(intake: Array<{ date: string; kcal: number }>) {
  const logged = intake.filter((day) => day.kcal > 0)
  const enough = logged.length
    ? median(logged.map((day) => day.kcal)) * INCOMPLETE_SHARE
    : 0
  return {
    complete: logged.filter((day) => day.kcal >= enough),
    incompleteDays: logged.filter((day) => day.kcal < enough),
  }
}

/**
 * Measures maintenance from one window of logged days and weigh-ins: average
 * intake minus the energy the weight trend stored. Both cover the same days:
 * the last weigh-in is taken before that day's food, so intake stops before it.
 *
 * The result is combined with `prior` (the formula) by inverse variance, so a
 * noisy window leans on the formula more. When the two differ by more than
 * their errors explain, one of them is wrong, so the range widens to match
 * instead of narrowing.
 */
export function estimateFromLogs({
  intake,
  weights,
  prior,
}: {
  intake: Array<{ date: string; kcal: number }>
  weights: Array<{ date: string; kg: number }>
  prior: Estimate | null
}): CheckInEstimate {
  const days = weights.map((entry) => dayNumber(entry.date))
  const firstDay = Math.min(...days)
  const lastDay = Math.max(...days)
  const weighInSpanDays = days.length ? lastDay - firstDay : 0
  const { complete, incompleteDays } = splitByCompleteness(
    intake.filter(({ date }) => {
      const day = dayNumber(date)
      return day >= firstDay && day < lastDay
    }),
  )
  const learning = (): CheckInEstimate => {
    const window = splitByCompleteness(intake)
    return {
      status: 'learning',
      loggedDays: window.complete.length,
      weighIns: weights.length,
      weighInSpanDays,
      incompleteDays: window.incompleteDays,
    }
  }
  if (
    complete.length < MIN_LOGGED_DAYS ||
    weights.length < MIN_WEIGH_INS ||
    weighInSpanDays < MIN_WEIGH_IN_SPAN_DAYS
  )
    return learning()

  const averageIntakeKcal =
    complete.reduce((sum, day) => sum + day.kcal, 0) / complete.length
  const trend = weightTrend(weights)
  const measuredKcal = averageIntakeKcal - trend.kgPerDay * KCAL_PER_KG
  // No one maintains on nothing: the logs or weigh-ins are wrong, so keep
  // learning rather than show the number.
  if (measuredKcal <= 0) return learning()
  const measuredUncertainty = Math.hypot(
    trend.standardError * KCAL_PER_KG,
    (WATER_SHIFT_KG * KCAL_PER_KG) / weighInSpanDays,
    averageIntakeKcal * LOGGING_ERROR_SHARE,
  )
  let maintenance: Estimate = {
    kcal: measuredKcal,
    uncertaintyKcal: measuredUncertainty,
  }
  if (prior) {
    const priorWeight = 1 / prior.uncertaintyKcal ** 2
    const measuredWeight = 1 / measuredUncertainty ** 2
    const total = priorWeight + measuredWeight
    // How many times their combined error the two are apart.
    const disagreement =
      Math.abs(prior.kcal - measuredKcal) /
      Math.hypot(prior.uncertaintyKcal, measuredUncertainty)
    maintenance = {
      kcal: (prior.kcal * priorWeight + measuredKcal * measuredWeight) / total,
      uncertaintyKcal: Math.max(1, disagreement) / Math.sqrt(total),
    }
  }
  return {
    status: 'ready',
    loggedDays: complete.length,
    weighIns: weights.length,
    weighInSpanDays,
    incompleteDays,
    averageIntakeKcal,
    trendKgPerWeek: trend.kgPerDay * 7,
    trendWeightKg: trend.latestKg,
    measuredKcal,
    maintenance,
  }
}

/** The most one check-in moves a goal. */
export const MAX_GOAL_STEP_KCAL = 150
/**
 * Days a changed goal gets before the next suggestion. Without it, the step
 * limit would only take more taps.
 */
export const GOAL_SETTLE_DAYS = 14

/**
 * What kept a suggestion from the plan's own goal. `rough` and `recentChange`
 * keep the current goal; `step` moves part of the way; `minimum` only lifts a
 * goal that is below the minimum.
 */
export type SuggestionLimit = 'rough' | 'recentChange' | 'step' | 'minimum'

/** Whether a limit keeps the current goal. */
export function keepsGoal(limit: SuggestionLimit | null) {
  return limit === 'rough' || limit === 'recentChange'
}

/** How far a check-in moves the current goal towards the plan's goal. */
function limitGoalChange({
  today,
  currentKcal,
  changedOn,
  planGoalKcal,
  minimumKcal,
  rough,
  endsPlan,
}: {
  today: string
  currentKcal: number
  changedOn: string | null
  planGoalKcal: number
  minimumKcal: number
  rough: boolean
  endsPlan: boolean
}): { goalKcal: number; limit: SuggestionLimit | null } {
  const change = planGoalKcal - currentKcal
  // A finished plan ends whatever the estimate, and eating more needn't wait.
  if (endsPlan && change >= 0) return { goalKcal: planGoalKcal, limit: null }
  // Never keep, or step from, a goal below the minimum.
  if (currentKcal < minimumKcal)
    return { goalKcal: minimumKcal, limit: 'minimum' }
  if (!endsPlan) {
    if (rough) return { goalKcal: currentKcal, limit: 'rough' }
    if (changedOn !== null && today < shiftDay(changedOn, GOAL_SETTLE_DAYS))
      return { goalKcal: currentKcal, limit: 'recentChange' }
  }
  if (Math.abs(change) <= MAX_GOAL_STEP_KCAL)
    return { goalKcal: planGoalKcal, limit: null }
  return {
    goalKcal: Math.round(currentKcal + Math.sign(change) * MAX_GOAL_STEP_KCAL),
    limit: 'step',
  }
}

/** Weekly estimates kept for the trend, the latest one included. */
export const CHECK_IN_HISTORY_POINTS = 4
/** Days of data a check-in reads, to compute every weekly estimate. */
export const CHECK_IN_LOOKBACK_DAYS =
  CHECK_IN_DAYS + 7 * (CHECK_IN_HISTORY_POINTS - 1)

/**
 * A person's check-in from their logged days and weigh-ins in the lookback
 * (oldest first): this week's estimate, the weekly estimates before it, and
 * the next goal towards the one that keeps their plan on pace.
 */
export function buildCheckIn({
  today,
  intake,
  weights,
  latestWeightKg,
  goalKcal,
  goalChangedOn,
  profile,
  plan,
}: {
  today: string
  intake: Array<{ date: string; kcal: number }>
  weights: Array<{ date: string; kg: number }>
  /** The latest weigh-in on or before today, however old. */
  latestWeightKg: number | null
  /** The goal in force, and the day it last changed. */
  goalKcal: number
  goalChangedOn: string | null
  profile?: EnergyProfile
  plan?: GoalPlan
}) {
  function estimateUntil(end: string) {
    const start = shiftDay(end, -CHECK_IN_DAYS)
    const window = weights.filter((w) => w.date > start && w.date <= end)
    const weightKg = window[window.length - 1]?.kg ?? latestWeightKg
    return estimateFromLogs({
      // The window's last day is still being eaten, so intake stops before it.
      intake: intake.filter((day) => day.date >= start && day.date < end),
      weights: window,
      prior:
        profile && weightKg !== null
          ? formulaMaintenance(profile, weightKg, end)
          : null,
    })
  }

  const estimate = estimateUntil(today)
  const history: Array<Estimate & { date: string }> = []
  for (let weeksAgo = CHECK_IN_HISTORY_POINTS - 1; weeksAgo >= 0; weeksAgo--) {
    const date = shiftDay(today, -7 * weeksAgo)
    const point = weeksAgo === 0 ? estimate : estimateUntil(date)
    if (point.status === 'ready') history.push({ date, ...point.maintenance })
  }

  let suggestion = null
  if (
    estimate.status === 'ready' &&
    plan &&
    profile &&
    latestWeightKg !== null
  ) {
    // The trend, so a day's water swing near the target can't flip it.
    const targetReached =
      plan.direction !== 'maintain' &&
      plan.targetWeightKg !== undefined &&
      (plan.direction === 'lose'
        ? estimate.trendWeightKg <= plan.targetWeightKg
        : estimate.trendWeightKg >= plan.targetWeightKg)
    // Saving refuses a loss plan below a healthy BMI; one saved earlier, or
    // without a target, stops here too.
    const belowHealthyWeight =
      plan.direction === 'lose' &&
      bmi(latestWeightKg, profile.heightCm) < MIN_HEALTHY_BMI
    const endsPlan = targetReached || belowHealthyWeight
    const { goalKcal: planGoalKcal, ...planned } = goalForPlan({
      maintenanceKcal: estimate.maintenance.kcal,
      weightKg: latestWeightKg,
      sex: profile.sex,
      plan: endsPlan ? { direction: 'maintain' } : plan,
    })
    suggestion = {
      ...planned,
      ...limitGoalChange({
        today,
        currentKcal: goalKcal,
        changedOn: goalChangedOn,
        planGoalKcal,
        minimumKcal: MIN_GOAL_KCAL[profile.sex],
        rough: isRough(estimate.maintenance.uncertaintyKcal),
        endsPlan,
      }),
      planGoalKcal,
      targetReached,
      belowHealthyWeight,
    }
  }

  return {
    latestWeightKg,
    formula:
      profile && latestWeightKg !== null
        ? formulaMaintenance(profile, latestWeightKg, today)
        : null,
    estimate,
    history,
    suggestion,
  }
}
