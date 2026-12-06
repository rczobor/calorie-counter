import { v } from 'convex/values'
import type { Doc, Id } from './_generated/dataModel'
import { internalMutation, internalQuery } from './_generated/server'
import { scaleMacros } from './lib/macros'
import { macroGramsValidator } from './validators'
import { refreshDailySummary, sumMealItemMacros } from './nutrition'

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

const TEMPLATES_PER_BATCH = 20
const ITEMS_PER_NAME = 500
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
    // Every household's templates, in index order.
    const page = await ctx.db
      .query('mealTemplates')
      .withIndex('by_householdId_and_name')
      .paginate({ numItems: TEMPLATES_PER_BATCH, cursor: cursor ?? null })
    const found = new Map<
      Id<'mealItems'>,
      {
        item: Doc<'mealItems'>
        macros: Grams
        multiplier: number
        meal: Doc<'meals'>
        template: string
      }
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
            macros: item.macrosSnapshot,
            multiplier,
            meal,
            template: template.name,
          })
        }
      }
    return {
      isDone: page.isDone,
      continueCursor: page.continueCursor,
      items: [...found.values()].map(
        ({ item, macros, multiplier, meal, template }) => ({
          itemId: item._id,
          macros: {
            proteinG: macros.proteinG,
            carbsG: macros.carbsG,
            fatG: macros.fatG,
          },
          multiplier,
          mealId: meal._id,
          eatenOn: meal.eatenOn,
          name: item.nameSnapshot,
          calories: item.caloriesSnapshot,
          template,
        }),
      ),
    }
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
      await ctx.db.patch(mealId, { macros: sumMealItemMacros(mealItems) })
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
