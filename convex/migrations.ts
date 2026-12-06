import { v } from 'convex/values'
import { internal } from './_generated/api'
import type { Doc, Id } from './_generated/dataModel'
import { internalMutation } from './_generated/server'
import { scaleMacros } from './lib/macros'
import { refreshDailySummary, sumMealItemMacros } from './nutrition'

// One-off repair. Before the fix, an assistant's template preview with a
// portion multiplier scaled a fixed item's calories but kept the template's
// whole-item macros, so those meals under- or over-count macros. An affected
// item still has the template item's exact macros, its name, and calories at
// a multiple of the template's, so the repair scales its macros by that
// multiple and recomputes the meal and its day. Idempotent: a repaired item
// no longer matches. Remove in the next cleanup.
//
// Dry run, repeating with continueCursor until isDone:
//   pnpm exec convex run --prod migrations:repairTemplateFixedMacros '{"dryRun":true}'
// Repair (continues on its own):
//   pnpm exec convex run --prod migrations:repairTemplateFixedMacros '{"dryRun":false}'

const TEMPLATES_PER_BATCH = 20
const ITEMS_PER_NAME = 500

type Grams = { proteinG: number; carbsG: number; fatG: number }

const sameGrams = (a: Grams, b: Grams) =>
  a.proteinG === b.proteinG && a.carbsG === b.carbsG && a.fatG === b.fatG

export const repairTemplateFixedMacros = internalMutation({
  args: { dryRun: v.boolean(), cursor: v.optional(v.string()) },
  returns: v.object({
    isDone: v.boolean(),
    continueCursor: v.string(),
    items: v.array(
      v.object({
        mealId: v.id('meals'),
        itemId: v.id('mealItems'),
        multiplier: v.number(),
      }),
    ),
  }),
  handler: async (ctx, { dryRun, cursor }) => {
    // Every household's templates, in index order.
    const page = await ctx.db
      .query('mealTemplates')
      .withIndex('by_householdId_and_name')
      .paginate({ numItems: TEMPLATES_PER_BATCH, cursor: cursor ?? null })
    const found = new Map<
      Id<'mealItems'>,
      { item: Doc<'mealItems'>; multiplier: number; macros: Grams }
    >()
    for (const template of page.page)
      for (const templateItem of template.items) {
        if (templateItem.sourceType !== 'fixedCalories') continue
        const macros = templateItem.macros
        if (!macros || templateItem.calories <= 0) continue
        const logged = await ctx.db
          .query('mealItems')
          .withIndex('by_householdId_and_nameSnapshot', (q) =>
            q
              .eq('householdId', template.householdId)
              .eq('nameSnapshot', templateItem.name),
          )
          .take(ITEMS_PER_NAME)
        for (const item of logged) {
          if (
            item.sourceType !== 'fixedCalories' ||
            !item.macrosSnapshot ||
            item._creationTime < template._creationTime ||
            item.caloriesSnapshot === templateItem.calories ||
            !sameGrams(item.macrosSnapshot, macros)
          )
            continue
          const multiplier = item.caloriesSnapshot / templateItem.calories
          // The preview scaled the serving count by the same multiple.
          if (
            templateItem.servingCount !== undefined &&
            item.servingCount !== undefined &&
            Math.abs(
              item.servingCount - templateItem.servingCount * multiplier,
            ) > 1e-6
          )
            continue
          const meal = await ctx.db.get(item.mealId)
          // Templates are previewed only by assistants.
          if (!meal || meal.source === 'web') continue
          found.set(item._id, {
            item,
            multiplier,
            macros: scaleMacros(macros, multiplier),
          })
        }
      }
    if (!dryRun) {
      const meals = new Set<Id<'meals'>>()
      for (const { item, macros } of found.values()) {
        await ctx.db.patch(item._id, { macrosSnapshot: macros })
        meals.add(item.mealId)
      }
      for (const mealId of meals) {
        const meal = await ctx.db.get(mealId)
        if (!meal) continue
        const items = await ctx.db
          .query('mealItems')
          .withIndex('by_householdId_and_mealId', (q) =>
            q.eq('householdId', meal.householdId).eq('mealId', mealId),
          )
          .take(meal.itemCount)
        await ctx.db.patch(mealId, { macros: sumMealItemMacros(items) })
        await refreshDailySummary(
          ctx.db,
          { householdId: meal.householdId, userId: meal.ownerUserId },
          { personId: meal.personId, eatenOn: meal.eatenOn },
          Date.now(),
        )
      }
      if (!page.isDone)
        await ctx.scheduler.runAfter(
          0,
          internal.migrations.repairTemplateFixedMacros,
          { dryRun, cursor: page.continueCursor },
        )
    }
    return {
      isDone: page.isDone,
      continueCursor: page.continueCursor,
      items: [...found.values()].map(({ item, multiplier }) => ({
        mealId: item.mealId,
        itemId: item._id,
        multiplier,
      })),
    }
  },
})
