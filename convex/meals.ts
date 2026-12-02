import {
  paginationOptsValidator,
  paginationResultValidator,
} from 'convex/server'
import { v } from 'convex/values'

import type { Doc } from './_generated/dataModel'
import { query } from './_generated/server'
import { requireAuthenticatedHousehold, withoutOwner } from './lib/auth'
import { dayNutrition, readDayNutrition } from './lib/dayNutrition'
import {
  assertPageSize,
  MAX_CHILD_ROWS,
  normalizeRequiredDate,
} from './lib/validation'
import {
  nutritionUnitValidator,
  mealEvidenceFields,
  mealSourceValidator,
  nutritionProvenanceValidator,
  macroGramsValidator,
  macroTotalsValidator,
} from './validators'

const mealDto = v.object({
  _id: v.id('meals'),
  _creationTime: v.number(),
  personId: v.id('people'),
  name: v.optional(v.string()),
  eatenOn: v.string(),
  notes: v.optional(v.string()),
  archived: v.boolean(),
  totalCalories: v.number(),
  macros: v.optional(macroTotalsValidator),
  itemCount: v.number(),
  editRevision: v.number(),
  createdAt: v.number(),
  source: v.optional(mealSourceValidator),
})

// A day's meal row also says how many of its foods are assistant estimates,
// so the list shows which meals to check without opening each one.
const dayMealDto = mealDto.extend({
  estimateCount: v.number(),
  // Foods whose row has an amount line under the name (grams, or servings),
  // so an opened meal's placeholder is as tall as its foods.
  amountLineCount: v.number(),
})

function mealWithoutOwner(meal: Doc<'meals'>) {
  return { ...withoutOwner(meal), editRevision: meal.editRevision ?? 0 }
}

const mealItemCommon = {
  ...mealEvidenceFields,
  nutritionProvenance: v.optional(nutritionProvenanceValidator),
  _id: v.id('mealItems'),
  _creationTime: v.number(),
  mealId: v.id('meals'),
  nameSnapshot: v.string(),
  caloriesSnapshot: v.number(),
  macrosSnapshot: v.optional(macroGramsValidator),
  notes: v.optional(v.string()),
}

const weightedMealItemFields = {
  ...mealItemCommon,
  consumedWeightGrams: v.number(),
  kcalPer100Snapshot: v.number(),
  kcalBasisUnitSnapshot: nutritionUnitValidator,
  ignoreCaloriesSnapshot: v.boolean(),
}

const mealItemDto = v.union(
  v.object({
    ...weightedMealItemFields,
    sourceType: v.literal('ingredient'),
    ingredientId: v.id('ingredients'),
  }),
  v.object({
    ...weightedMealItemFields,
    kcalBasisUnitSnapshot: v.literal('g'),
    sourceType: v.literal('customByWeight'),
    ingredientId: v.optional(v.id('ingredients')),
  }),
  v.object({
    ...weightedMealItemFields,
    sourceType: v.literal('cookedFood'),
    cookedFoodId: v.id('cookedFoods'),
  }),
  v.object({
    ...mealItemCommon,
    sourceType: v.literal('fixedCalories'),
  }),
)

const summaryDto = v.object({
  _id: v.id('dailySummaries'),
  _creationTime: v.number(),
  personId: v.id('people'),
  eatenOn: v.string(),
  consumedCalories: v.number(),
  macros: v.optional(macroTotalsValidator),
  mealCount: v.number(),
  createdAt: v.number(),
  updatedAt: v.number(),
})

