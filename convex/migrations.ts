import { v } from 'convex/values'
import type { Doc, Id } from './_generated/dataModel'
import { internalMutation, internalQuery } from './_generated/server'
import { scaleMacros } from './lib/macros'
import { macroGramsValidator } from './validators'
import {
  nextEditRevision,
  refreshDailySummary,
  sumMealItemMacros,
} from './nutrition'

// One-off repair. Before the fix, an assistant's template preview with a
// portion multiplier scaled a fixed item's calories but kept the template's
// whole-item macros, so those meals under- or over-count macros. An affected
// item still has the template item's name and exact macros, with calories at
// a multiple of the template's. A meal logged separately can look the same,
// so the finder only lists candidates, and the repair changes only the items
// a person checked and passes back. Remove in the next cleanup.
//
// List, repeating with continueCursor until isDone:
//   pnpm exec convex run --prod migrations:findTemplateFixedMacros '{}'
// Repair the checked items, passing their rows from the list unchanged:
//   pnpm exec convex run --prod migrations:repairTemplateFixedMacros '{"items":[...]}'

const ITEMS_PER_BATCH = 200
const TEMPLATES_PER_HOUSEHOLD = 1000
const MAX_REPAIRS = 100

type Grams = Doc<'mealItems'>['macrosSnapshot'] & {}

const sameGrams = (a: Grams, b: Grams) =>
  a.proteinG === b.proteinG && a.carbsG === b.carbsG && a.fatG === b.fatG

const candidate = v.object({
  itemId: v.id('mealItems'),
  // The item as listed, so a rerun or a later edit leaves it alone.
  name: v.string(),
  calories: v.number(),
  macros: macroGramsValidator,
  multiplier: v.number(),
})

// The template fixed item a logged item looks scaled from, if any.
function scaledFrom(item: Doc<'mealItems'>, template: Doc<'mealTemplates'>) {
  const macros = item.macrosSnapshot
  if (!macros || item._creationTime < template._creationTime) return
  for (const templateItem of template.items) {
    if (
      templateItem.sourceType !== 'fixedCalories' ||
      templateItem.name !== item.nameSnapshot ||
      !templateItem.macros ||
      templateItem.calories <= 0 ||
      item.caloriesSnapshot === templateItem.calories ||
      !sameGrams(macros, templateItem.macros)
    )
      continue
    const multiplier = item.caloriesSnapshot / templateItem.calories
    // The preview scaled the serving count by the same multiple.
    if (
      templateItem.servingCount !== undefined &&
      item.servingCount !== undefined &&
      Math.abs(item.servingCount - templateItem.servingCount * multiplier) >
        1e-6
    )
      continue
    return { macros, multiplier }
  }
}

export const findTemplateFixedMacros = internalQuery({
  args: { cursor: v.optional(v.string()) },
  returns: v.object({
    isDone: v.boolean(),
    continueCursor: v.string(),
    items: v.array(
      candidate.extend({
        mealId: v.id('meals'),
        eatenOn: v.string(),
        template: v.string(),
      }),
    ),
  }),
  handler: async (ctx, { cursor }) => {
    // Every logged item, in index order, so following the cursor covers all.
    const page = await ctx.db
      .query('mealItems')
      .withIndex('by_householdId_and_nameSnapshot')
      .paginate({ numItems: ITEMS_PER_BATCH, cursor: cursor ?? null })
    const templatesByHousehold = new Map<
      Id<'households'>,
      Doc<'mealTemplates'>[]
    >()
    const items = []
    for (const item of page.page) {
      if (item.sourceType !== 'fixedCalories' || !item.macrosSnapshot) continue
      let templates = templatesByHousehold.get(item.householdId)
      if (!templates) {
        templates = await ctx.db
          .query('mealTemplates')
          .withIndex('by_householdId_and_name', (q) =>
            q.eq('householdId', item.householdId),
          )
          .take(TEMPLATES_PER_HOUSEHOLD)
        if (templates.length === TEMPLATES_PER_HOUSEHOLD)
          throw new Error(
            `Household ${item.householdId} has too many templates.`,
          )
        templatesByHousehold.set(item.householdId, templates)
      }
      for (const template of templates) {
        const match = scaledFrom(item, template)
        if (!match) continue
        const meal = await ctx.db.get(item.mealId)
        // Templates are previewed only by assistants.
        if (meal && meal.source !== 'web')
          items.push({
            itemId: item._id,
            name: item.nameSnapshot,
            calories: item.caloriesSnapshot,
            macros: {
              proteinG: match.macros.proteinG,
              carbsG: match.macros.carbsG,
              fatG: match.macros.fatG,
            },
            multiplier: match.multiplier,
            mealId: meal._id,
            eatenOn: meal.eatenOn,
            template: template.name,
          })
        break
      }
    }
    return { isDone: page.isDone, continueCursor: page.continueCursor, items }
  },
})

export const repairTemplateFixedMacros = internalMutation({
  // Rows from findTemplateFixedMacros; extra fields are ignored.
  args: {
    items: v.array(
      candidate.extend({
        mealId: v.optional(v.id('meals')),
        eatenOn: v.optional(v.string()),
        template: v.optional(v.string()),
      }),
    ),
  },
  returns: v.object({ repaired: v.number(), skipped: v.number() }),
  handler: async (ctx, { items }) => {
    if (items.length > MAX_REPAIRS)
      throw new Error(`Repair at most ${MAX_REPAIRS} items at a time.`)
    const meals = new Set<Id<'meals'>>()
    let skipped = 0
    for (const { itemId, name, calories, macros, multiplier } of items) {
      const item = await ctx.db.get(itemId)
      if (
        item?.sourceType !== 'fixedCalories' ||
        !item.macrosSnapshot ||
        item.nameSnapshot !== name ||
        item.caloriesSnapshot !== calories ||
        !sameGrams(item.macrosSnapshot, macros) ||
        !(multiplier > 0)
      ) {
        skipped += 1
        continue
      }
      await ctx.db.patch(itemId, {
        macrosSnapshot: scaleMacros(macros, multiplier),
      })
      meals.add(item.mealId)
    }
    for (const mealId of meals) {
      const meal = await ctx.db.get(mealId)
      if (!meal) continue
      const mealItems = await ctx.db
        .query('mealItems')
        .withIndex('by_householdId_and_mealId', (q) =>
          q.eq('householdId', meal.householdId).eq('mealId', mealId),
        )
        .take(meal.itemCount)
      // A new revision makes an editor opened before the repair refresh
      // instead of saving the old macros back.
      await ctx.db.patch(mealId, {
        macros: sumMealItemMacros(mealItems),
        editRevision: nextEditRevision(meal, 'Meal'),
      })
      await refreshDailySummary(
        ctx.db,
        { householdId: meal.householdId, userId: meal.ownerUserId },
        { personId: meal.personId, eatenOn: meal.eatenOn },
        Date.now(),
      )
    }
    return { repaired: items.length - skipped, skipped }
  },
})