export const listForDay = query({
  args: {
    householdId: v.optional(v.id('households')),
    personId: v.id('people'),
    eatenOn: v.string(),
    archived: v.optional(v.boolean()),
    paginationOpts: paginationOptsValidator,
  },
  returns: paginationResultValidator(dayMealDto),
  handler: async (ctx, args) => {
    const owner = await requireAuthenticatedHousehold(ctx, args.householdId)
    assertPageSize(args.paginationOpts.numItems)
    const eatenOn = normalizeRequiredDate(args.eatenOn, 'Meal date')
    const person = await ctx.db.get(args.personId)
    if (person?.householdId !== owner.householdId) {
      throw new Error('Person not found.')
    }
    const archived = args.archived
    const mealsQuery =
      archived === undefined
        ? ctx.db
            .query('meals')
            .withIndex('by_householdId_and_personId_and_eatenOn', (q) =>
              q
                .eq('householdId', owner.householdId)
                .eq('personId', args.personId)
                .eq('eatenOn', eatenOn),
            )
        : ctx.db
            .query('meals')
            .withIndex(
              'by_householdId_and_personId_and_eatenOn_and_archived',
              (q) =>
                q
                  .eq('householdId', owner.householdId)
                  .eq('personId', args.personId)
                  .eq('eatenOn', eatenOn)
                  .eq('archived', archived),
            )
    const result = await mealsQuery.order('desc').paginate(args.paginationOpts)
    // Bounded: a page holds at most MAX_PAGE_SIZE meals, each with at most
    // MAX_CHILD_ROWS foods.
    const page = await Promise.all(
      result.page.map(async (meal) => {
        const items = await ctx.db
          .query('mealItems')
          .withIndex('by_householdId_and_mealId', (q) =>
            q.eq('householdId', owner.householdId).eq('mealId', meal._id),
          )
          .take(MAX_CHILD_ROWS)
        return {
          ...mealWithoutOwner(meal),
          // Evidence that is not a supplied source is an estimate, as the
          // food's own mark reads it.
          estimateCount: items.filter(
            (item) =>
              item.nutritionProvenance &&
              item.nutritionProvenance.kind !== 'provided',
          ).length,
          amountLineCount: items.filter(
            (item) =>
              item.sourceType !== 'fixedCalories' ||
              Boolean(item.foodIdentity?.servingLabel),
          ).length,
        }
      }),
    )
    return { ...result, page }
  },
})

export const getDetail = query({
  args: { householdId: v.optional(v.id('households')), mealId: v.id('meals') },
  returns: v.union(
    v.null(),
    v.object({ meal: mealDto, items: v.array(mealItemDto) }),
  ),
  handler: async (ctx, args) => {
    const owner = await requireAuthenticatedHousehold(ctx, args.householdId)
    const meal = await ctx.db.get(args.mealId)
    if (meal?.householdId !== owner.householdId) {
      return null
    }
    const items = await ctx.db
      .query('mealItems')
      .withIndex('by_householdId_and_mealId', (q) =>
        q.eq('householdId', owner.householdId).eq('mealId', args.mealId),
      )
      .take(MAX_CHILD_ROWS + 1)
    if (items.length > MAX_CHILD_ROWS) {
      throw new Error('Meal contains too many items.')
    }
    return { meal: mealWithoutOwner(meal), items: items.map(withoutOwner) }
  },
})

export const getDaySummary = query({
  args: {
    householdId: v.optional(v.id('households')),
    personId: v.id('people'),
    eatenOn: v.string(),
  },
  returns: v.union(v.null(), summaryDto),
  handler: async (ctx, args) => {
    const owner = await requireAuthenticatedHousehold(ctx, args.householdId)
    const eatenOn = normalizeRequiredDate(args.eatenOn, 'Meal date')
    const summary = await ctx.db
      .query('dailySummaries')
      .withIndex('by_householdId_and_personId_and_eatenOn', (q) =>
        q
          .eq('householdId', owner.householdId)
          .eq('personId', args.personId)
          .eq('eatenOn', eatenOn),
      )
      .unique()
    return summary ? withoutOwner(summary) : null
  },
})

export const getDayNutrition = query({
  args: {
    householdId: v.optional(v.id('households')),
    personId: v.id('people'),
    eatenOn: v.string(),
  },
  returns: dayNutrition,
  handler: async (ctx, args) => {
    const owner = await requireAuthenticatedHousehold(ctx, args.householdId)
    return readDayNutrition(
      ctx,
      owner,
      args.personId,
      normalizeRequiredDate(args.eatenOn, 'Meal date'),
    )
  },
})
