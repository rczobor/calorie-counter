import {
  mutation,
  type DatabaseReader,
  type DatabaseWriter,
  type MutationCtx,
} from './_generated/server'
import type { Doc, Id } from './_generated/dataModel'
import type { WithoutSystemFields } from 'convex/server'
import { v, type Infer } from 'convex/values'
import {
  groupScopeValidator,
  mealEvidenceFields,
  foodIdentityValidator,
  historicalMealItemInput,
  nutritionUnitValidator,
  nutritionProvenanceValidator,
  expectedNutritionSnapshotValidator,
  energyProfileValidator,
  goalPlanValidator,
  macroGoalsValidator,
  macroGramsValidator,
  mealSourceValidator,
} from './validators'
import {
  combineMacroTotals,
  normalizeMacroGrams,
  macroGrams,
  normalizeMacroGoals,
  resolveInputMacros,
  sameMacroGoals,
  scaleMacros,
  sameMacroGrams,
  scaleOptionalMacros,
  settleMacroTotals,
  type MacroGrams,
  type MacroTotals,
} from './lib/macros'
import {
  assertOwnedOrThrow,
  type AuthenticatedOwner,
  findLinkedPerson,
  isOwnedBy,
  ownerFields,
  requireAuthenticatedHousehold,
} from './lib/auth'
import {
  assertArrayLimit,
  assertNonEmpty,
  assertNonNegative,
  assertPositive,
  assertSafeTimestamp,
  DomainError,
  isAfterTodayEverywhere,
  MAX_CHILD_ROWS,
  MAX_DESCRIPTION_LENGTH,
  MAX_INSTRUCTIONS_LENGTH,
  MAX_NAME_LENGTH,
  MAX_NOTES_LENGTH,
  MAX_RELATED_ROWS,
  normalizeKcalPer100,
  normalizeNullableText,
  normalizeOptionalText,
  normalizeRequiredDate,
  normalizeTodayDate,
  normalizeRequiredText,
  type NutritionUnit,
} from './lib/validation'
import { assertCanArchive, assertCanChangeGoal } from './lib/personPrivacy'
import { weightEntriesForPerson } from './weight'
import {
  energyPlanProblem,
  type EnergyProfile,
  type GoalPlan,
} from './lib/energy'

const optionalNullableStringValidator = v.optional(
  v.union(v.string(), v.null()),
)
const MAX_INGREDIENT_LINES = MAX_CHILD_ROWS

const cookedFoodWriteResultValidator = v.object({
  cookedFoodId: v.id('cookedFoods'),
  editRevision: v.number(),
  cookedFoodIngredientIds: v.array(v.id('cookedFoodIngredients')),
  recipeId: v.optional(v.id('recipes')),
  recipeVersionId: v.optional(v.id('recipeVersions')),
})

type ExpectedNutritionSnapshot = {
  name: string
  kcalPer100: number
  kcalBasisUnit: NutritionUnit
  ignoreCalories: boolean
}

function assertFiniteDerived(value: number, fieldName: string) {
  if (!Number.isFinite(value)) {
    throw new Error(`${fieldName} exceeds the supported numeric range.`)
  }
  return value
}

function assertSafeDerivedInteger(value: number, fieldName: string) {
  if (!Number.isSafeInteger(value)) {
    throw new Error(`${fieldName} exceeds the supported integer range.`)
  }
  return value
}

function normalizeOptionalPositive(
  value: number | undefined,
  fieldName: string,
) {
  if (value === undefined) {
    return undefined
  }
  assertPositive(value, fieldName)
  return value
}

function assertExpectedIdSet(
  expectedIds: readonly string[],
  actualIds: readonly string[],
  itemName: string,
) {
  const expected = new Set(expectedIds)
  const actual = new Set(actualIds)
  if (
    expected.size !== expectedIds.length ||
    expected.size !== actual.size ||
    [...expected].some((id) => !actual.has(id))
  ) {
    throw new Error(
      `${itemName} changed since editing began. Refresh and try again.`,
    )
  }
}

export function getEditRevision(
  record: { editRevision?: number },
  itemName: string,
) {
  const revision = record.editRevision ?? 0
  if (!Number.isSafeInteger(revision) || revision < 0) {
    throw new Error(`${itemName} has an invalid edit revision.`)
  }
  return revision
}

export function assertExpectedEditRevision(
  record: { editRevision?: number },
  expectedRevision: number,
  itemName: string,
) {
  if (
    !Number.isSafeInteger(expectedRevision) ||
    expectedRevision < 0 ||
    expectedRevision !== getEditRevision(record, itemName)
  ) {
    throw new Error(
      `${itemName} changed since editing began. Refresh and try again.`,
    )
  }
}

export function nextEditRevision(
  record: { editRevision?: number },
  itemName: string,
) {
  return assertSafeDerivedInteger(
    getEditRevision(record, itemName) + 1,
    `${itemName} edit revision`,
  )
}

function assertExpectedNutritionSnapshot(
  expected: ExpectedNutritionSnapshot | undefined,
  actual: ExpectedNutritionSnapshot,
  itemName: string,
) {
  if (
    !expected ||
    expected.name !== actual.name ||
    expected.kcalPer100 !== actual.kcalPer100 ||
    expected.kcalBasisUnit !== actual.kcalBasisUnit ||
    expected.ignoreCalories !== actual.ignoreCalories
  ) {
    throw new Error(
      `${itemName} changed since it was added. Refresh it and try again.`,
    )
  }
}

function normalizeInputNotes(
  value: string | null | undefined,
  existing?: string,
) {
  if (value === undefined || value === existing) {
    return existing
  }
  return normalizeNullableText(value, 'Item notes', MAX_NOTES_LENGTH)
}

const recipeIngredientValidator = v.union(
  v.object({
    sourceType: v.literal('ingredient'),
    existingRecipeVersionIngredientId: v.optional(
      v.id('recipeVersionIngredients'),
    ),
    ingredientId: v.id('ingredients'),
    expectedSnapshot: v.optional(expectedNutritionSnapshotValidator),
    referenceAmount: v.number(),
    referenceUnit: nutritionUnitValidator,
    nutritionProvenance: v.optional(nutritionProvenanceValidator),
    notes: optionalNullableStringValidator,
  }),
  v.object({
    sourceType: v.literal('custom'),
    existingRecipeVersionIngredientId: v.optional(
      v.id('recipeVersionIngredients'),
    ),
    ingredientId: v.optional(v.id('ingredients')),
    name: v.string(),
    kcalPer100: v.number(),
    kcalBasisUnit: v.optional(nutritionUnitValidator),
    ignoreCalories: v.boolean(),
    referenceAmount: v.number(),
    referenceUnit: nutritionUnitValidator,
    saveToCatalog: v.optional(v.boolean()),
    nutritionProvenance: v.optional(nutritionProvenanceValidator),
    notes: optionalNullableStringValidator,
  }),
)

export const cookedFoodIngredientValidator = v.union(
  v.object({
    sourceType: v.literal('ingredient'),
    existingCookedFoodIngredientId: v.optional(v.id('cookedFoodIngredients')),
    ingredientId: v.id('ingredients'),
    expectedSnapshot: v.optional(expectedNutritionSnapshotValidator),
    referenceAmount: v.number(),
    referenceUnit: nutritionUnitValidator,
    countedAmount: v.optional(v.number()),
    nutritionProvenance: v.optional(nutritionProvenanceValidator),
    notes: optionalNullableStringValidator,
  }),
  v.object({
    sourceType: v.literal('custom'),
    existingCookedFoodIngredientId: v.optional(v.id('cookedFoodIngredients')),
    ingredientId: v.optional(v.id('ingredients')),
    name: v.string(),
    kcalPer100: v.number(),
    kcalBasisUnit: v.optional(nutritionUnitValidator),
    ignoreCalories: v.boolean(),
    referenceAmount: v.number(),
    referenceUnit: nutritionUnitValidator,
    countedAmount: v.optional(v.number()),
    saveToCatalog: v.optional(v.boolean()),
    // Per 100 of kcalBasisUnit; null clears them.
    macros: v.optional(v.union(macroGramsValidator, v.null())),
    nutritionProvenance: v.optional(nutritionProvenanceValidator),
    notes: optionalNullableStringValidator,
  }),
)

const cookedFoodRecipeDraftValidator = v.object({
  name: v.string(),
  description: v.optional(v.string()),
  instructions: v.optional(v.string()),
  notes: v.optional(v.string()),
})

export const mealItemInputValidator = v.union(
  historicalMealItemInput,
  v.object({
    sourceType: v.literal('ingredient'),
    existingMealItemId: v.optional(v.id('mealItems')),
    ...mealEvidenceFields,
    ingredientId: v.id('ingredients'),
    expectedSnapshot: v.optional(expectedNutritionSnapshotValidator),
    consumedWeightGrams: v.number(),
    nutritionProvenance: v.optional(nutritionProvenanceValidator),
    notes: optionalNullableStringValidator,
  }),
  v.object({
    sourceType: v.literal('customByWeight'),
    existingMealItemId: v.optional(v.id('mealItems')),
    ...mealEvidenceFields,
    ingredientId: v.optional(v.id('ingredients')),
    name: v.string(),
    kcalPer100: v.number(),
    kcalBasisUnit: v.optional(v.literal('g')),
    ignoreCalories: v.boolean(),
    consumedWeightGrams: v.number(),
    saveToCatalog: v.optional(v.boolean()),
    // Per 100 g; null clears them.
    macros: v.optional(v.union(macroGramsValidator, v.null())),
    nutritionProvenance: v.optional(nutritionProvenanceValidator),
    notes: optionalNullableStringValidator,
  }),
  v.object({
    sourceType: v.literal('cookedFood'),
    existingMealItemId: v.optional(v.id('mealItems')),
    ...mealEvidenceFields,
    cookedFoodId: v.id('cookedFoods'),
    expectedSnapshot: v.optional(expectedNutritionSnapshotValidator),
    consumedWeightGrams: v.number(),
    nutritionProvenance: v.optional(nutritionProvenanceValidator),
    notes: optionalNullableStringValidator,
  }),
  v.object({
    sourceType: v.literal('fixedCalories'),
    existingMealItemId: v.optional(v.id('mealItems')),
    ...mealEvidenceFields,
    name: v.string(),
    calories: v.number(),
    // For the whole item; null clears them.
    macros: v.optional(v.union(macroGramsValidator, v.null())),
    nutritionProvenance: v.optional(nutritionProvenanceValidator),
    notes: optionalNullableStringValidator,
  }),
)

type RecipeIngredientSnapshotBase = {
  nutritionProvenance?: NutritionProvenance
  ingredientNameSnapshot: string
  kcalPer100Snapshot: number
  kcalBasisUnitSnapshot: NutritionUnit
  ignoreCaloriesSnapshot: boolean
  referenceAmount: number
  referenceUnit: NutritionUnit
  notes?: string
}

type RecipeIngredientSnapshot =
  | (RecipeIngredientSnapshotBase & {
      sourceType: 'ingredient'
      ingredientId: Id<'ingredients'>
    })
  | (RecipeIngredientSnapshotBase & {
      sourceType: 'custom'
      ingredientId?: Id<'ingredients'>
    })

type NutritionProvenance = Infer<typeof nutritionProvenanceValidator>

export function normalizeNutritionProvenance(
  value: NutritionProvenance | undefined,
) {
  if (!value) return undefined
  return {
    ...(value.kind ? { kind: value.kind } : {}),
    ...(value.origin ? { origin: value.origin } : {}),
    ...(value.verifiedOn
      ? {
          verifiedOn: normalizeRequiredDate(
            value.verifiedOn,
            'Source verification date',
          ),
        }
      : {}),
    source: normalizeRequiredText(
      value.source,
      'Estimate source',
      MAX_NAME_LENGTH,
    ),
    assumptions: normalizeRequiredText(
      value.assumptions,
      'Estimate assumptions',
      MAX_NOTES_LENGTH,
    ),
  }
}

export function combineNutritionProvenance(
  source: NutritionProvenance | undefined,
  supplied: NutritionProvenance | undefined,
): NutritionProvenance | undefined {
  const original = normalizeNutritionProvenance(source)
  const addition = normalizeNutritionProvenance(supplied)
  if (!original) return addition
  if (
    !addition ||
    (original.source === addition.source &&
      original.assumptions === addition.assumptions &&
      original.kind === addition.kind)
  )
    return original
  const kind =
    original.kind === 'provided' && addition.kind === 'provided'
      ? 'provided'
      : 'estimate'
  // UI edits send the saved aggregate back. Keep its existing components instead
  // of nesting the same source/portion again on every save.
  if (
    addition.source === 'Food and portion provenance' &&
    addition.assumptions.startsWith(
      `${original.source}: ${original.assumptions}; `,
    )
  )
    return { ...addition, kind }
  if (
    original.source === 'Food and portion provenance' &&
    original.assumptions.endsWith(
      `; ${addition.source}: ${addition.assumptions}`,
    )
  )
    return { ...original, kind }
  return normalizeNutritionProvenance({
    kind,
    source: 'Food and portion provenance',
    assumptions: `${original.source}: ${original.assumptions}; ${addition.source}: ${addition.assumptions}`,
  })
}

export function summarizeEstimates(
  values: Array<{ nutritionProvenance?: NutritionProvenance }>,
) {
  const estimates = values.flatMap((value) =>
    value.nutritionProvenance ? [value.nutritionProvenance] : [],
  )
  if (estimates.length === 0) return undefined
  const allProvided = estimates.every((value) => value.kind === 'provided')
  return {
    ...(allProvided ? { kind: 'provided' as const } : {}),
    source: allProvided
      ? 'Ingredient nutrition sources'
      : 'Estimated ingredients',
    assumptions: estimates
      .map((estimate) => `${estimate.source}: ${estimate.assumptions}`)
      .join('; ')
      .slice(0, MAX_NOTES_LENGTH),
  }
}

type CookedIngredientSnapshotBase = {
  nutritionProvenance?: NutritionProvenance
  existingCookedFoodIngredientId?: Id<'cookedFoodIngredients'>
  ingredientNameSnapshot: string
  referenceAmount: number
  referenceUnit: NutritionUnit
  countedAmount?: number
  ingredientKcalPer100Snapshot: number
  ingredientKcalBasisUnitSnapshot: NutritionUnit
  ignoreCaloriesSnapshot: boolean
  ingredientCaloriesSnapshot: number
  macrosSnapshot?: MacroGrams
  notes?: string
}

type CookedIngredientSnapshot =
  | (CookedIngredientSnapshotBase & {
      sourceType: 'ingredient'
      ingredientId: Id<'ingredients'>
    })
  | (CookedIngredientSnapshotBase & {
      sourceType: 'custom'
      ingredientId?: Id<'ingredients'>
    })

type WeightedMealItemSnapshot = {
  foodIdentity?: Infer<typeof foodIdentityValidator>
  servingCount?: number
  nutritionProvenance?: NutritionProvenance
  nameSnapshot: string
  consumedWeightGrams: number
  kcalPer100Snapshot: number
  kcalBasisUnitSnapshot: NutritionUnit
  ignoreCaloriesSnapshot: boolean
  caloriesSnapshot: number
  macrosSnapshot?: MacroGrams
  notes?: string
}

type MealItemSnapshot =
  | (WeightedMealItemSnapshot & {
      sourceType: 'ingredient'
      ingredientId: Id<'ingredients'>
    })
  | (Omit<WeightedMealItemSnapshot, 'kcalBasisUnitSnapshot'> & {
      sourceType: 'customByWeight'
      ingredientId?: Id<'ingredients'>
      kcalBasisUnitSnapshot: 'g'
    })
  | (WeightedMealItemSnapshot & {
      sourceType: 'cookedFood'
      cookedFoodId: Id<'cookedFoods'>
    })
  | {
      sourceType: 'fixedCalories'
      foodIdentity?: Infer<typeof foodIdentityValidator>
      servingCount?: number
      nutritionProvenance?: NutritionProvenance
      nameSnapshot: string
      caloriesSnapshot: number
      macrosSnapshot?: MacroGrams
      notes?: string
    }

function getIngredientKcalPer100(ingredient: { kcalPer100: number }) {
  return normalizeKcalPer100(ingredient.kcalPer100, {
    allowZero: true,
    fieldName: 'Ingredient kcal/100',
  })
}

async function assertGroupForScope(
  db: DatabaseWriter,
  owner: AuthenticatedOwner,
  groupId: Id<'foodGroups'> | undefined,
  appliesTo: 'ingredient' | 'cookedFood',
  allowArchivedGroupId?: Id<'foodGroups'>,
) {
  if (!groupId) {
    return
  }
  const group = await db.get(groupId)
  if (
    !isOwnedBy(group, owner) ||
    group.appliesTo !== appliesTo ||
    (group.archived && group._id !== allowArchivedGroupId)
  ) {
    throw new Error(
      `One or more groups are missing or do not apply to ${appliesTo === 'ingredient' ? 'ingredients' : 'cooked foods'}.`,
    )
  }
}

async function assertOwnedIngredientLink(
  db: DatabaseWriter,
  owner: AuthenticatedOwner,
  ingredientId: Id<'ingredients'> | undefined,
  options?: {
    allowArchivedIngredientId?: Id<'ingredients'>
    allowArchivedIngredientCounts?: Map<Id<'ingredients'>, number>
  },
) {
  if (!ingredientId) {
    return undefined
  }
  const ingredient = await db.get(ingredientId)
  if (!isOwnedBy(ingredient, owner)) {
    throw new Error('Linked ingredient not found.')
  }
  if (ingredient.archived) {
    if (ingredient._id === options?.allowArchivedIngredientId) {
      return ingredient._id
    }
    const remaining =
      options?.allowArchivedIngredientCounts?.get(ingredient._id) ?? 0
    if (remaining < 1) {
      throw new Error('Linked ingredient not found.')
    }
    options?.allowArchivedIngredientCounts?.set(ingredient._id, remaining - 1)
  }
  return ingredient._id
}

function scaleHistoricalCalories(
  snapshot: { consumedWeightGrams: number; caloriesSnapshot: number },
  consumedWeightGrams: number,
) {
  return assertFiniteDerived(
    snapshot.consumedWeightGrams > 0
      ? (snapshot.caloriesSnapshot * consumedWeightGrams) /
          snapshot.consumedWeightGrams
      : snapshot.caloriesSnapshot,
    'Meal item calories',
  )
}

export async function resolveRecipeLink(
  db: DatabaseWriter,
  owner: AuthenticatedOwner,
  recipeId?: Id<'recipes'>,
  recipeVersionId?: Id<'recipeVersions'>,
  allowArchivedRecipeId?: Id<'recipes'>,
  allowArchivedRecipeVersionId?: Id<'recipeVersions'>,
) {
  const recipe = recipeId
    ? assertOwnedOrThrow(await db.get(recipeId), owner, 'Recipe not found.')
    : undefined
  const recipeVersion = recipeVersionId
    ? assertOwnedOrThrow(
        await db.get(recipeVersionId),
        owner,
        'Recipe version not found.',
      )
    : undefined
  if (recipe && recipeVersion && recipeVersion.recipeId !== recipe._id) {
    throw new Error('Recipe version does not belong to the selected recipe.')
  }
  const resolvedRecipeId = recipe?._id ?? recipeVersion?.recipeId
  const resolvedRecipe =
    recipe ??
    (resolvedRecipeId
      ? assertOwnedOrThrow(
          await db.get(resolvedRecipeId),
          owner,
          'Recipe not found.',
        )
      : undefined)
  if (
    resolvedRecipe?.archived &&
    (resolvedRecipe._id !== allowArchivedRecipeId ||
      recipeVersion?._id !== allowArchivedRecipeVersionId)
  ) {
    throw new Error('Recipe not found.')
  }
  return {
    recipeId: resolvedRecipeId,
    recipeVersionId: recipeVersion?._id,
  }
}

async function saveCustomIngredientToCatalog(
  db: DatabaseWriter,
  owner: AuthenticatedOwner,
  createdIngredientByKey: Map<string, Promise<Id<'ingredients'>>>,
  now: number,
  customIngredient: {
    name: string
    kcalPer100: number
    kcalBasisUnit: NutritionUnit
    ignoreCalories: boolean
  },
) {
  const normalizedKcalPer100 = normalizeKcalPer100(
    customIngredient.kcalPer100,
    {
      allowZero: customIngredient.ignoreCalories,
      fieldName: 'Custom ingredient kcal/100',
    },
  )
  const dedupeKey = [
    customIngredient.name.toLowerCase(),
    String(normalizedKcalPer100),
    customIngredient.kcalBasisUnit,
    customIngredient.ignoreCalories ? 'ignore' : 'count',
  ].join('::')

  const cachedIngredientId = createdIngredientByKey.get(dedupeKey)
  if (cachedIngredientId) {
    return await cachedIngredientId
  }

  const ingredientId = db.insert('ingredients', {
    ...ownerFields(owner),
    name: customIngredient.name,
    brand: undefined,
    kcalPer100: normalizedKcalPer100,
    kcalBasisUnit: customIngredient.kcalBasisUnit,
    ignoreCalories: customIngredient.ignoreCalories,
    editRevision: 0,
    groupId: undefined,
    notes: undefined,
    archived: false,
    createdAt: now,
  })
  createdIngredientByKey.set(dedupeKey, ingredientId)
  return await ingredientId
}

export async function buildCookedFoodNutrition(
  db: DatabaseWriter,
  owner: AuthenticatedOwner,
  ingredients: Array<Infer<typeof cookedFoodIngredientValidator>>,
  finishedWeightGrams: number,
  options?: {
    persistAllCustomIngredients?: boolean
    existingIngredientsById?: ReadonlyMap<
      Id<'cookedFoodIngredients'>,
      Doc<'cookedFoodIngredients'>
    >
  },
) {
  assertPositive(finishedWeightGrams, 'Finished weight')
  if (ingredients.length === 0) {
    throw new Error('At least one ingredient is required.')
  }
  assertArrayLimit(ingredients, MAX_INGREDIENT_LINES, 'Ingredients')
  const requestedExistingIds = ingredients.flatMap((ingredient) =>
    ingredient.existingCookedFoodIngredientId
      ? [ingredient.existingCookedFoodIngredientId]
      : [],
  )
  if (new Set(requestedExistingIds).size !== requestedExistingIds.length) {
    throw new Error('Cooked ingredient references must be unique.')
  }
  for (const existingIngredientId of requestedExistingIds) {
    if (!options?.existingIngredientsById?.has(existingIngredientId)) {
      throw new Error('Existing cooked ingredient not found.')
    }
  }

  const now = Date.now()
  const createdIngredientByKey = new Map<string, Promise<Id<'ingredients'>>>()
  const persistAllCustomIngredients =
    options?.persistAllCustomIngredients ?? false
  let totalRawWeightGrams = 0
  let totalCalories = 0
  // A batch has macros only when every line that adds calories has them.
  let totalMacros: MacroGrams | undefined = { proteinG: 0, carbsG: 0, fatG: 0 }
  const addLineMacros = (
    macros: MacroGrams | undefined,
    countedAmount: number | undefined,
    ignoreCalories: boolean,
  ) => {
    if (ignoreCalories || countedAmount === undefined || !totalMacros) return
    const added = macros && scaleMacros(macros, countedAmount / 100)
    totalMacros = added && {
      proteinG: totalMacros.proteinG + added.proteinG,
      carbsG: totalMacros.carbsG + added.carbsG,
      fatG: totalMacros.fatG + added.fatG,
    }
  }
  const ingredientSnapshots: CookedIngredientSnapshot[] = []
  for (const line of ingredients) {
    assertPositive(line.referenceAmount, 'Ingredient amount')
    if (line.sourceType === 'ingredient') {
      const existing = line.existingCookedFoodIngredientId
        ? options?.existingIngredientsById?.get(
            line.existingCookedFoodIngredientId,
          )
        : undefined
      if (existing) {
        if (
          existing.sourceType !== 'ingredient' ||
          existing.ingredientId !== line.ingredientId
        ) {
          throw new Error(
            'Existing cooked ingredient does not match ingredient.',
          )
        }
        const countedAmount = normalizeOptionalPositive(
          line.countedAmount,
          'Counted amount',
        )
        if (!existing.ignoreCaloriesSnapshot) {
          assertPositive(countedAmount ?? NaN, 'Counted amount')
        }
        if (countedAmount !== undefined) {
          if (existing.ingredientKcalBasisUnitSnapshot === 'g') {
            totalRawWeightGrams = assertFiniteDerived(
              totalRawWeightGrams + countedAmount,
              'Cooked food raw weight',
            )
          }
        }
        const ingredientCalories = assertFiniteDerived(
          existing.ignoreCaloriesSnapshot || countedAmount === undefined
            ? 0
            : existing.countedAmount && existing.countedAmount > 0
              ? (existing.ingredientCaloriesSnapshot * countedAmount) /
                existing.countedAmount
              : (countedAmount * existing.ingredientKcalPer100Snapshot) / 100,
          'Cooked ingredient calories',
        )
        totalCalories = assertFiniteDerived(
          totalCalories + ingredientCalories,
          'Cooked food total calories',
        )
        const macrosSnapshot = existing.ignoreCaloriesSnapshot
          ? undefined
          : existing.macrosSnapshot
        addLineMacros(
          macrosSnapshot,
          countedAmount,
          existing.ignoreCaloriesSnapshot,
        )
        ingredientSnapshots.push({
          existingCookedFoodIngredientId: existing._id,
          sourceType: 'ingredient',
          ingredientId: existing.ingredientId,
          ingredientNameSnapshot: existing.ingredientNameSnapshot,
          referenceAmount: line.referenceAmount,
          referenceUnit: line.referenceUnit,
          countedAmount,
          ingredientKcalPer100Snapshot: existing.ingredientKcalPer100Snapshot,
          ingredientKcalBasisUnitSnapshot:
            existing.ingredientKcalBasisUnitSnapshot,
          ignoreCaloriesSnapshot: existing.ignoreCaloriesSnapshot,
          ingredientCaloriesSnapshot: ingredientCalories,
          macrosSnapshot,
          notes: normalizeInputNotes(line.notes, existing.notes),
        })
        continue
      }
      const ingredient = await db.get(line.ingredientId)
      if (!isOwnedBy(ingredient, owner) || ingredient.archived) {
        throw new Error('One or more ingredients are missing.')
      }
      assertExpectedNutritionSnapshot(
        line.expectedSnapshot,
        {
          name: ingredient.name,
          kcalPer100: ingredient.kcalPer100,
          kcalBasisUnit: ingredient.kcalBasisUnit,
          ignoreCalories: ingredient.ignoreCalories,
        },
        'Ingredient',
      )
      const ignoreCalories = ingredient.ignoreCalories
      const ingredientKcalPer100 = getIngredientKcalPer100(ingredient)
      if (!ignoreCalories) {
        assertPositive(ingredientKcalPer100, 'Ingredient kcal/100')
        assertPositive(line.countedAmount ?? NaN, 'Counted amount')
      }
      const countedAmount = normalizeOptionalPositive(
        line.countedAmount,
        'Counted amount',
      )
      if (countedAmount !== undefined) {
        if (ingredient.kcalBasisUnit === 'g') {
          totalRawWeightGrams = assertFiniteDerived(
            totalRawWeightGrams + countedAmount,
            'Cooked food raw weight',
          )
        }
      }
      const ingredientCalories = assertFiniteDerived(
        ignoreCalories || countedAmount === undefined
          ? 0
          : (countedAmount * ingredientKcalPer100) / 100,
        'Cooked ingredient calories',
      )
      totalCalories = assertFiniteDerived(
        totalCalories + ingredientCalories,
        'Cooked food total calories',
      )
      const macrosSnapshot = ignoreCalories
        ? undefined
        : macroGrams(ingredient.macros)
      addLineMacros(macrosSnapshot, countedAmount, ignoreCalories)
      ingredientSnapshots.push({
        sourceType: 'ingredient',
        ingredientId: ingredient._id,
        ingredientNameSnapshot: ingredient.name,
        referenceAmount: line.referenceAmount,
        referenceUnit: line.referenceUnit,
        countedAmount,
        ingredientKcalPer100Snapshot: ingredientKcalPer100,
        ingredientKcalBasisUnitSnapshot: ingredient.kcalBasisUnit,
        ignoreCaloriesSnapshot: ignoreCalories,
        ingredientCaloriesSnapshot: ingredientCalories,
        macrosSnapshot,
        notes: normalizeInputNotes(line.notes),
      })
      continue
    }

    const existing = line.existingCookedFoodIngredientId
      ? options?.existingIngredientsById?.get(
          line.existingCookedFoodIngredientId,
        )
      : undefined
    if (existing) {
      if (
        existing.sourceType !== 'custom' ||
        (line.ingredientId !== undefined &&
          line.ingredientId !== existing.ingredientId)
      ) {
        throw new Error('Existing cooked ingredient does not match custom.')
      }
      assertNonEmpty(line.name, 'Custom ingredient name')
      const ingredientName = line.name.trim()
      const ignoreCalories = Boolean(line.ignoreCalories)
      const normalizedKcalPer100 = normalizeKcalPer100(line.kcalPer100, {
        allowZero: ignoreCalories,
        fieldName: 'Custom ingredient kcal/100',
      })
      const kcalBasisUnit = line.kcalBasisUnit ?? 'g'
      const countedAmount = normalizeOptionalPositive(
        line.countedAmount,
        'Counted amount',
      )
      if (!ignoreCalories) {
        assertPositive(countedAmount ?? NaN, 'Counted amount')
      }
      if (countedAmount !== undefined) {
        if (kcalBasisUnit === 'g') {
          totalRawWeightGrams = assertFiniteDerived(
            totalRawWeightGrams + countedAmount,
            'Cooked food raw weight',
          )
        }
      }
      let ingredientId = existing.ingredientId
      if (
        !ingredientId &&
        (persistAllCustomIngredients || Boolean(line.saveToCatalog))
      ) {
        ingredientId = await saveCustomIngredientToCatalog(
          db,
          owner,
          createdIngredientByKey,
          now,
          {
            name: ingredientName,
            kcalPer100: normalizedKcalPer100,
            kcalBasisUnit,
            ignoreCalories,
          },
        )
      }
      const ingredientCalories = assertFiniteDerived(
        ignoreCalories || countedAmount === undefined
          ? 0
          : (countedAmount * normalizedKcalPer100) / 100,
        'Cooked ingredient calories',
      )
      totalCalories = assertFiniteDerived(
        totalCalories + ingredientCalories,
        'Cooked food total calories',
      )
      const macrosSnapshot = resolveInputMacros(line.macros, {
        per100Grams: kcalBasisUnit === 'g',
        ignoreCalories,
        existing: {
          macros: existing.macrosSnapshot,
          caloriesUnchanged:
            normalizedKcalPer100 === existing.ingredientKcalPer100Snapshot &&
            kcalBasisUnit === existing.ingredientKcalBasisUnitSnapshot,
        },
      })
      addLineMacros(macrosSnapshot, countedAmount, ignoreCalories)
      ingredientSnapshots.push({
        existingCookedFoodIngredientId: existing._id,
        sourceType: 'custom',
        ingredientId,
        ingredientNameSnapshot: ingredientName,
        referenceAmount: line.referenceAmount,
        referenceUnit: line.referenceUnit,
        countedAmount,
        ingredientKcalPer100Snapshot: normalizedKcalPer100,
        ingredientKcalBasisUnitSnapshot: kcalBasisUnit,
        ignoreCaloriesSnapshot: ignoreCalories,
        ingredientCaloriesSnapshot: ingredientCalories,
        macrosSnapshot,
        notes: normalizeInputNotes(line.notes, existing.notes),
      })
      continue
    }

    assertNonEmpty(line.name, 'Custom ingredient name')
    const normalizedKcalPer100 = normalizeKcalPer100(line.kcalPer100, {
      allowZero: line.ignoreCalories,
      fieldName: 'Custom ingredient kcal/100',
    })
    const ingredientName = line.name.trim()
    const kcalBasisUnit = line.kcalBasisUnit ?? 'g'
    const ignoreCalories = Boolean(line.ignoreCalories)
    if (!ignoreCalories) {
      assertPositive(line.countedAmount ?? NaN, 'Counted amount')
    }
    const countedAmount = normalizeOptionalPositive(
      line.countedAmount,
      'Counted amount',
    )
    if (countedAmount !== undefined) {
      if (kcalBasisUnit === 'g') {
        totalRawWeightGrams = assertFiniteDerived(
          totalRawWeightGrams + countedAmount,
          'Cooked food raw weight',
        )
      }
    }
    const shouldSaveToCatalog =
      persistAllCustomIngredients || Boolean(line.saveToCatalog)
    let savedIngredientId = await assertOwnedIngredientLink(
      db,
      owner,
      line.ingredientId,
    )
    if (!savedIngredientId && shouldSaveToCatalog) {
      savedIngredientId = await saveCustomIngredientToCatalog(
        db,
        owner,
        createdIngredientByKey,
        now,
        {
          name: ingredientName,
          kcalPer100: normalizedKcalPer100,
          kcalBasisUnit,
          ignoreCalories,
        },
      )
    }

    const ingredientCalories = assertFiniteDerived(
      ignoreCalories || countedAmount === undefined
        ? 0
        : (countedAmount * normalizedKcalPer100) / 100,
      'Cooked ingredient calories',
    )
    totalCalories = assertFiniteDerived(
      totalCalories + ingredientCalories,
      'Cooked food total calories',
    )
    const macrosSnapshot = resolveInputMacros(line.macros, {
      per100Grams: kcalBasisUnit === 'g',
      ignoreCalories,
    })
    addLineMacros(macrosSnapshot, countedAmount, ignoreCalories)
    ingredientSnapshots.push({
      sourceType: 'custom',
      ingredientId: savedIngredientId,
      ingredientNameSnapshot: ingredientName,
      referenceAmount: line.referenceAmount,
      referenceUnit: line.referenceUnit,
      countedAmount,
      ingredientKcalPer100Snapshot: normalizedKcalPer100,
      ingredientKcalBasisUnitSnapshot: kcalBasisUnit,
      ignoreCaloriesSnapshot: ignoreCalories,
      ingredientCaloriesSnapshot: ingredientCalories,
      macrosSnapshot,
      notes: normalizeInputNotes(line.notes),
    })
  }

  for (let index = 0; index < ingredientSnapshots.length; index++) {
    const line = ingredients[index]
    const existing = line.existingCookedFoodIngredientId
      ? options?.existingIngredientsById?.get(
          line.existingCookedFoodIngredientId,
        )
      : undefined
    ingredientSnapshots[index].nutritionProvenance =
      normalizeNutritionProvenance(line.nutritionProvenance) ??
      existing?.nutritionProvenance
  }
  return {
    totalRawWeightGrams,
    totalCalories,
    kcalPer100: cookedFoodCalorieDensity(totalCalories, finishedWeightGrams),
    macros:
      totalCalories > 0
        ? scaleOptionalMacros(totalMacros, 100 / finishedWeightGrams)
        : undefined,
    ingredientSnapshots,
  }
}

async function resolveRecipeIngredientLines(
  db: DatabaseWriter,
  owner: AuthenticatedOwner,
  ingredientLines: Array<Infer<typeof recipeIngredientValidator>>,
  options?: {
    persistAllCustomIngredients?: boolean
    existingLinesById?: Map<
      Id<'recipeVersionIngredients'>,
      Doc<'recipeVersionIngredients'>
    >
    allowArchivedIngredientCounts?: Map<Id<'ingredients'>, number>
    allowArchivedCustomIngredientCounts?: Map<Id<'ingredients'>, number>
  },
) {
  if (ingredientLines.length === 0) {
    throw new Error('Recipe needs at least one ingredient.')
  }
  assertArrayLimit(ingredientLines, MAX_INGREDIENT_LINES, 'Recipe ingredients')
  const requestedExistingIds = ingredientLines.flatMap((line) =>
    line.existingRecipeVersionIngredientId
      ? [line.existingRecipeVersionIngredientId]
      : [],
  )
  if (new Set(requestedExistingIds).size !== requestedExistingIds.length) {
    throw new Error('Recipe ingredient references must be unique.')
  }
  for (const existingLineId of requestedExistingIds) {
    if (!options?.existingLinesById?.has(existingLineId)) {
      throw new Error('Existing recipe ingredient not found.')
    }
  }
  const now = Date.now()
  const persistAllCustomIngredients =
    options?.persistAllCustomIngredients ?? false
  const createdIngredientByKey = new Map<string, Promise<Id<'ingredients'>>>()
  const resolvedLines: RecipeIngredientSnapshot[] = []
  for (const line of ingredientLines) {
    assertPositive(line.referenceAmount, 'Ingredient amount')
    if (line.sourceType === 'ingredient') {
      const existing = line.existingRecipeVersionIngredientId
        ? options?.existingLinesById?.get(
            line.existingRecipeVersionIngredientId,
          )
        : undefined
      if (existing) {
        if (
          existing.sourceType !== 'ingredient' ||
          existing.ingredientId !== line.ingredientId
        ) {
          throw new Error(
            'Existing recipe ingredient does not match ingredient.',
          )
        }
        const remaining =
          options?.allowArchivedIngredientCounts?.get(existing.ingredientId) ??
          0
        if (remaining > 0) {
          options?.allowArchivedIngredientCounts?.set(
            existing.ingredientId,
            remaining - 1,
          )
        }
        resolvedLines.push({
          sourceType: 'ingredient',
          ingredientId: existing.ingredientId,
          ingredientNameSnapshot: existing.ingredientNameSnapshot,
          kcalPer100Snapshot: existing.kcalPer100Snapshot,
          kcalBasisUnitSnapshot: existing.kcalBasisUnitSnapshot,
          ignoreCaloriesSnapshot: existing.ignoreCaloriesSnapshot,
          referenceAmount: line.referenceAmount,
          referenceUnit: line.referenceUnit,
          notes: normalizeInputNotes(line.notes, existing.notes),
        })
        continue
      }
      const ingredient = await db.get(line.ingredientId)
      if (!isOwnedBy(ingredient, owner)) {
        throw new Error('One or more ingredients are missing.')
      }
      if (ingredient.archived) {
        const remaining =
          options?.allowArchivedIngredientCounts?.get(ingredient._id) ?? 0
        if (remaining < 1) {
          throw new Error('One or more ingredients are missing.')
        }
        options?.allowArchivedIngredientCounts?.set(
          ingredient._id,
          remaining - 1,
        )
      }
      assertExpectedNutritionSnapshot(
        line.expectedSnapshot,
        {
          name: ingredient.name,
          kcalPer100: ingredient.kcalPer100,
          kcalBasisUnit: ingredient.kcalBasisUnit,
          ignoreCalories: ingredient.ignoreCalories,
        },
        'Ingredient',
      )
      const ignoreCaloriesSnapshot = ingredient.ignoreCalories
      const kcalPer100Snapshot = getIngredientKcalPer100(ingredient)
      if (!ignoreCaloriesSnapshot) {
        assertPositive(kcalPer100Snapshot, 'Ingredient kcal/100')
      }
      resolvedLines.push({
        sourceType: 'ingredient',
        ingredientId: ingredient._id,
        ingredientNameSnapshot: ingredient.name,
        kcalPer100Snapshot,
        kcalBasisUnitSnapshot: ingredient.kcalBasisUnit,
        ignoreCaloriesSnapshot,
        referenceAmount: line.referenceAmount,
        referenceUnit: line.referenceUnit,
        notes: normalizeInputNotes(line.notes),
      })
      continue
    }

    const existing = line.existingRecipeVersionIngredientId
      ? options?.existingLinesById?.get(line.existingRecipeVersionIngredientId)
      : undefined
    if (existing) {
      if (
        existing.sourceType !== 'custom' ||
        existing.ingredientId !== line.ingredientId
      ) {
        throw new Error('Existing recipe ingredient does not match custom.')
      }
      if (existing.ingredientId) {
        const remaining =
          options?.allowArchivedCustomIngredientCounts?.get(
            existing.ingredientId,
          ) ?? 0
        if (remaining > 0) {
          options?.allowArchivedCustomIngredientCounts?.set(
            existing.ingredientId,
            remaining - 1,
          )
        }
      }
    }
    assertNonEmpty(line.name, 'Custom ingredient name')
    const normalizedKcalPer100 = normalizeKcalPer100(line.kcalPer100, {
      allowZero: line.ignoreCalories,
      fieldName: 'Custom ingredient kcal/100',
    })
    const ingredientName = line.name.trim()
    const kcalBasisUnit = line.kcalBasisUnit ?? 'g'
    const ignoreCalories = Boolean(line.ignoreCalories)
    const shouldSaveToCatalog =
      persistAllCustomIngredients || Boolean(line.saveToCatalog)
    let ingredientId = existing?.ingredientId
    if (!existing) {
      ingredientId = await assertOwnedIngredientLink(
        db,
        owner,
        line.ingredientId,
        {
          allowArchivedIngredientCounts:
            options?.allowArchivedCustomIngredientCounts,
        },
      )
    }
    if (!ingredientId && shouldSaveToCatalog) {
      ingredientId = await saveCustomIngredientToCatalog(
        db,
        owner,
        createdIngredientByKey,
        now,
        {
          name: ingredientName,
          kcalPer100: normalizedKcalPer100,
          kcalBasisUnit,
          ignoreCalories,
        },
      )
    }

    resolvedLines.push({
      sourceType: 'custom',
      ingredientId,
      ingredientNameSnapshot: ingredientName,
      kcalPer100Snapshot: normalizedKcalPer100,
      kcalBasisUnitSnapshot: kcalBasisUnit,
      ignoreCaloriesSnapshot: ignoreCalories,
      referenceAmount: line.referenceAmount,
      referenceUnit: line.referenceUnit,
      notes: normalizeInputNotes(line.notes, existing?.notes),
    })
  }

  return resolvedLines.map((snapshot, index) => {
    const line = ingredientLines[index]
    const existing = line.existingRecipeVersionIngredientId
      ? options?.existingLinesById?.get(line.existingRecipeVersionIngredientId)
      : undefined
    return {
      ...snapshot,
      nutritionProvenance:
        normalizeNutritionProvenance(line.nutritionProvenance) ??
        existing?.nutritionProvenance,
    }
  })
}

async function insertRecipeIngredientSnapshots(
  db: DatabaseWriter,
  owner: AuthenticatedOwner,
  recipeVersionId: Id<'recipeVersions'>,
  lines: RecipeIngredientSnapshot[],
) {
  await Promise.all(
    lines.map((line) => {
      const common = {
        ...ownerFields(owner),
        recipeVersionId,
        ingredientNameSnapshot: line.ingredientNameSnapshot,
        kcalPer100Snapshot: line.kcalPer100Snapshot,
        kcalBasisUnitSnapshot: line.kcalBasisUnitSnapshot,
        ignoreCaloriesSnapshot: line.ignoreCaloriesSnapshot,
        referenceAmount: line.referenceAmount,
        referenceUnit: line.referenceUnit,
        notes: line.notes,
        nutritionProvenance: line.nutritionProvenance,
      }
      return line.sourceType === 'ingredient'
        ? db.insert('recipeVersionIngredients', {
            ...common,
            sourceType: 'ingredient',
            ingredientId: line.ingredientId,
          })
        : db.insert('recipeVersionIngredients', {
            ...common,
            sourceType: 'custom',
            ingredientId: line.ingredientId,
          })
    }),
  )
}

async function insertCookedIngredientSnapshots(
  db: DatabaseWriter,
  owner: AuthenticatedOwner,
  cookedFoodId: Id<'cookedFoods'>,
  snapshots: CookedIngredientSnapshot[],
) {
  return await Promise.all(
    snapshots.map((snapshot) => {
      const common = {
        ...ownerFields(owner),
        cookedFoodId,
        ingredientNameSnapshot: snapshot.ingredientNameSnapshot,
        referenceAmount: snapshot.referenceAmount,
        referenceUnit: snapshot.referenceUnit,
        countedAmount: snapshot.countedAmount,
        ingredientKcalPer100Snapshot: snapshot.ingredientKcalPer100Snapshot,
        ingredientKcalBasisUnitSnapshot:
          snapshot.ingredientKcalBasisUnitSnapshot,
        ignoreCaloriesSnapshot: snapshot.ignoreCaloriesSnapshot,
        ingredientCaloriesSnapshot: snapshot.ingredientCaloriesSnapshot,
        macrosSnapshot: snapshot.macrosSnapshot,
        nutritionProvenance: snapshot.nutritionProvenance,
        notes: snapshot.notes,
      }
      return snapshot.sourceType === 'ingredient'
        ? db.insert('cookedFoodIngredients', {
            ...common,
            sourceType: 'ingredient',
            ingredientId: snapshot.ingredientId,
          })
        : db.insert('cookedFoodIngredients', {
            ...common,
            sourceType: 'custom',
            ingredientId: snapshot.ingredientId,
          })
    }),
  )
}

async function reconcileCookedIngredientSnapshots(
  db: DatabaseWriter,
  owner: AuthenticatedOwner,
  cookedFoodId: Id<'cookedFoods'>,
  existingRows: Doc<'cookedFoodIngredients'>[],
  snapshots: CookedIngredientSnapshot[],
) {
  const retainedIds = new Set(
    snapshots.flatMap((snapshot) =>
      snapshot.existingCookedFoodIngredientId
        ? [snapshot.existingCookedFoodIngredientId]
        : [],
    ),
  )
  await Promise.all(
    existingRows
      .filter((row) => !retainedIds.has(row._id))
      .map((row) => db.delete(row._id)),
  )
  return await Promise.all(
    snapshots.map(async (snapshot) => {
      const common = {
        cookedFoodId,
        ingredientNameSnapshot: snapshot.ingredientNameSnapshot,
        referenceAmount: snapshot.referenceAmount,
        referenceUnit: snapshot.referenceUnit,
        countedAmount: snapshot.countedAmount,
        ingredientKcalPer100Snapshot: snapshot.ingredientKcalPer100Snapshot,
        ingredientKcalBasisUnitSnapshot:
          snapshot.ingredientKcalBasisUnitSnapshot,
        ignoreCaloriesSnapshot: snapshot.ignoreCaloriesSnapshot,
        ingredientCaloriesSnapshot: snapshot.ingredientCaloriesSnapshot,
        macrosSnapshot: snapshot.macrosSnapshot,
        nutritionProvenance: snapshot.nutritionProvenance,
        notes: snapshot.notes,
      }
      if (snapshot.existingCookedFoodIngredientId) {
        await db.patch(
          snapshot.existingCookedFoodIngredientId,
          snapshot.sourceType === 'ingredient'
            ? {
                ...common,
                sourceType: 'ingredient',
                ingredientId: snapshot.ingredientId,
              }
            : {
                ...common,
                sourceType: 'custom',
                ingredientId: snapshot.ingredientId,
              },
        )
        return snapshot.existingCookedFoodIngredientId
      }
      return await (snapshot.sourceType === 'ingredient'
        ? db.insert('cookedFoodIngredients', {
            ...ownerFields(owner),
            ...common,
            sourceType: 'ingredient',
            ingredientId: snapshot.ingredientId,
          })
        : db.insert('cookedFoodIngredients', {
            ...ownerFields(owner),
            ...common,
            sourceType: 'custom',
            ingredientId: snapshot.ingredientId,
          }))
    }),
  )
}

export async function loadHistoricalItem(
  db: DatabaseWriter,
  owner: AuthenticatedOwner,
  itemId: Id<'mealItems'>,
) {
  const item = assertOwnedOrThrow(
    await db.get(itemId),
    owner,
    'Meal item not found.',
  )
  const meal = assertOwnedOrThrow(
    await db.get(item.mealId),
    owner,
    'Meal not found.',
  )
  if (meal.archived)
    throw new Error('Meal is archived. Restore it before reuse.')
  assertOwnedOrThrow(await db.get(meal.personId), owner, 'Person not found.')
  if ('ingredientId' in item && item.ingredientId)
    assertOwnedOrThrow(
      await db.get(item.ingredientId),
      owner,
      'Meal ingredient not found.',
    )
  if (item.sourceType === 'cookedFood')
    assertOwnedOrThrow(
      await db.get(item.cookedFoodId),
      owner,
      'Cooked food not found.',
    )
  return item
}

export function normalizeFoodIdentity(
  value: Infer<typeof foodIdentityValidator> | undefined,
) {
  if (!value) return undefined
  if (value.servingSize !== undefined)
    assertPositive(value.servingSize, 'Serving size')
  return {
    ...value,
    brand: normalizeOptionalText(value.brand, 'Brand', MAX_NAME_LENGTH),
    variant: normalizeOptionalText(
      value.variant,
      'Product variant',
      MAX_NAME_LENGTH,
    ),
    servingLabel: normalizeOptionalText(
      value.servingLabel,
      'Serving label',
      MAX_NAME_LENGTH,
    ),
  }
}

const EARLIER_LOG_CANDIDATES = 32

function sameCalorieFigure(a: number, b: number) {
  return Math.abs(a - b) <= 0.000_001 * Math.max(1, Math.abs(a))
}

// The macros an earlier log of the same food implies for this item, when its
// calories match: the same kcal/100 g, or the same calories per serving.
function earlierLogMacros(
  earlier: Doc<'mealItems'>,
  snapshot: MealItemSnapshot,
): MacroGrams | undefined {
  if (!earlier.macrosSnapshot) return undefined
  if (snapshot.sourceType === 'fixedCalories') {
    if (
      earlier.sourceType !== 'fixedCalories' ||
      earlier.caloriesSnapshot <= 0 ||
      !sameCalorieFigure(
        snapshot.caloriesSnapshot / (snapshot.servingCount ?? 1),
        earlier.caloriesSnapshot / (earlier.servingCount ?? 1),
      )
    )
      return undefined
    return normalizeMacroGrams(
      scaleMacros(
        earlier.macrosSnapshot,
        snapshot.caloriesSnapshot / earlier.caloriesSnapshot,
      ),
      { per100Grams: false },
    )
  }
  return earlier.sourceType !== 'fixedCalories' &&
    earlier.kcalBasisUnitSnapshot === 'g' &&
    !earlier.ignoreCaloriesSnapshot &&
    sameCalorieFigure(earlier.kcalPer100Snapshot, snapshot.kcalPer100Snapshot)
    ? earlier.macrosSnapshot
    : undefined
}

// Agents and quick entries often log a repeated food with calories only. The
// latest earlier log of the same food (same name, matching calories) already
// knows its macros, so a new custom or fixed item without any borrows them
// instead of leaving that part of the day uncovered.
async function withEarlierLogMacros(
  earlierLogs: (name: string) => Promise<Array<Doc<'mealItems'>>>,
  item: Infer<typeof mealItemInputValidator>,
  snapshot: MealItemSnapshot,
): Promise<MealItemSnapshot> {
  if (
    (snapshot.sourceType !== 'customByWeight' &&
      snapshot.sourceType !== 'fixedCalories') ||
    snapshot.macrosSnapshot ||
    snapshot.caloriesSnapshot <= 0 ||
    // Edits keep their own rules; null asks for no macros.
    ('existingMealItemId' in item && item.existingMealItemId) ||
    ('macros' in item && item.macros === null)
  )
    return snapshot
  for (const earlier of await earlierLogs(snapshot.nameSnapshot)) {
    const macros = earlierLogMacros(earlier, snapshot)
    if (macros) return { ...snapshot, macrosSnapshot: macros }
  }
  return snapshot
}

export async function buildMealItemSnapshots(
  db: DatabaseWriter,
  owner: AuthenticatedOwner,
  items: Array<Infer<typeof mealItemInputValidator>>,
  options?: {
    existingItemsById?: ReadonlyMap<Id<'mealItems'>, Doc<'mealItems'>>
    // Replacement per-100 g macros for retained catalog items (ingredient or
    // cooked food), whose input shape carries no macros. Undefined removes them.
    macrosByExistingItemId?: ReadonlyMap<
      Id<'mealItems'>,
      MacroGrams | undefined
    >
  },
): Promise<MealItemSnapshot[]> {
  if (items.length === 0) {
    throw new Error('At least one meal item is required.')
  }
  assertArrayLimit(items, MAX_INGREDIENT_LINES, 'Meal items')
  const requestedExistingIds = items.flatMap((item) =>
    'existingMealItemId' in item && item.existingMealItemId
      ? [item.existingMealItemId]
      : [],
  )
  if (new Set(requestedExistingIds).size !== requestedExistingIds.length) {
    throw new Error('Meal item references must be unique.')
  }
  for (const existingMealItemId of requestedExistingIds) {
    if (!options?.existingItemsById?.has(existingMealItemId)) {
      throw new Error('Existing meal item not found.')
    }
  }
  const createdIngredientByKey = new Map<string, Promise<Id<'ingredients'>>>()
  const now = Date.now()
  const retainedMacros = (existing: Doc<'mealItems'>) =>
    options?.macrosByExistingItemId?.has(existing._id)
      ? options.macrosByExistingItemId.get(existing._id)
      : existing.macrosSnapshot
  // An unchanged portion keeps its recorded calories exactly.
  const retainedCalories = (
    existing: { consumedWeightGrams: number; caloriesSnapshot: number },
    consumedWeightGrams: number,
  ) =>
    consumedWeightGrams === existing.consumedWeightGrams
      ? existing.caloriesSnapshot
      : scaleHistoricalCalories(existing, consumedWeightGrams)

  const snapshots = await Promise.all(
    items.map(async (item): Promise<MealItemSnapshot> => {
      if (item.sourceType === 'historical') {
        assertPositive(item.multiplier, 'Historical portion multiplier')
        const original = await loadHistoricalItem(db, owner, item.itemId)
        if (item.expectedMealEditRevision !== undefined) {
          const sourceMeal = await db.get(original.mealId)
          if (sourceMeal)
            assertExpectedEditRevision(
              sourceMeal,
              item.expectedMealEditRevision,
              'Meal',
            )
        }
        const {
          _id,
          _creationTime,
          ownerUserId,
          householdId,
          mealId,
          notes,
          ...snapshot
        } = original
        void [_id, _creationTime, ownerUserId, householdId, mealId, notes]
        const caloriesSnapshot = assertFiniteDerived(
          original.caloriesSnapshot * item.multiplier,
          'Meal item calories',
        )
        const servingCount =
          original.servingCount === undefined
            ? undefined
            : assertFiniteDerived(
                original.servingCount * item.multiplier,
                'Consumed servings',
              )
        if (snapshot.sourceType === 'fixedCalories')
          return {
            ...snapshot,
            caloriesSnapshot,
            servingCount,
            macrosSnapshot: scaleOptionalMacros(
              snapshot.macrosSnapshot,
              item.multiplier,
            ),
          }
        return {
          ...snapshot,
          caloriesSnapshot,
          servingCount,
          consumedWeightGrams: assertFiniteDerived(
            snapshot.consumedWeightGrams * item.multiplier,
            'Consumed weight',
          ),
        }
      }
      if (item.sourceType === 'ingredient') {
        const existing = item.existingMealItemId
          ? options?.existingItemsById?.get(item.existingMealItemId)
          : undefined
        assertPositive(item.consumedWeightGrams, 'Consumed weight')
        if (existing) {
          if (
            existing.sourceType !== 'ingredient' ||
            existing.ingredientId !== item.ingredientId
          ) {
            throw new Error('Existing meal item does not match ingredient.')
          }
          const calories = existing.ignoreCaloriesSnapshot
            ? 0
            : retainedCalories(existing, item.consumedWeightGrams)
          return {
            sourceType: 'ingredient' as const,
            ingredientId: existing.ingredientId,
            nameSnapshot: existing.nameSnapshot,
            consumedWeightGrams: item.consumedWeightGrams,
            kcalPer100Snapshot: existing.kcalPer100Snapshot,
            kcalBasisUnitSnapshot: existing.kcalBasisUnitSnapshot,
            ignoreCaloriesSnapshot: existing.ignoreCaloriesSnapshot,
            caloriesSnapshot: calories,
            macrosSnapshot: retainedMacros(existing),
            notes: normalizeInputNotes(item.notes, existing.notes),
          }
        }
        const ingredient = await db.get(item.ingredientId)
        if (!isOwnedBy(ingredient, owner) || ingredient.archived) {
          throw new Error('Meal ingredient not found.')
        }
        assertExpectedNutritionSnapshot(
          item.expectedSnapshot,
          {
            name: ingredient.name,
            kcalPer100: ingredient.kcalPer100,
            kcalBasisUnit: ingredient.kcalBasisUnit,
            ignoreCalories: ingredient.ignoreCalories,
          },
          'Ingredient',
        )
        const consumedWeightGrams = item.consumedWeightGrams
        const ignoreCalories = ingredient.ignoreCalories
        const ingredientKcalPer100 = getIngredientKcalPer100(ingredient)
        const kcalBasisUnit = ingredient.kcalBasisUnit
        if (kcalBasisUnit !== 'g') {
          throw new Error(
            'Only gram-based ingredients can be added directly to meals.',
          )
        }
        if (!ignoreCalories) {
          assertPositive(ingredientKcalPer100, 'Ingredient kcal/100')
        }
        const calories = assertFiniteDerived(
          ignoreCalories
            ? 0
            : (consumedWeightGrams * ingredientKcalPer100) / 100,
          'Meal item calories',
        )
        return {
          sourceType: 'ingredient' as const,
          ingredientId: ingredient._id,
          nameSnapshot: ingredient.name,
          foodIdentity: {
            basis: 'g',
            brand: ingredient.brand,
            variant: ingredient.variant,
          },
          nutritionProvenance: ingredient.nutritionProvenance,
          consumedWeightGrams,
          kcalPer100Snapshot: ingredientKcalPer100,
          kcalBasisUnitSnapshot: kcalBasisUnit,
          ignoreCaloriesSnapshot: ignoreCalories,
          caloriesSnapshot: calories,
          macrosSnapshot: ignoreCalories
            ? undefined
            : macroGrams(ingredient.macros),
          notes: normalizeInputNotes(item.notes),
        }
      }

      if (item.sourceType === 'customByWeight') {
        const existing = item.existingMealItemId
          ? options?.existingItemsById?.get(item.existingMealItemId)
          : undefined
        assertPositive(item.consumedWeightGrams, 'Consumed weight')
        if (existing) {
          if (
            existing.sourceType !== 'customByWeight' ||
            (item.ingredientId !== undefined &&
              item.ingredientId !== existing.ingredientId)
          ) {
            throw new Error('Existing meal item does not match custom item.')
          }
        }
        const ingredientName = normalizeRequiredText(
          item.name,
          'Custom ingredient name',
        )
        const normalizedKcalPer100 = normalizeKcalPer100(item.kcalPer100, {
          allowZero: item.ignoreCalories,
          fieldName: 'Custom ingredient kcal/100',
        })
        const consumedWeightGrams = item.consumedWeightGrams
        const kcalBasisUnit =
          item.kcalBasisUnit ??
          (existing?.sourceType === 'customByWeight'
            ? existing.kcalBasisUnitSnapshot
            : 'g')
        if (kcalBasisUnit !== 'g') {
          throw new Error('Custom meal items must use a gram calorie basis.')
        }
        let ingredientId = await assertOwnedIngredientLink(
          db,
          owner,
          item.ingredientId ??
            (existing?.sourceType === 'customByWeight'
              ? existing.ingredientId
              : undefined),
          {
            allowArchivedIngredientId:
              existing?.sourceType === 'customByWeight'
                ? existing.ingredientId
                : undefined,
          },
        )
        if (!ingredientId && item.saveToCatalog) {
          ingredientId = await saveCustomIngredientToCatalog(
            db,
            owner,
            createdIngredientByKey,
            now,
            {
              name: ingredientName,
              kcalPer100: normalizedKcalPer100,
              kcalBasisUnit,
              ignoreCalories: item.ignoreCalories,
            },
          )
        }

        const calories = assertFiniteDerived(
          item.ignoreCalories
            ? 0
            : (consumedWeightGrams * normalizedKcalPer100) / 100,
          'Meal item calories',
        )
        return {
          sourceType: 'customByWeight' as const,
          ingredientId,
          nameSnapshot: ingredientName,
          consumedWeightGrams,
          kcalPer100Snapshot: normalizedKcalPer100,
          kcalBasisUnitSnapshot: kcalBasisUnit,
          ignoreCaloriesSnapshot: item.ignoreCalories,
          caloriesSnapshot: calories,
          macrosSnapshot: resolveInputMacros(item.macros, {
            per100Grams: true,
            ignoreCalories: item.ignoreCalories,
            existing:
              existing?.sourceType === 'customByWeight'
                ? {
                    macros: existing.macrosSnapshot,
                    caloriesUnchanged:
                      existing.kcalPer100Snapshot === normalizedKcalPer100,
                  }
                : undefined,
          }),
          notes: normalizeInputNotes(
            item.notes,
            existing?.sourceType === 'customByWeight'
              ? existing.notes
              : undefined,
          ),
        }
      }

      if (item.sourceType === 'fixedCalories') {
        const existing = item.existingMealItemId
          ? options?.existingItemsById?.get(item.existingMealItemId)
          : undefined
        if (existing && existing.sourceType !== 'fixedCalories') {
          throw new Error('Existing meal item does not match fixed item.')
        }
        const nameSnapshot = normalizeRequiredText(item.name, 'Item name')
        assertNonNegative(item.calories, 'Calories')
        return {
          sourceType: 'fixedCalories' as const,
          nameSnapshot,
          caloriesSnapshot: assertFiniteDerived(
            item.calories,
            'Meal item calories',
          ),
          macrosSnapshot: resolveInputMacros(item.macros, {
            per100Grams: false,
            ignoreCalories: false,
            existing: existing && {
              macros: existing.macrosSnapshot,
              caloriesUnchanged: existing.caloriesSnapshot === item.calories,
            },
          }),
          notes: normalizeInputNotes(item.notes, existing?.notes),
        }
      }

      assertPositive(item.consumedWeightGrams, 'Consumed weight')
      const existing = item.existingMealItemId
        ? options?.existingItemsById?.get(item.existingMealItemId)
        : undefined
      if (existing) {
        if (
          existing.sourceType !== 'cookedFood' ||
          existing.cookedFoodId !== item.cookedFoodId
        ) {
          throw new Error('Existing meal item does not match cooked food.')
        }
        const calories = retainedCalories(existing, item.consumedWeightGrams)
        return {
          sourceType: 'cookedFood' as const,
          cookedFoodId: existing.cookedFoodId,
          nameSnapshot: existing.nameSnapshot,
          consumedWeightGrams: item.consumedWeightGrams,
          kcalPer100Snapshot: existing.kcalPer100Snapshot,
          kcalBasisUnitSnapshot: existing.kcalBasisUnitSnapshot,
          ignoreCaloriesSnapshot: existing.ignoreCaloriesSnapshot,
          caloriesSnapshot: calories,
          macrosSnapshot: retainedMacros(existing),
          notes: normalizeInputNotes(item.notes, existing.notes),
        }
      }
      const cookedFood = await db.get(item.cookedFoodId)
      if (!isOwnedBy(cookedFood, owner) || cookedFood.archived) {
        throw new Error('Meal cooked food item not found.')
      }
      assertExpectedNutritionSnapshot(
        item.expectedSnapshot,
        {
          name: cookedFood.name,
          kcalPer100: cookedFood.kcalPer100,
          kcalBasisUnit: 'g',
          ignoreCalories: false,
        },
        'Cooked food',
      )
      const cookedFoodKcalPer100 = normalizeKcalPer100(cookedFood.kcalPer100, {
        allowZero: true,
        fieldName: 'Meal cooked food kcal/100',
      })
      const calories = assertFiniteDerived(
        (item.consumedWeightGrams * cookedFoodKcalPer100) / 100,
        'Meal item calories',
      )
      return {
        sourceType: 'cookedFood' as const,
        cookedFoodId: cookedFood._id,
        nutritionProvenance: cookedFood.nutritionProvenance,
        nameSnapshot: cookedFood.name,
        consumedWeightGrams: item.consumedWeightGrams,
        kcalPer100Snapshot: cookedFoodKcalPer100,
        kcalBasisUnitSnapshot: 'g' as const,
        ignoreCaloriesSnapshot: false,
        caloriesSnapshot: calories,
        macrosSnapshot: macroGrams(cookedFood.macros),
        notes: normalizeInputNotes(item.notes),
      }
    }),
  )
  const finished = snapshots.map((snapshot, index) => {
    const item = items[index]
    if (item.sourceType === 'historical') return snapshot
    const existing = item.existingMealItemId
      ? options?.existingItemsById?.get(item.existingMealItemId)
      : undefined
    const foodIdentity = normalizeFoodIdentity(
      item.sourceType === 'ingredient'
        ? (existing?.foodIdentity ?? snapshot.foodIdentity)
        : (item.foodIdentity ??
            existing?.foodIdentity ??
            snapshot.foodIdentity),
    )
    if (snapshot.sourceType !== 'fixedCalories' && foodIdentity?.basis === 'ml')
      throw new Error('Meal weight cannot be interpreted as millilitres.')
    const servingCount =
      item.servingCount ??
      (existing?.servingCount !== undefined &&
      existing.sourceType !== 'fixedCalories' &&
      snapshot.sourceType !== 'fixedCalories'
        ? existing.servingCount *
          (snapshot.consumedWeightGrams / existing.consumedWeightGrams)
        : existing?.servingCount)
    if (servingCount !== undefined)
      assertPositive(servingCount, 'Consumed servings')
    if (foodIdentity?.basis === 'ml' && servingCount === undefined)
      throw new Error(
        'Consumed millilitres must be recorded as servingCount for a fixed total.',
      )
    return {
      ...snapshot,
      foodIdentity,
      servingCount,
      nutritionProvenance:
        item.sourceType === 'cookedFood' || item.sourceType === 'ingredient'
          ? combineNutritionProvenance(
              existing?.nutritionProvenance ?? snapshot.nutritionProvenance,
              item.nutritionProvenance,
            )
          : (normalizeNutritionProvenance(item.nutritionProvenance) ??
            existing?.nutritionProvenance ??
            snapshot.nutritionProvenance),
    }
  })
  // One read per name, however many items repeat it. Newest first, so a
  // corrected log wins over older ones.
  const logsByName = new Map<string, Promise<Array<Doc<'mealItems'>>>>()
  const earlierLogs = (name: string) => {
    let logs = logsByName.get(name)
    if (!logs) {
      logs = db
        .query('mealItems')
        .withIndex('by_householdId_and_nameSnapshot', (q) =>
          q.eq('householdId', owner.householdId).eq('nameSnapshot', name),
        )
        .order('desc')
        .take(EARLIER_LOG_CANDIDATES)
      logsByName.set(name, logs)
    }
    return logs
  }
  return Promise.all(
    finished.map((snapshot, index) =>
      withEarlierLogMacros(earlierLogs, items[index], snapshot),
    ),
  )
}

function mealItemDocument(
  owner: AuthenticatedOwner,
  mealId: Id<'meals'>,
  snapshot: MealItemSnapshot,
): WithoutSystemFields<Doc<'mealItems'>> {
  const common = {
    ...ownerFields(owner),
    mealId,
    nameSnapshot: snapshot.nameSnapshot,
    foodIdentity: snapshot.foodIdentity,
    servingCount: snapshot.servingCount,
    caloriesSnapshot: snapshot.caloriesSnapshot,
    macrosSnapshot: snapshot.macrosSnapshot,
    nutritionProvenance: snapshot.nutritionProvenance,
    notes: snapshot.notes,
  }
  if (snapshot.sourceType === 'fixedCalories') {
    return { ...common, sourceType: 'fixedCalories' }
  }
  const weighted = {
    ...common,
    consumedWeightGrams: snapshot.consumedWeightGrams,
    kcalPer100Snapshot: snapshot.kcalPer100Snapshot,
    kcalBasisUnitSnapshot: snapshot.kcalBasisUnitSnapshot,
    ignoreCaloriesSnapshot: snapshot.ignoreCaloriesSnapshot,
  }
  if (snapshot.sourceType === 'ingredient') {
    return {
      ...weighted,
      sourceType: 'ingredient',
      ingredientId: snapshot.ingredientId,
    }
  }
  if (snapshot.sourceType === 'customByWeight') {
    return {
      ...weighted,
      sourceType: 'customByWeight',
      ingredientId: snapshot.ingredientId,
      kcalBasisUnitSnapshot: 'g',
    }
  }
  return {
    ...weighted,
    sourceType: 'cookedFood',
    cookedFoodId: snapshot.cookedFoodId,
  }
}

// Retained items keep their IDs, so saved foods, templates, and pending
// previews that reference them still resolve after an edit.
async function writeMealItemSnapshots(
  db: DatabaseWriter,
  owner: AuthenticatedOwner,
  mealId: Id<'meals'>,
  snapshots: MealItemSnapshot[],
  retainedIds: ReadonlyArray<Id<'mealItems'> | undefined> = [],
) {
  await Promise.all(
    snapshots.map((snapshot, index) => {
      const document = mealItemDocument(owner, mealId, snapshot)
      const retainedId = retainedIds[index]
      return retainedId
        ? db.replace(retainedId, document)
        : db.insert('mealItems', document)
    }),
  )
}

export function sumMealItemMacros(snapshots: MealItemSnapshot[]) {
  return settleMacroTotals(
    snapshots.reduce<MacroTotals | undefined>((total, item) => {
      if (!item.macrosSnapshot) return total
      const grams =
        item.sourceType === 'fixedCalories'
          ? item.macrosSnapshot
          : scaleMacros(item.macrosSnapshot, item.consumedWeightGrams / 100)
      return combineMacroTotals(total, {
        ...grams,
        coveredCalories: item.caloriesSnapshot,
      })
    }, undefined),
  )
}

export function sumMealItemCalories(snapshots: MealItemSnapshot[]) {
  return snapshots.reduce(
    (total, item) =>
      assertFiniteDerived(total + item.caloriesSnapshot, 'Meal total calories'),
    0,
  )
}

export function calculateDailySummaryChange(
  current: { consumedCalories: number; mealCount: number },
  delta: { consumedCalories: number; mealCount: number },
) {
  const consumedCalories = assertFiniteDerived(
    current.consumedCalories + delta.consumedCalories,
    'Daily summary calories',
  )
  const mealCount = assertSafeDerivedInteger(
    current.mealCount + delta.mealCount,
    'Daily summary meal count',
  )
  if (mealCount < 0 || consumedCalories < -0.000_001) {
    throw new Error('Daily summary would become inconsistent.')
  }
  return {
    consumedCalories: mealCount === 0 ? 0 : Math.max(0, consumedCalories),
    mealCount,
  }
}

// Recomputes a day's summary from its meals instead of applying deltas, so
// float error never accumulates and the summary is always a pure function of
// the day's non-archived meals. Call it after the meal writes.
async function refreshDailySummary(
  db: DatabaseWriter,
  owner: AuthenticatedOwner,
  key: { personId: Id<'people'>; eatenOn: string },
  now: number,
) {
  const [current, meals] = await Promise.all([
    db
      .query('dailySummaries')
      .withIndex('by_householdId_and_personId_and_eatenOn', (q) =>
        q
          .eq('householdId', owner.householdId)
          .eq('personId', key.personId)
          .eq('eatenOn', key.eatenOn),
      )
      .unique(),
    db
      .query('meals')
      .withIndex('by_householdId_and_personId_and_eatenOn_and_archived', (q) =>
        q
          .eq('householdId', owner.householdId)
          .eq('personId', key.personId)
          .eq('eatenOn', key.eatenOn)
          .eq('archived', false),
      )
      .take(MAX_RELATED_ROWS + 1),
  ])
  if (meals.length > MAX_RELATED_ROWS)
    throw new Error('Day has too many meals to summarize.')
  if (meals.length === 0) {
    if (current) await db.delete(current._id)
    return
  }
  const consumedCalories = meals.reduce(
    (total, meal) =>
      assertFiniteDerived(total + meal.totalCalories, 'Daily summary calories'),
    0,
  )
  const macros = settleMacroTotals(
    meals.reduce<MacroTotals | undefined>(
      (total, meal) => combineMacroTotals(total, meal.macros),
      undefined,
    ),
  )
  const fields = { consumedCalories, macros, mealCount: meals.length }
  if (current) {
    await db.patch(current._id, { ...fields, updatedAt: now })
    return
  }
  await db.insert('dailySummaries', {
    ...ownerFields(owner),
    ...key,
    ...fields,
    createdAt: now,
    updatedAt: now,
  })
}

// Adds per-100 g macros to past catalog items that recorded none. Calories,
// portions and provenance stay as recorded; each meal's revision advances so
// pending corrections built on the old snapshot fail cleanly.
export async function fillMealItemMacros(
  ctx: MutationCtx,
  owner: AuthenticatedOwner,
  fills: ReadonlyArray<{ item: Doc<'mealItems'>; macros: MacroGrams }>,
) {
  const byMeal = new Map<Id<'meals'>, typeof fills>()
  for (const fill of fills) {
    const { item } = fill
    if (
      item.sourceType === 'fixedCalories' ||
      item.ignoreCaloriesSnapshot ||
      item.macrosSnapshot
    )
      throw new Error('Only weighed items without macros can be filled.')
    byMeal.set(item.mealId, [...(byMeal.get(item.mealId) ?? []), fill])
  }
  const now = Date.now()
  const meals = []
  for (const [mealId, mealFills] of byMeal) {
    const meal = assertOwnedOrThrow(
      await ctx.db.get(mealId),
      owner,
      'Meal not found.',
    )
    let delta: MacroTotals | undefined
    for (const { item, macros } of mealFills) {
      if (item.sourceType === 'fixedCalories') continue
      await ctx.db.patch(item._id, { macrosSnapshot: macros })
      delta = combineMacroTotals(delta, {
        ...scaleMacros(macros, item.consumedWeightGrams / 100),
        coveredCalories: item.caloriesSnapshot,
      })
    }
    const editRevision = nextEditRevision(meal, 'Meal')
    await ctx.db.patch(meal._id, {
      macros: settleMacroTotals(combineMacroTotals(meal.macros, delta)),
      editRevision,
    })
    if (!meal.archived)
      await refreshDailySummary(
        ctx.db,
        owner,
        { personId: meal.personId, eatenOn: meal.eatenOn },
        now,
      )
    meals.push({ mealId, eatenOn: meal.eatenOn, editRevision })
  }
  return meals
}

async function touchCookSession(
  ctx: MutationCtx,
  owner: AuthenticatedOwner,
  sessionId: Id<'cookSessions'>,
  updatedAt = Date.now(),
) {
  const session = await ctx.db.get(sessionId)
  if (!isOwnedBy(session, owner)) {
    return
  }
  await ctx.db.patch(sessionId, { updatedAt })
}

async function deleteCookedFoodWithChildren(
  ctx: MutationCtx,
  owner: AuthenticatedOwner,
  cookedFoodId: Id<'cookedFoods'>,
) {
  const cookedFood = assertOwnedOrThrow(
    await ctx.db.get(cookedFoodId),
    owner,
    'Cooked food not found.',
  )
  const mealRefs = await ctx.db
    .query('mealItems')
    .withIndex('by_householdId_and_cookedFoodId', (q) =>
      q.eq('householdId', owner.householdId).eq('cookedFoodId', cookedFoodId),
    )
    .first()
  if (mealRefs) {
    throw new Error('Cooked food is in meal history. Archive instead.')
  }

  const ingredientRows = await ctx.db
    .query('cookedFoodIngredients')
    .withIndex('by_householdId_and_cookedFoodId', (q) =>
      q.eq('householdId', owner.householdId).eq('cookedFoodId', cookedFoodId),
    )
    .take(MAX_INGREDIENT_LINES + 1)
  if (ingredientRows.length > MAX_INGREDIENT_LINES) {
    throw new Error(
      'Cooked food is too large to delete safely. Archive instead.',
    )
  }
  await Promise.all(ingredientRows.map((row) => ctx.db.delete(row._id)))

  await ctx.db.delete(cookedFoodId)
  return cookedFood.cookSessionId
}

/**
 * Rejects a profile or plan the goal calculator would not offer. A plan needs
 * a profile, either in this write or already saved.
 */
function assertEnergyPlan(input: {
  profile: EnergyProfile | undefined
  plan: GoalPlan | undefined
  effectiveDate: string
  weightKg: number | undefined
}) {
  if (!input.profile) {
    if (input.plan)
      throw new DomainError(
        'Add sex, year of birth, height and activity before a goal plan.',
      )
    return
  }
  // Ages count up to the server's date at most, so a future effective date
  // can't make a child an adult.
  const today = new Date().toISOString().slice(0, 10)
  const problem = energyPlanProblem({
    profile: input.profile,
    plan: input.plan,
    date: input.effectiveDate < today ? input.effectiveDate : today,
    weightKg: input.weightKg,
  })
  if (problem) throw new DomainError(problem)
}

export const createPerson = mutation({
  args: {
    householdId: v.optional(v.id('households')),
    name: v.string(),
    currentDailyGoalKcal: v.number(),
    notes: v.optional(v.string()),
    effectiveDate: v.string(),
    energyProfile: v.optional(energyProfileValidator),
    goalPlan: v.optional(goalPlanValidator),
    macroGoals: v.optional(macroGoalsValidator),
    reason: v.optional(v.string()),
    // Links the new person to the caller in the same transaction.
    linkedToMe: v.optional(v.boolean()),
  },
  returns: v.id('people'),
  handler: async (ctx, args) => {
    const owner = await requireAuthenticatedHousehold(ctx, args.householdId)
    assertNonEmpty(args.name, 'Name')
    assertPositive(args.currentDailyGoalKcal, 'Daily goal')
    // The first goal row also covers the days before it (readDayNutrition),
    // so its date can't rewrite the past.
    const effectiveDate = normalizeRequiredDate(
      args.effectiveDate,
      'Effective date',
    )
    // Later goal changes start no earlier than it (goalStartDate), so a
    // future one would hide every change until that date.
    if (isAfterTodayEverywhere(effectiveDate))
      throw new DomainError('Effective date can’t be after today.')
    // A new person has no weigh-ins, so the plan is checked without a weight.
    assertEnergyPlan({
      profile: args.energyProfile,
      plan: args.goalPlan,
      effectiveDate,
      weightKg: undefined,
    })
    const now = Date.now()
    const personId = await ctx.db.insert('people', {
      ...ownerFields(owner),
      name: args.name.trim(),
      notes: normalizeOptionalText(args.notes, 'Notes', MAX_NOTES_LENGTH),
      currentDailyGoalKcal: args.currentDailyGoalKcal,
      energyProfile: args.energyProfile,
      goalPlan: args.goalPlan,
      macroGoals: args.macroGoals && normalizeMacroGoals(args.macroGoals),
      editRevision: 0,
      archived: false,
      createdAt: now,
    })
    await ctx.db.insert('personGoalHistory', {
      ...ownerFields(owner),
      personId,
      effectiveDate,
      goalKcal: args.currentDailyGoalKcal,
      reason:
        normalizeOptionalText(
          args.reason,
          'Goal reason',
          MAX_DESCRIPTION_LENGTH,
        ) ?? 'Initial goal',
      createdAt: now,
    })
    if (args.linkedToMe) {
      const person = await ctx.db.get(personId)
      if (person) await linkPersonToOwner(ctx, owner, person, true)
    }
    return personId
  },
})

const updatePersonInput = v.object({
  personId: v.id('people'),
  expectedEditRevision: v.number(),
  name: v.string(),
  notes: optionalNullableStringValidator,
  goalKcal: v.optional(v.number()),
  effectiveDate: v.string(),
  reason: v.optional(v.string()),
  // Omitted keeps the saved value; a null plan clears it.
  energyProfile: v.optional(energyProfileValidator),
  goalPlan: v.optional(v.union(goalPlanValidator, v.null())),
  // Omitted keeps the saved goals; null clears them.
  macroGoals: v.optional(v.union(macroGoalsValidator, v.null())),
})

/**
 * Edits a person's name, notes, goal, profile and plan at the revision the
 * caller read. A changed goal adds a goal history row dated `effectiveDate`.
 * The app and the MCP server both save through here.
 */
export async function updatePersonForOwner(
  ctx: MutationCtx,
  owner: AuthenticatedOwner,
  args: Infer<typeof updatePersonInput>,
) {
  const person = assertOwnedOrThrow(
    await ctx.db.get(args.personId),
    owner,
    'Person not found.',
  )
  assertExpectedEditRevision(person, args.expectedEditRevision, 'Person')
  assertNonEmpty(args.name, 'Name')
  // Name and notes stay the household's; the goal is the linked member's.
  const macroGoals =
    args.macroGoals === undefined
      ? person.macroGoals
      : args.macroGoals === null
        ? undefined
        : normalizeMacroGoals(args.macroGoals)
  const macroGoalsChanged = !sameMacroGoals(macroGoals, person.macroGoals)
  if (
    args.energyProfile !== undefined ||
    args.goalPlan !== undefined ||
    macroGoalsChanged ||
    (args.goalKcal !== undefined &&
      args.goalKcal !== person.currentDailyGoalKcal)
  )
    assertCanChangeGoal(person, owner)
  const effectiveDate = normalizeTodayDate(args.effectiveDate, 'Effective date')
  const personPatch: Partial<Doc<'people'>> = {
    name: args.name.trim(),
    editRevision: nextEditRevision(person, 'Person'),
  }
  if (macroGoalsChanged) personPatch.macroGoals = macroGoals
  if (args.notes !== undefined) {
    personPatch.notes = normalizeNullableText(args.notes)
  }
  if (args.energyProfile !== undefined || args.goalPlan !== undefined) {
    const latest = await weightEntriesForPerson(ctx, owner, person, {
      endDate: effectiveDate,
    })
      .order('desc')
      .first()
    assertEnergyPlan({
      profile: args.energyProfile ?? person.energyProfile,
      plan:
        args.goalPlan === undefined
          ? person.goalPlan
          : (args.goalPlan ?? undefined),
      effectiveDate,
      weightKg: latest?.weightKg,
    })
    if (args.energyProfile !== undefined)
      personPatch.energyProfile = args.energyProfile
    if (args.goalPlan !== undefined)
      personPatch.goalPlan = args.goalPlan ?? undefined
  }
  const goalChanged =
    args.goalKcal !== undefined && args.goalKcal !== person.currentDailyGoalKcal
  if (args.goalKcal !== undefined) {
    assertPositive(args.goalKcal, 'Goal')
    if (goalChanged) {
      personPatch.currentDailyGoalKcal = args.goalKcal
    }
  }
  await ctx.db.patch(args.personId, personPatch)
  if (goalChanged && args.goalKcal !== undefined)
    await recordGoalChange(ctx, owner, args.personId, {
      effectiveDate,
      goalKcal: args.goalKcal,
      reason: args.reason,
    })
  return { previous: person, editRevision: personPatch.editRevision ?? 0 }
}

/**
 * The date a calorie goal change dated `effectiveDate` applies from: that
 * date, or the person's latest goal date when it is later. "Today" differs by
 * up to a day across time zones, so the app and an assistant can date two
 * changes out of order; this keeps the newest change the newest row, so it
 * stays the current goal, and leaves the goals of earlier days alone.
 */
export async function goalStartDate(
  db: DatabaseReader,
  owner: AuthenticatedOwner,
  personId: Id<'people'>,
  effectiveDate: string,
) {
  const latest = await db
    .query('personGoalHistory')
    .withIndex('by_householdId_and_personId_and_effectiveDate', (q) =>
      q.eq('householdId', owner.householdId).eq('personId', personId),
    )
    .order('desc')
    .first()
  return latest && latest.effectiveDate > effectiveDate
    ? latest.effectiveDate
    : effectiveDate
}

async function recordGoalChange(
  ctx: MutationCtx,
  owner: AuthenticatedOwner,
  personId: Id<'people'>,
  change: { effectiveDate: string; goalKcal: number; reason?: string },
) {
  await ctx.db.insert('personGoalHistory', {
    ...ownerFields(owner),
    personId,
    effectiveDate: await goalStartDate(
      ctx.db,
      owner,
      personId,
      change.effectiveDate,
    ),
    goalKcal: change.goalKcal,
    reason: normalizeOptionalText(
      change.reason,
      'Goal reason',
      MAX_DESCRIPTION_LENGTH,
    ),
    createdAt: Date.now(),
  })
}

export const updatePerson = mutation({
  args: {
    householdId: v.optional(v.id('households')),
    ...updatePersonInput.fields,
    // Saved in the same transaction, so a save can't keep half its changes.
    linkedToMe: v.optional(v.boolean()),
  },
  returns: v.null(),
  handler: async (ctx, { householdId, linkedToMe, ...input }) => {
    const owner = await requireAuthenticatedHousehold(ctx, householdId)
    const { previous } = await updatePersonForOwner(ctx, owner, input)
    if (linkedToMe !== undefined)
      await linkPersonToOwner(ctx, owner, previous, linkedToMe)
    return null
  },
})

export const updatePersonGoal = mutation({
  args: {
    householdId: v.optional(v.id('households')),
    personId: v.id('people'),
    expectedEditRevision: v.number(),
    goalKcal: v.number(),
    effectiveDate: v.string(),
    reason: v.optional(v.string()),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const owner = await requireAuthenticatedHousehold(ctx, args.householdId)
    assertPositive(args.goalKcal, 'Goal')
    const person = assertOwnedOrThrow(
      await ctx.db.get(args.personId),
      owner,
      'Person not found.',
    )
    assertExpectedEditRevision(person, args.expectedEditRevision, 'Person')
    if (args.goalKcal === person.currentDailyGoalKcal) {
      return
    }
    assertCanChangeGoal(person, owner)
    const effectiveDate = normalizeTodayDate(
      args.effectiveDate,
      'Effective date',
    )
    await ctx.db.patch(args.personId, {
      currentDailyGoalKcal: args.goalKcal,
      editRevision: nextEditRevision(person, 'Person'),
    })
    await recordGoalChange(ctx, owner, args.personId, {
      effectiveDate,
      goalKcal: args.goalKcal,
      reason: args.reason,
    })
  },
})

export const setPersonArchived = mutation({
  args: {
    householdId: v.optional(v.id('households')),
    personId: v.id('people'),
    expectedEditRevision: v.number(),
    archived: v.boolean(),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const owner = await requireAuthenticatedHousehold(ctx, args.householdId)
    const person = assertOwnedOrThrow(
      await ctx.db.get(args.personId),
      owner,
      'Person not found.',
    )
    assertExpectedEditRevision(person, args.expectedEditRevision, 'Person')
    if (person.archived === args.archived) {
      return
    }
    assertCanArchive(person, owner)
    await ctx.db.patch(args.personId, {
      archived: args.archived,
      editRevision: nextEditRevision(person, 'Person'),
    })
  },
})

/**
 * Links a person to the caller's account, or removes that link. Members only
 * link themselves, so a link always means "this person is me". Linking another
 * person moves the caller's earlier link. The edit revision stays: a link
 * never conflicts with profile edits.
 */
export const setPersonLinkedToMe = mutation({
  args: {
    householdId: v.optional(v.id('households')),
    personId: v.id('people'),
    linked: v.boolean(),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const owner = await requireAuthenticatedHousehold(ctx, args.householdId)
    const person = assertOwnedOrThrow(
      await ctx.db.get(args.personId),
      owner,
      'Person not found.',
    )
    await linkPersonToOwner(ctx, owner, person, args.linked)
    return null
  },
})

/** Links the caller to a person, or removes that link, inside the caller's write. */
async function linkPersonToOwner(
  ctx: MutationCtx,
  owner: AuthenticatedOwner,
  person: Doc<'people'>,
  linked: boolean,
) {
  if (person.userId !== undefined && person.userId !== owner.userId)
    throw new DomainError('This person is linked to another member.')
  if (!linked) {
    if (person.userId)
      await ctx.db.patch(person._id, { userId: undefined, linkedAt: undefined })
    return
  }
  if (person.userId) return
  const previous = await findLinkedPerson(ctx, owner.householdId, owner.userId)
  if (previous)
    await ctx.db.patch(previous._id, { userId: undefined, linkedAt: undefined })
  await ctx.db.patch(person._id, { userId: owner.userId, linkedAt: Date.now() })
}

export const deletePerson = mutation({
  args: {
    householdId: v.optional(v.id('households')),
    personId: v.id('people'),
    expectedEditRevision: v.number(),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const owner = await requireAuthenticatedHousehold(ctx, args.householdId)
    const person = assertOwnedOrThrow(
      await ctx.db.get(args.personId),
      owner,
      'Person not found.',
    )
    assertExpectedEditRevision(person, args.expectedEditRevision, 'Person')
    assertCanArchive(person, owner)
    const [mealRefs, cookingRefs, weightRefs] = await Promise.all([
      ctx.db
        .query('meals')
        .withIndex('by_householdId_and_personId_and_eatenOn', (q) =>
          q.eq('householdId', owner.householdId).eq('personId', args.personId),
        )
        .first(),
      ctx.db
        .query('cookSessions')
        .withIndex('by_householdId_and_cookedByPersonId', (q) =>
          q
            .eq('householdId', owner.householdId)
            .eq('cookedByPersonId', args.personId),
        )
        .first(),
      // Existence only, so a private weight still blocks deleting the person.
      ctx.db
        .query('weightEntries')
        .withIndex('by_householdId_and_personId_and_measuredOn', (q) =>
          q.eq('householdId', owner.householdId).eq('personId', args.personId),
        )
        .first(),
    ])
    if (mealRefs || cookingRefs || weightRefs) {
      throw new Error(
        'Cannot delete person with meal, cooking or weight history. Archive instead.',
      )
    }
    const goalRows = await ctx.db
      .query('personGoalHistory')
      .withIndex('by_householdId_and_personId_and_createdAt', (q) =>
        q.eq('householdId', owner.householdId).eq('personId', args.personId),
      )
      .take(MAX_INGREDIENT_LINES + 1)
    if (goalRows.length > MAX_INGREDIENT_LINES) {
      throw new Error(
        'Person has too much goal history to delete. Archive instead.',
      )
    }
    await Promise.all(goalRows.map((row) => ctx.db.delete(row._id)))
    await ctx.db.delete(args.personId)
  },
})

export const createFoodGroup = mutation({
  args: {
    householdId: v.optional(v.id('households')),
    name: v.string(),
    appliesTo: groupScopeValidator,
  },
  returns: v.id('foodGroups'),
  handler: async (ctx, args) => {
    const owner = await requireAuthenticatedHousehold(ctx, args.householdId)
    assertNonEmpty(args.name, 'Group name')
    const now = Date.now()
    return await ctx.db.insert('foodGroups', {
      ...ownerFields(owner),
      name: args.name.trim(),
      appliesTo: args.appliesTo,
      editRevision: 0,
      archived: false,
      createdAt: now,
    })
  },
})

export const updateFoodGroup = mutation({
  args: {
    householdId: v.optional(v.id('households')),
    groupId: v.id('foodGroups'),
    expectedEditRevision: v.number(),
    name: v.string(),
    appliesTo: groupScopeValidator,
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const owner = await requireAuthenticatedHousehold(ctx, args.householdId)
    assertNonEmpty(args.name, 'Group name')
    const group = assertOwnedOrThrow(
      await ctx.db.get(args.groupId),
      owner,
      'Group not found.',
    )
    assertExpectedEditRevision(group, args.expectedEditRevision, 'Group')
    if (group.appliesTo !== args.appliesTo) {
      const [ingredients, cookedFoods] = await Promise.all([
        ctx.db
          .query('ingredients')
          .withIndex('by_householdId_and_groupId', (q) =>
            q.eq('householdId', owner.householdId).eq('groupId', args.groupId),
          )
          .first(),
        ctx.db
          .query('cookedFoods')
          .withIndex('by_householdId_and_groupId', (q) =>
            q.eq('householdId', owner.householdId).eq('groupId', args.groupId),
          )
          .first(),
      ])
      if (ingredients || cookedFoods) {
        throw new Error(
          'Group scope cannot change while the group is assigned to records.',
        )
      }
    }
    await ctx.db.patch(args.groupId, {
      name: args.name.trim(),
      appliesTo: args.appliesTo,
      editRevision: nextEditRevision(group, 'Group'),
    })
  },
})

export const setFoodGroupArchived = mutation({
  args: {
    householdId: v.optional(v.id('households')),
    groupId: v.id('foodGroups'),
    expectedEditRevision: v.number(),
    archived: v.boolean(),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const owner = await requireAuthenticatedHousehold(ctx, args.householdId)
    const group = assertOwnedOrThrow(
      await ctx.db.get(args.groupId),
      owner,
      'Group not found.',
    )
    assertExpectedEditRevision(group, args.expectedEditRevision, 'Group')
    if (group.archived === args.archived) {
      return
    }
    await ctx.db.patch(args.groupId, {
      archived: args.archived,
      editRevision: nextEditRevision(group, 'Group'),
    })
  },
})

export const deleteFoodGroup = mutation({
  args: {
    householdId: v.optional(v.id('households')),
    groupId: v.id('foodGroups'),
    expectedEditRevision: v.number(),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const owner = await requireAuthenticatedHousehold(ctx, args.householdId)
    const group = assertOwnedOrThrow(
      await ctx.db.get(args.groupId),
      owner,
      'Group not found.',
    )
    assertExpectedEditRevision(group, args.expectedEditRevision, 'Group')
    const [ingredients, cookedFoods] = await Promise.all([
      ctx.db
        .query('ingredients')
        .withIndex('by_householdId_and_groupId', (q) =>
          q.eq('householdId', owner.householdId).eq('groupId', args.groupId),
        )
        .first(),
      ctx.db
        .query('cookedFoods')
        .withIndex('by_householdId_and_groupId', (q) =>
          q.eq('householdId', owner.householdId).eq('groupId', args.groupId),
        )
        .first(),
    ])
    const inUse = Boolean(ingredients || cookedFoods)
    if (inUse) {
      throw new Error(
        'Group is used by records. Archive instead or remove references first.',
      )
    }
    await ctx.db.delete(args.groupId)
  },
})

export const createIngredient = mutation({
  args: {
    householdId: v.optional(v.id('households')),
    name: v.string(),
    brand: v.optional(v.string()),
    variant: v.optional(v.string()),
    nutritionProvenance: v.optional(nutritionProvenanceValidator),
    kcalPer100: v.number(),
    kcalBasisUnit: v.optional(nutritionUnitValidator),
    ignoreCalories: v.boolean(),
    // Per 100 of kcalBasisUnit; null clears them.
    macros: v.optional(v.union(macroGramsValidator, v.null())),
    groupId: v.optional(v.id('foodGroups')),
    notes: v.optional(v.string()),
  },
  returns: v.id('ingredients'),
  handler: async (ctx, args) => {
    const owner = await requireAuthenticatedHousehold(ctx, args.householdId)
    assertNonEmpty(args.name, 'Ingredient name')
    const normalizedKcalPer100 = normalizeKcalPer100(args.kcalPer100, {
      allowZero: args.ignoreCalories,
      fieldName: 'kcal/100',
    })
    await assertGroupForScope(ctx.db, owner, args.groupId, 'ingredient')

    const kcalBasisUnit = args.kcalBasisUnit ?? 'g'
    const macros = resolveInputMacros(args.macros, {
      per100Grams: kcalBasisUnit === 'g',
      ignoreCalories: args.ignoreCalories,
    })
    const now = Date.now()
    return await ctx.db.insert('ingredients', {
      ...ownerFields(owner),
      name: args.name.trim(),
      brand: normalizeOptionalText(args.brand, 'Brand', MAX_NAME_LENGTH),
      variant: normalizeOptionalText(
        args.variant,
        'Product variant',
        MAX_NAME_LENGTH,
      ),
      nutritionProvenance: normalizeNutritionProvenance(
        args.nutritionProvenance,
      ),
      kcalPer100: normalizedKcalPer100,
      kcalBasisUnit,
      ignoreCalories: args.ignoreCalories,
      macros,
      editRevision: 0,
      groupId: args.groupId,
      notes: normalizeOptionalText(
        args.notes,
        'Ingredient notes',
        MAX_NOTES_LENGTH,
      ),
      archived: false,
      createdAt: now,
    })
  },
})

export const updateIngredient = mutation({
  args: {
    householdId: v.optional(v.id('households')),
    ingredientId: v.id('ingredients'),
    expectedEditRevision: v.number(),
    name: v.string(),
    brand: v.optional(v.string()),
    variant: v.optional(v.string()),
    nutritionProvenance: v.optional(nutritionProvenanceValidator),
    kcalPer100: v.number(),
    kcalBasisUnit: v.optional(nutritionUnitValidator),
    ignoreCalories: v.boolean(),
    // Per 100 of kcalBasisUnit; null clears them.
    macros: v.optional(v.union(macroGramsValidator, v.null())),
    groupId: v.optional(v.id('foodGroups')),
    notes: v.optional(v.string()),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const owner = await requireAuthenticatedHousehold(ctx, args.householdId)
    const ingredient = assertOwnedOrThrow(
      await ctx.db.get(args.ingredientId),
      owner,
      'Ingredient not found.',
    )
    assertExpectedEditRevision(
      ingredient,
      args.expectedEditRevision,
      'Ingredient',
    )
    assertNonEmpty(args.name, 'Ingredient name')
    const normalizedKcalPer100 = normalizeKcalPer100(args.kcalPer100, {
      allowZero: args.ignoreCalories,
      fieldName: 'kcal/100',
    })
    await assertGroupForScope(
      ctx.db,
      owner,
      args.groupId,
      'ingredient',
      ingredient.groupId,
    )
    const kcalBasisUnit = args.kcalBasisUnit ?? ingredient.kcalBasisUnit
    // Macros share the calorie basis. A client that sends none keeps them
    // only while the calories stay the same; the app sends the grams it
    // shows, and unchanged grams keep an assistant's provenance.
    const macroGramsToSave = resolveInputMacros(args.macros, {
      per100Grams: kcalBasisUnit === 'g',
      ignoreCalories: args.ignoreCalories,
      existing: {
        macros: macroGrams(ingredient.macros),
        caloriesUnchanged:
          normalizedKcalPer100 === ingredient.kcalPer100 &&
          kcalBasisUnit === ingredient.kcalBasisUnit &&
          args.ignoreCalories === ingredient.ignoreCalories,
      },
    })
    const macros =
      macroGramsToSave &&
      ingredient.macros &&
      sameMacroGrams(macroGramsToSave, ingredient.macros)
        ? ingredient.macros
        : macroGramsToSave
    await ctx.db.patch(args.ingredientId, {
      name: args.name.trim(),
      brand: normalizeOptionalText(args.brand, 'Brand', MAX_NAME_LENGTH),
      variant:
        args.variant === undefined
          ? ingredient.variant
          : normalizeOptionalText(
              args.variant,
              'Product variant',
              MAX_NAME_LENGTH,
            ),
      nutritionProvenance:
        normalizeNutritionProvenance(args.nutritionProvenance) ??
        ingredient.nutritionProvenance,
      kcalPer100: normalizedKcalPer100,
      kcalBasisUnit,
      ignoreCalories: args.ignoreCalories,
      macros,
      editRevision: nextEditRevision(ingredient, 'Ingredient'),
      groupId: args.groupId,
      notes: normalizeOptionalText(
        args.notes,
        'Ingredient notes',
        MAX_NOTES_LENGTH,
      ),
    })
  },
})

export const setIngredientArchived = mutation({
  args: {
    householdId: v.optional(v.id('households')),
    ingredientId: v.id('ingredients'),
    expectedEditRevision: v.number(),
    archived: v.boolean(),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const owner = await requireAuthenticatedHousehold(ctx, args.householdId)
    const ingredient = assertOwnedOrThrow(
      await ctx.db.get(args.ingredientId),
      owner,
      'Ingredient not found.',
    )
    assertExpectedEditRevision(
      ingredient,
      args.expectedEditRevision,
      'Ingredient',
    )
    if (ingredient.archived === args.archived) {
      return
    }
    await ctx.db.patch(args.ingredientId, {
      archived: args.archived,
      editRevision: nextEditRevision(ingredient, 'Ingredient'),
    })
  },
})

export const deleteIngredient = mutation({
  args: {
    householdId: v.optional(v.id('households')),
    ingredientId: v.id('ingredients'),
    expectedEditRevision: v.number(),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const owner = await requireAuthenticatedHousehold(ctx, args.householdId)
    const ingredient = assertOwnedOrThrow(
      await ctx.db.get(args.ingredientId),
      owner,
      'Ingredient not found.',
    )
    assertExpectedEditRevision(
      ingredient,
      args.expectedEditRevision,
      'Ingredient',
    )
    const [recipeRefs, cookedRefs, mealRefs] = await Promise.all([
      ctx.db
        .query('recipeVersionIngredients')
        .withIndex('by_householdId_and_ingredientId', (q) =>
          q
            .eq('householdId', owner.householdId)
            .eq('ingredientId', args.ingredientId),
        )
        .first(),
      ctx.db
        .query('cookedFoodIngredients')
        .withIndex('by_householdId_and_ingredientId', (q) =>
          q
            .eq('householdId', owner.householdId)
            .eq('ingredientId', args.ingredientId),
        )
        .first(),
      ctx.db
        .query('mealItems')
        .withIndex('by_householdId_and_ingredientId', (q) =>
          q
            .eq('householdId', owner.householdId)
            .eq('ingredientId', args.ingredientId),
        )
        .first(),
    ])
    if (recipeRefs || cookedRefs || mealRefs) {
      throw new Error('Ingredient is in historical records. Archive instead.')
    }
    await ctx.db.delete(args.ingredientId)
  },
})

export const createRecipe = mutation({
  args: {
    householdId: v.optional(v.id('households')),
    name: v.string(),
    description: v.optional(v.string()),
    instructions: v.optional(v.string()),
    notes: v.optional(v.string()),
    ingredientLines: v.array(recipeIngredientValidator),
  },
  returns: v.object({
    recipeId: v.id('recipes'),
    recipeVersionId: v.id('recipeVersions'),
  }),
  handler: async (ctx, args) => {
    const owner = await requireAuthenticatedHousehold(ctx, args.householdId)
    const recipeName = normalizeRequiredText(args.name, 'Recipe name')
    const resolvedLines = await resolveRecipeIngredientLines(
      ctx.db,
      owner,
      args.ingredientLines,
    )

    const now = Date.now()
    const recipeId = await ctx.db.insert('recipes', {
      ...ownerFields(owner),
      name: recipeName,
      description: normalizeOptionalText(
        args.description,
        'Recipe description',
        MAX_DESCRIPTION_LENGTH,
      ),
      archived: false,
      latestVersionNumber: 1,
      editRevision: 0,
      createdAt: now,
    })

    const versionId = await ctx.db.insert('recipeVersions', {
      ...ownerFields(owner),
      recipeId,
      versionNumber: 1,
      name: recipeName,
      instructions: normalizeOptionalText(
        args.instructions,
        'Recipe instructions',
        MAX_INSTRUCTIONS_LENGTH,
      ),
      notes: normalizeOptionalText(
        args.notes,
        'Recipe notes',
        MAX_NOTES_LENGTH,
      ),
      createdAt: now,
    })

    await insertRecipeIngredientSnapshots(
      ctx.db,
      owner,
      versionId,
      resolvedLines,
    )

    return { recipeId, recipeVersionId: versionId }
  },
})

export const updateRecipeCurrentVersion = mutation({
  args: {
    householdId: v.optional(v.id('households')),
    recipeId: v.id('recipes'),
    expectedRecipeVersionId: v.id('recipeVersions'),
    expectedEditRevision: v.number(),
    name: v.string(),
    description: optionalNullableStringValidator,
    instructions: optionalNullableStringValidator,
    notes: optionalNullableStringValidator,
    ingredientLines: v.array(recipeIngredientValidator),
  },
  returns: v.object({
    recipeVersionId: v.id('recipeVersions'),
    versionNumber: v.number(),
  }),
  handler: async (ctx, args) => {
    const owner = await requireAuthenticatedHousehold(ctx, args.householdId)
    const recipe = assertOwnedOrThrow(
      await ctx.db.get(args.recipeId),
      owner,
      'Recipe not found.',
    )
    assertExpectedEditRevision(recipe, args.expectedEditRevision, 'Recipe')
    const recipeName = normalizeRequiredText(args.name, 'Recipe name')
    const current = await ctx.db
      .query('recipeVersions')
      .withIndex('by_householdId_and_recipeId_and_versionNumber', (q) =>
        q
          .eq('householdId', owner.householdId)
          .eq('recipeId', args.recipeId)
          .eq('versionNumber', recipe.latestVersionNumber),
      )
      .unique()
    if (!current) {
      throw new Error('Current recipe version not found.')
    }
    if (current._id !== args.expectedRecipeVersionId) {
      throw new Error(
        'Recipe changed since editing began. Refresh and try again.',
      )
    }
    const currentLines = await ctx.db
      .query('recipeVersionIngredients')
      .withIndex('by_householdId_and_recipeVersionId', (q) =>
        q
          .eq('householdId', owner.householdId)
          .eq('recipeVersionId', current._id),
      )
      .take(MAX_INGREDIENT_LINES + 1)
    if (currentLines.length > MAX_INGREDIENT_LINES) {
      throw new Error('Recipe has too many ingredient rows to update safely.')
    }
    const existingLinesById = new Map(
      currentLines.map((line) => [line._id, line] as const),
    )
    const allowArchivedIngredientCounts = new Map<Id<'ingredients'>, number>()
    const allowArchivedCustomIngredientCounts = new Map<
      Id<'ingredients'>,
      number
    >()
    for (const line of currentLines) {
      if (line.sourceType === 'ingredient') {
        allowArchivedIngredientCounts.set(
          line.ingredientId,
          (allowArchivedIngredientCounts.get(line.ingredientId) ?? 0) + 1,
        )
      } else if (line.ingredientId) {
        allowArchivedCustomIngredientCounts.set(
          line.ingredientId,
          (allowArchivedCustomIngredientCounts.get(line.ingredientId) ?? 0) + 1,
        )
      }
    }
    const resolvedLines = await resolveRecipeIngredientLines(
      ctx.db,
      owner,
      args.ingredientLines,
      {
        existingLinesById,
        allowArchivedIngredientCounts,
        allowArchivedCustomIngredientCounts,
      },
    )
    const nextVersionNumber = assertSafeDerivedInteger(
      recipe.latestVersionNumber + 1,
      'Recipe version number',
    )
    if (nextVersionNumber <= 1) {
      throw new Error('Recipe version number must be greater than 1.')
    }

    const recipePatch: {
      name: string
      description?: string
      latestVersionNumber: number
      editRevision: number
    } = {
      name: recipeName,
      latestVersionNumber: nextVersionNumber,
      editRevision: nextEditRevision(recipe, 'Recipe'),
    }
    if (args.description !== undefined) {
      recipePatch.description = normalizeNullableText(
        args.description,
        'Recipe description',
        MAX_DESCRIPTION_LENGTH,
      )
    }
    await ctx.db.patch(args.recipeId, recipePatch)
    const nextVersionId = await ctx.db.insert('recipeVersions', {
      ...ownerFields(owner),
      recipeId: args.recipeId,
      versionNumber: nextVersionNumber,
      name: recipeName,
      instructions:
        args.instructions === undefined
          ? current.instructions
          : normalizeNullableText(
              args.instructions,
              'Recipe instructions',
              MAX_INSTRUCTIONS_LENGTH,
            ),
      notes:
        args.notes === undefined
          ? current.notes
          : normalizeNullableText(args.notes),
      createdAt: Date.now(),
    })

    await insertRecipeIngredientSnapshots(
      ctx.db,
      owner,
      nextVersionId,
      resolvedLines,
    )

    return { recipeVersionId: nextVersionId, versionNumber: nextVersionNumber }
  },
})

export const setRecipeArchived = mutation({
  args: {
    householdId: v.optional(v.id('households')),
    recipeId: v.id('recipes'),
    expectedEditRevision: v.number(),
    archived: v.boolean(),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const owner = await requireAuthenticatedHousehold(ctx, args.householdId)
    const recipe = assertOwnedOrThrow(
      await ctx.db.get(args.recipeId),
      owner,
      'Recipe not found.',
    )
    assertExpectedEditRevision(recipe, args.expectedEditRevision, 'Recipe')
    if (recipe.archived === args.archived) {
      return
    }
    await ctx.db.patch(args.recipeId, {
      archived: args.archived,
      editRevision: nextEditRevision(recipe, 'Recipe'),
    })
  },
})

export const deleteRecipe = mutation({
  args: {
    householdId: v.optional(v.id('households')),
    recipeId: v.id('recipes'),
    expectedEditRevision: v.number(),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const owner = await requireAuthenticatedHousehold(ctx, args.householdId)
    const recipe = assertOwnedOrThrow(
      await ctx.db.get(args.recipeId),
      owner,
      'Recipe not found.',
    )
    assertExpectedEditRevision(recipe, args.expectedEditRevision, 'Recipe')
    const cookedRef = await ctx.db
      .query('cookedFoods')
      .withIndex('by_householdId_and_recipeId', (q) =>
        q.eq('householdId', owner.householdId).eq('recipeId', args.recipeId),
      )
      .first()
    if (cookedRef) {
      throw new Error('Recipe has cooked history. Archive instead.')
    }

    const versions = await ctx.db
      .query('recipeVersions')
      .withIndex('by_householdId_and_recipeId', (q) =>
        q.eq('householdId', owner.householdId).eq('recipeId', args.recipeId),
      )
      .take(2)
    if (versions.length !== 1) {
      throw new Error(
        'Only single-version recipes can be deleted. Archive instead.',
      )
    }
    const versionIngredients = await ctx.db
      .query('recipeVersionIngredients')
      .withIndex('by_householdId_and_recipeVersionId', (q) =>
        q
          .eq('householdId', owner.householdId)
          .eq('recipeVersionId', versions[0]._id),
      )
      .take(MAX_INGREDIENT_LINES + 1)
    if (versionIngredients.length > MAX_INGREDIENT_LINES) {
      throw new Error('Recipe is too large to delete safely. Archive instead.')
    }
    await Promise.all(versionIngredients.map((line) => ctx.db.delete(line._id)))
    await ctx.db.delete(versions[0]._id)
    await ctx.db.delete(args.recipeId)
  },
})

export const createCookSessionInput = v.object({
  label: v.optional(v.string()),
  cookedAt: v.number(),
  cookedOn: v.optional(v.string()),
  cookedByPersonId: v.optional(v.id('people')),
  notes: v.optional(v.string()),
})

export async function createCookSessionForOwner(
  ctx: MutationCtx,
  owner: AuthenticatedOwner,
  args: Infer<typeof createCookSessionInput>,
) {
  assertSafeTimestamp(args.cookedAt, 'Cooked at')
  if (args.cookedByPersonId) {
    const person = assertOwnedOrThrow(
      await ctx.db.get(args.cookedByPersonId),
      owner,
      'Cook person not found.',
    )
    if (person.archived) {
      throw new Error('Cook person not found.')
    }
  }

  const now = Date.now()
  const label =
    normalizeOptionalText(args.label, 'Session label', MAX_NAME_LENGTH) ?? ''
  const cookedOn =
    args.cookedOn === undefined
      ? new Date(args.cookedAt).toISOString().slice(0, 10)
      : normalizeRequiredDate(args.cookedOn, 'Cooked on')
  return await ctx.db.insert('cookSessions', {
    ...ownerFields(owner),
    label,
    searchText: `${cookedOn} ${label}`.trim(),
    cookedAt: args.cookedAt,
    cookedByPersonId: args.cookedByPersonId,
    notes: normalizeOptionalText(args.notes, 'Session notes', MAX_NOTES_LENGTH),
    archived: false,
    editRevision: 0,
    updatedAt: now,
    createdAt: now,
  })
}

export const createCookSession = mutation({
  args: {
    householdId: v.optional(v.id('households')),
    ...createCookSessionInput.fields,
  },
  returns: v.id('cookSessions'),
  handler: async (ctx, args) =>
    createCookSessionForOwner(
      ctx,
      await requireAuthenticatedHousehold(ctx, args.householdId),
      args,
    ),
})

export const updateCookSession = mutation({
  args: {
    householdId: v.optional(v.id('households')),
    sessionId: v.id('cookSessions'),
    expectedEditRevision: v.number(),
    label: v.optional(v.string()),
    cookedAt: v.number(),
    cookedOn: v.optional(v.string()),
    cookedByPersonId: v.optional(v.id('people')),
    notes: optionalNullableStringValidator,
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const owner = await requireAuthenticatedHousehold(ctx, args.householdId)
    const session = assertOwnedOrThrow(
      await ctx.db.get(args.sessionId),
      owner,
      'Cook session not found.',
    )
    assertExpectedEditRevision(
      session,
      args.expectedEditRevision,
      'Cook session',
    )
    assertSafeTimestamp(args.cookedAt, 'Cooked at')
    if (args.cookedByPersonId) {
      const person = assertOwnedOrThrow(
        await ctx.db.get(args.cookedByPersonId),
        owner,
        'Cook person not found.',
      )
      if (person.archived && person._id !== session.cookedByPersonId) {
        throw new Error('Cook person not found.')
      }
    }
    const label =
      normalizeOptionalText(args.label, 'Session label', MAX_NAME_LENGTH) ?? ''
    const cookedOn =
      args.cookedOn === undefined
        ? new Date(args.cookedAt).toISOString().slice(0, 10)
        : normalizeRequiredDate(args.cookedOn, 'Cooked on')
    const sessionPatch: {
      label: string
      searchText: string
      cookedAt: number
      cookedByPersonId?: Id<'people'>
      notes?: string
      updatedAt: number
      editRevision: number
    } = {
      label,
      searchText: `${cookedOn} ${label}`.trim(),
      cookedAt: args.cookedAt,
      cookedByPersonId: args.cookedByPersonId,
      updatedAt: Date.now(),
      editRevision: nextEditRevision(session, 'Cook session'),
    }
    if (args.notes !== undefined) {
      sessionPatch.notes = normalizeNullableText(args.notes)
    }
    await ctx.db.patch(args.sessionId, sessionPatch)
  },
})

export const setCookSessionArchived = mutation({
  args: {
    householdId: v.optional(v.id('households')),
    sessionId: v.id('cookSessions'),
    expectedEditRevision: v.number(),
    archived: v.boolean(),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const owner = await requireAuthenticatedHousehold(ctx, args.householdId)
    const session = assertOwnedOrThrow(
      await ctx.db.get(args.sessionId),
      owner,
      'Cook session not found.',
    )
    assertExpectedEditRevision(
      session,
      args.expectedEditRevision,
      'Cook session',
    )
    if (session.archived === args.archived) {
      return
    }
    await ctx.db.patch(args.sessionId, {
      archived: args.archived,
      editRevision: nextEditRevision(session, 'Cook session'),
    })
  },
})

export const deleteCookSession = mutation({
  args: {
    householdId: v.optional(v.id('households')),
    sessionId: v.id('cookSessions'),
    expectedEditRevision: v.number(),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const owner = await requireAuthenticatedHousehold(ctx, args.householdId)
    const session = assertOwnedOrThrow(
      await ctx.db.get(args.sessionId),
      owner,
      'Cook session not found.',
    )
    assertExpectedEditRevision(
      session,
      args.expectedEditRevision,
      'Cook session',
    )
    const cookedFood = await ctx.db
      .query('cookedFoods')
      .withIndex('by_householdId_and_cookSessionId', (q) =>
        q
          .eq('householdId', owner.householdId)
          .eq('cookSessionId', args.sessionId),
      )
      .first()
    if (cookedFood) {
      throw new Error('Cook session has cooked foods. Archive instead.')
    }
    await ctx.db.delete(args.sessionId)
  },
})

export const createCookedFoodInput = v.object({
  cookSessionId: v.id('cookSessions'),
  name: v.string(),
  recipeId: v.optional(v.id('recipes')),
  recipeVersionId: v.optional(v.id('recipeVersions')),
  saveAsRecipe: v.optional(v.boolean()),
  recipeDraft: v.optional(cookedFoodRecipeDraftValidator),
  groupId: v.optional(v.id('foodGroups')),
  nutritionProvenance: v.optional(nutritionProvenanceValidator),
  finishedWeightGrams: v.number(),
  notes: v.optional(v.string()),
  ingredients: v.array(cookedFoodIngredientValidator),
})

export async function createCookedFoodForOwner(
  ctx: MutationCtx,
  owner: AuthenticatedOwner,
  args: Infer<typeof createCookedFoodInput>,
) {
  assertNonEmpty(args.name, 'Cooked food name')
  const cookSession = assertOwnedOrThrow(
    await ctx.db.get(args.cookSessionId),
    owner,
    'Cook session not found.',
  )
  if (cookSession.archived) {
    throw new Error('Cook session not found.')
  }
  if (args.saveAsRecipe && (args.recipeId || args.recipeVersionId)) {
    throw new Error(
      'Cannot select an existing recipe while saving as a new recipe.',
    )
  }
  let existingRecipeLink: {
    recipeId?: Id<'recipes'>
    recipeVersionId?: Id<'recipeVersions'>
  } = {}
  if (!args.saveAsRecipe) {
    existingRecipeLink = await resolveRecipeLink(
      ctx.db,
      owner,
      args.recipeId,
      args.recipeVersionId,
    )
  }
  await assertGroupForScope(ctx.db, owner, args.groupId, 'cookedFood')

  const nutrition = await buildCookedFoodNutrition(
    ctx.db,
    owner,
    args.ingredients,
    args.finishedWeightGrams,
    {
      persistAllCustomIngredients: Boolean(args.saveAsRecipe),
    },
  )

  const now = Date.now()
  let linkedRecipeId = existingRecipeLink.recipeId
  let linkedRecipeVersionId = existingRecipeLink.recipeVersionId
  if (args.saveAsRecipe) {
    const recipeName = normalizeRequiredText(
      args.recipeDraft?.name || args.name,
      'Recipe name',
    )
    const recipeLines = nutrition.ingredientSnapshots

    linkedRecipeId = await ctx.db.insert('recipes', {
      ...ownerFields(owner),
      name: recipeName,
      description: normalizeOptionalText(
        args.recipeDraft?.description,
        'Recipe description',
        MAX_DESCRIPTION_LENGTH,
      ),
      archived: false,
      latestVersionNumber: 1,
      editRevision: 0,
      createdAt: now,
    })
    linkedRecipeVersionId = await ctx.db.insert('recipeVersions', {
      ...ownerFields(owner),
      recipeId: linkedRecipeId,
      versionNumber: 1,
      name: recipeName,
      instructions: normalizeOptionalText(
        args.recipeDraft?.instructions,
        'Recipe instructions',
        MAX_INSTRUCTIONS_LENGTH,
      ),
      notes: normalizeOptionalText(
        args.recipeDraft?.notes,
        'Recipe notes',
        MAX_NOTES_LENGTH,
      ),
      createdAt: now,
    })
    const recipeSnapshots: RecipeIngredientSnapshot[] = recipeLines.map(
      (line) =>
        line.sourceType === 'ingredient'
          ? {
              ...line,
              sourceType: 'ingredient',
              ingredientId: line.ingredientId,
              kcalPer100Snapshot: line.ingredientKcalPer100Snapshot,
              kcalBasisUnitSnapshot: line.ingredientKcalBasisUnitSnapshot,
            }
          : {
              ...line,
              sourceType: 'custom',
              ingredientId: line.ingredientId,
              kcalPer100Snapshot: line.ingredientKcalPer100Snapshot,
              kcalBasisUnitSnapshot: line.ingredientKcalBasisUnitSnapshot,
            },
    )
    await insertRecipeIngredientSnapshots(
      ctx.db,
      owner,
      linkedRecipeVersionId,
      recipeSnapshots,
    )
  }

  const cookedFoodId = await ctx.db.insert('cookedFoods', {
    ...ownerFields(owner),
    cookSessionId: args.cookSessionId,
    name: args.name.trim(),
    recipeId: linkedRecipeId,
    recipeVersionId: linkedRecipeVersionId,
    groupId: args.groupId,
    finishedWeightGrams: args.finishedWeightGrams,
    totalRawWeightGrams: nutrition.totalRawWeightGrams,
    totalCalories: nutrition.totalCalories,
    kcalPer100: nutrition.kcalPer100,
    macros: nutrition.macros,
    nutritionProvenance: combineNutritionProvenance(
      summarizeEstimates(nutrition.ingredientSnapshots),
      args.nutritionProvenance,
    ),
    editRevision: 0,
    notes: normalizeOptionalText(
      args.notes,
      'Cooked food notes',
      MAX_NOTES_LENGTH,
    ),
    archived: false,
    createdAt: now,
  })

  const cookedFoodIngredientIds = await insertCookedIngredientSnapshots(
    ctx.db,
    owner,
    cookedFoodId,
    nutrition.ingredientSnapshots,
  )

  await touchCookSession(ctx, owner, args.cookSessionId, now)
  return {
    cookedFoodId,
    editRevision: 0,
    cookedFoodIngredientIds,
    recipeId: linkedRecipeId,
    recipeVersionId: linkedRecipeVersionId,
  }
}

export const createCookedFood = mutation({
  args: {
    householdId: v.optional(v.id('households')),
    ...createCookedFoodInput.fields,
  },
  returns: cookedFoodWriteResultValidator,
  handler: async (ctx, args) =>
    createCookedFoodForOwner(
      ctx,
      await requireAuthenticatedHousehold(ctx, args.householdId),
      args,
    ),
})

function cookedFoodCalorieDensity(
  totalCalories: number,
  finishedWeightGrams: number,
) {
  assertPositive(finishedWeightGrams, 'Finished weight')
  return normalizeKcalPer100(
    assertFiniteDerived(
      (totalCalories / finishedWeightGrams) * 100,
      'Cooked food kcal/100',
    ),
    { allowZero: true, fieldName: 'Cooked food kcal/100' },
  )
}

export async function prepareCookedFoodWeightCorrection(
  ctx: Pick<MutationCtx, 'db'>,
  owner: AuthenticatedOwner,
  input: {
    cookedFoodId: Id<'cookedFoods'>
    expectedEditRevision: number
    finishedWeightGrams: number
  },
) {
  const food = assertOwnedOrThrow(
    await ctx.db.get(input.cookedFoodId),
    owner,
    'Cooked food not found.',
  )
  if (food.archived)
    throw new Error(
      'Cooked food is archived. Restore it in the app before correcting it.',
    )
  assertExpectedEditRevision(food, input.expectedEditRevision, 'Cooked food')
  assertOwnedOrThrow(
    await ctx.db.get(food.cookSessionId),
    owner,
    'Cook session not found.',
  )
  return {
    food,
    finishedWeightGrams: input.finishedWeightGrams,
    kcalPer100: cookedFoodCalorieDensity(
      food.totalCalories,
      input.finishedWeightGrams,
    ),
    // The batch's total macros stay put; only their density changes.
    macros: food.macros && {
      ...scaleMacros(
        food.macros,
        food.finishedWeightGrams / input.finishedWeightGrams,
      ),
      nutritionProvenance: food.macros.nutritionProvenance,
    },
  }
}

export async function correctCookedFoodWeightForOwner(
  ctx: MutationCtx,
  owner: AuthenticatedOwner,
  input: Parameters<typeof prepareCookedFoodWeightCorrection>[2],
) {
  const correction = await prepareCookedFoodWeightCorrection(ctx, owner, input)
  const { food, finishedWeightGrams, kcalPer100, macros } = correction
  // Only the yield changes. Ingredient evidence and existing meal snapshots stay intact.
  await ctx.db.patch(food._id, {
    finishedWeightGrams,
    kcalPer100,
    macros,
    editRevision: nextEditRevision(food, 'Cooked food'),
  })
  await touchCookSession(ctx, owner, food.cookSessionId)
  return correction
}

export const updateCookedFood = mutation({
  args: {
    householdId: v.optional(v.id('households')),
    cookedFoodId: v.id('cookedFoods'),
    expectedCookedFoodIngredientIds: v.array(v.id('cookedFoodIngredients')),
    expectedEditRevision: v.number(),
    cookSessionId: v.id('cookSessions'),
    name: v.string(),
    recipeId: v.optional(v.id('recipes')),
    recipeVersionId: v.optional(v.id('recipeVersions')),
    groupId: v.optional(v.id('foodGroups')),
    nutritionProvenance: v.optional(nutritionProvenanceValidator),
    finishedWeightGrams: v.number(),
    notes: v.optional(v.string()),
    ingredients: v.array(cookedFoodIngredientValidator),
  },
  returns: cookedFoodWriteResultValidator,
  handler: async (ctx, args) => {
    const owner = await requireAuthenticatedHousehold(ctx, args.householdId)
    const cookedFood = assertOwnedOrThrow(
      await ctx.db.get(args.cookedFoodId),
      owner,
      'Cooked food not found.',
    )
    assertExpectedEditRevision(
      cookedFood,
      args.expectedEditRevision,
      'Cooked food',
    )
    assertNonEmpty(args.name, 'Cooked food name')
    const cookSession = assertOwnedOrThrow(
      await ctx.db.get(args.cookSessionId),
      owner,
      'Cook session not found.',
    )
    if (cookSession.archived && cookSession._id !== cookedFood.cookSessionId) {
      throw new Error('Cook session not found.')
    }
    const recipeLink = await resolveRecipeLink(
      ctx.db,
      owner,
      args.recipeId,
      args.recipeVersionId,
      cookedFood.recipeId,
      cookedFood.recipeVersionId,
    )
    await assertGroupForScope(
      ctx.db,
      owner,
      args.groupId,
      'cookedFood',
      cookedFood.groupId,
    )

    const oldRows = await ctx.db
      .query('cookedFoodIngredients')
      .withIndex('by_householdId_and_cookedFoodId', (q) =>
        q
          .eq('householdId', owner.householdId)
          .eq('cookedFoodId', args.cookedFoodId),
      )
      .take(MAX_INGREDIENT_LINES + 1)
    if (oldRows.length > MAX_INGREDIENT_LINES) {
      throw new Error(
        'Cooked food has too many ingredient rows to update safely.',
      )
    }
    assertExpectedIdSet(
      args.expectedCookedFoodIngredientIds,
      oldRows.map((row) => row._id),
      'Cooked food',
    )
    const existingIngredientsById = new Map(
      oldRows.map((row) => [row._id, row] as const),
    )

    const nutrition = await buildCookedFoodNutrition(
      ctx.db,
      owner,
      args.ingredients,
      args.finishedWeightGrams,
      { existingIngredientsById },
    )
    const now = Date.now()
    const editRevision = nextEditRevision(cookedFood, 'Cooked food')
    await ctx.db.patch(args.cookedFoodId, {
      cookSessionId: args.cookSessionId,
      name: args.name.trim(),
      recipeId: recipeLink.recipeId,
      recipeVersionId: recipeLink.recipeVersionId,
      groupId: args.groupId,
      finishedWeightGrams: args.finishedWeightGrams,
      totalRawWeightGrams: nutrition.totalRawWeightGrams,
      totalCalories: nutrition.totalCalories,
      kcalPer100: nutrition.kcalPer100,
      // Macros set over MCP (with provenance) survive edits that leave the
      // calorie density alone when the ingredients cannot derive new ones.
      macros:
        nutrition.macros ??
        (cookedFood.macros?.nutritionProvenance &&
        nutrition.kcalPer100 === cookedFood.kcalPer100
          ? cookedFood.macros
          : undefined),
      nutritionProvenance:
        combineNutritionProvenance(
          summarizeEstimates(nutrition.ingredientSnapshots),
          args.nutritionProvenance,
        ) ?? cookedFood.nutritionProvenance,
      editRevision,
      notes: normalizeOptionalText(
        args.notes,
        'Cooked food notes',
        MAX_NOTES_LENGTH,
      ),
    })

    const cookedFoodIngredientIds = await reconcileCookedIngredientSnapshots(
      ctx.db,
      owner,
      args.cookedFoodId,
      oldRows,
      nutrition.ingredientSnapshots,
    )
    await touchCookSession(ctx, owner, args.cookSessionId, now)
    if (cookedFood.cookSessionId !== args.cookSessionId) {
      await touchCookSession(ctx, owner, cookedFood.cookSessionId, now)
    }
    return {
      cookedFoodId: args.cookedFoodId,
      editRevision,
      cookedFoodIngredientIds,
      recipeId: recipeLink.recipeId,
      recipeVersionId: recipeLink.recipeVersionId,
    }
  },
})

export const setCookedFoodArchived = mutation({
  args: {
    householdId: v.optional(v.id('households')),
    cookedFoodId: v.id('cookedFoods'),
    expectedEditRevision: v.number(),
    archived: v.boolean(),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const owner = await requireAuthenticatedHousehold(ctx, args.householdId)
    const cookedFood = assertOwnedOrThrow(
      await ctx.db.get(args.cookedFoodId),
      owner,
      'Cooked food not found.',
    )
    assertExpectedEditRevision(
      cookedFood,
      args.expectedEditRevision,
      'Cooked food',
    )
    if (cookedFood.archived === args.archived) {
      return
    }
    await ctx.db.patch(args.cookedFoodId, {
      archived: args.archived,
      editRevision: nextEditRevision(cookedFood, 'Cooked food'),
    })
    await touchCookSession(ctx, owner, cookedFood.cookSessionId)
  },
})

export const deleteCookedFood = mutation({
  args: {
    householdId: v.optional(v.id('households')),
    cookedFoodId: v.id('cookedFoods'),
    expectedEditRevision: v.number(),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const owner = await requireAuthenticatedHousehold(ctx, args.householdId)
    const cookedFood = assertOwnedOrThrow(
      await ctx.db.get(args.cookedFoodId),
      owner,
      'Cooked food not found.',
    )
    assertExpectedEditRevision(
      cookedFood,
      args.expectedEditRevision,
      'Cooked food',
    )
    const sessionId = await deleteCookedFoodWithChildren(
      ctx,
      owner,
      args.cookedFoodId,
    )
    await touchCookSession(ctx, owner, sessionId)
  },
})

export const createMealInput = v.object({
  personId: v.id('people'),
  name: v.optional(v.string()),
  eatenOn: v.string(),
  notes: v.optional(v.string()),
  items: v.array(mealItemInputValidator),
})

export async function createMealForOwner(
  ctx: MutationCtx,
  owner: AuthenticatedOwner,
  args: Infer<typeof createMealInput>,
  source: Infer<typeof mealSourceValidator>,
) {
  const person = assertOwnedOrThrow(
    await ctx.db.get(args.personId),
    owner,
    'Person not found.',
  )
  if (person.archived) {
    throw new Error('Person not found.')
  }
  const now = Date.now()
  const itemSnapshots = await buildMealItemSnapshots(ctx.db, owner, args.items)
  const eatenOn = normalizeRequiredDate(args.eatenOn, 'Meal date')
  const totalCalories = sumMealItemCalories(itemSnapshots)
  const macros = sumMealItemMacros(itemSnapshots)
  const mealId = await ctx.db.insert('meals', {
    ...ownerFields(owner),
    personId: args.personId,
    name: normalizeOptionalText(args.name, 'Meal name', MAX_NAME_LENGTH),
    eatenOn,
    notes: normalizeOptionalText(args.notes, 'Meal notes', MAX_NOTES_LENGTH),
    archived: false,
    totalCalories,
    macros,
    itemCount: itemSnapshots.length,
    editRevision: 0,
    createdAt: now,
    source,
  })
  await writeMealItemSnapshots(ctx.db, owner, mealId, itemSnapshots)
  await refreshDailySummary(
    ctx.db,
    owner,
    { personId: args.personId, eatenOn },
    now,
  )
  return mealId
}

export const createMeal = mutation({
  args: {
    householdId: v.optional(v.id('households')),
    ...createMealInput.fields,
  },
  returns: v.id('meals'),
  handler: async (ctx, args) =>
    createMealForOwner(
      ctx,
      await requireAuthenticatedHousehold(ctx, args.householdId),
      args,
      'web',
    ),
})

export const updateMealInput = v.object({
  mealId: v.id('meals'),
  expectedMealItemIds: v.array(v.id('mealItems')),
  expectedEditRevision: v.number(),
  personId: v.id('people'),
  name: v.optional(v.string()),
  eatenOn: v.string(),
  notes: optionalNullableStringValidator,
  items: v.array(mealItemInputValidator),
})

export async function updateMealForOwner(
  ctx: MutationCtx,
  owner: AuthenticatedOwner,
  args: Infer<typeof updateMealInput>,
  options?: Pick<
    NonNullable<Parameters<typeof buildMealItemSnapshots>[3]>,
    'macrosByExistingItemId'
  >,
) {
  const meal = assertOwnedOrThrow(
    await ctx.db.get(args.mealId),
    owner,
    'Meal not found.',
  )
  assertExpectedEditRevision(meal, args.expectedEditRevision, 'Meal')
  const person = assertOwnedOrThrow(
    await ctx.db.get(args.personId),
    owner,
    'Person not found.',
  )
  if (person.archived && person._id !== meal.personId) {
    throw new Error('Person not found.')
  }
  const existingItems = await ctx.db
    .query('mealItems')
    .withIndex('by_householdId_and_mealId', (q) =>
      q.eq('householdId', owner.householdId).eq('mealId', args.mealId),
    )
    .take(MAX_INGREDIENT_LINES + 1)
  if (existingItems.length > MAX_INGREDIENT_LINES) {
    throw new Error('Meal has too many items to update safely.')
  }
  assertExpectedIdSet(
    args.expectedMealItemIds,
    existingItems.map((item) => item._id),
    'Meal',
  )
  const existingItemsById = new Map(
    existingItems.map((item) => [item._id, item] as const),
  )
  const snapshots = await buildMealItemSnapshots(ctx.db, owner, args.items, {
    existingItemsById,
    macrosByExistingItemId: options?.macrosByExistingItemId,
  })
  const totalCalories = sumMealItemCalories(snapshots)
  const macros = sumMealItemMacros(snapshots)
  const eatenOn = normalizeRequiredDate(args.eatenOn, 'Meal date')
  const mealPatch: {
    personId: Id<'people'>
    name?: string
    eatenOn: string
    notes?: string
    totalCalories: number
    macros: MacroTotals | undefined
    itemCount: number
    editRevision: number
  } = {
    personId: args.personId,
    name: normalizeOptionalText(args.name, 'Meal name', MAX_NAME_LENGTH),
    eatenOn,
    totalCalories,
    macros,
    itemCount: snapshots.length,
    editRevision: nextEditRevision(meal, 'Meal'),
  }
  if (args.notes !== undefined) {
    mealPatch.notes = normalizeNullableText(args.notes)
  }
  await ctx.db.patch(args.mealId, mealPatch)
  const retainedIds = args.items.map((item) =>
    'existingMealItemId' in item ? item.existingMealItemId : undefined,
  )
  await Promise.all(
    existingItems
      .filter((item) => !retainedIds.includes(item._id))
      .map((item) => ctx.db.delete(item._id)),
  )
  await writeMealItemSnapshots(
    ctx.db,
    owner,
    args.mealId,
    snapshots,
    retainedIds,
  )
  const now = Date.now()
  if (!meal.archived) {
    await refreshDailySummary(
      ctx.db,
      owner,
      { personId: meal.personId, eatenOn: meal.eatenOn },
      now,
    )
  }
  if (
    !meal.archived &&
    (meal.personId !== args.personId || meal.eatenOn !== eatenOn)
  ) {
    await refreshDailySummary(
      ctx.db,
      owner,
      { personId: args.personId, eatenOn },
      now,
    )
  }
}

export const updateMeal = mutation({
  args: {
    householdId: v.optional(v.id('households')),
    ...updateMealInput.fields,
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    await updateMealForOwner(
      ctx,
      await requireAuthenticatedHousehold(ctx, args.householdId),
      args,
    )
  },
})

export const setMealArchived = mutation({
  args: {
    householdId: v.optional(v.id('households')),
    mealId: v.id('meals'),
    expectedEditRevision: v.number(),
    archived: v.boolean(),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const owner = await requireAuthenticatedHousehold(ctx, args.householdId)
    const meal = assertOwnedOrThrow(
      await ctx.db.get(args.mealId),
      owner,
      'Meal not found.',
    )
    assertExpectedEditRevision(meal, args.expectedEditRevision, 'Meal')
    if (meal.archived === args.archived) {
      return
    }
    await ctx.db.patch(args.mealId, {
      archived: args.archived,
      editRevision: nextEditRevision(meal, 'Meal'),
    })
    await refreshDailySummary(
      ctx.db,
      owner,
      { personId: meal.personId, eatenOn: meal.eatenOn },
      Date.now(),
    )
  },
})

const MAX_TEMPLATES_CHECKED = 1_000

// A template refreshes from the meal items it names (mcpFoodReuse
// templateSources), which may come from any meal once it is edited, so those
// items must stay.
async function assertNoTemplateUses(
  db: MutationCtx['db'],
  owner: AuthenticatedOwner,
  items: Doc<'mealItems'>[],
) {
  if (items.length === 0) return
  const itemIds = new Set<Id<'mealItems'>>(items.map((item) => item._id))
  const templates = await db
    .query('mealTemplates')
    .withIndex('by_householdId_and_name', (q) =>
      q.eq('householdId', owner.householdId),
    )
    .take(MAX_TEMPLATES_CHECKED + 1)
  if (templates.length > MAX_TEMPLATES_CHECKED)
    throw new Error('Meal has too many templates to check. Archive instead.')
  const used = templates.some((template) =>
    // Templates saved before itemSources existed name the items they were
    // saved from.
    template.itemSources
      ? template.itemSources.some(
          (source) =>
            source?.kind === 'mealItem' && itemIds.has(source.mealItemId),
        )
      : template.sourceItemIds.some((itemId) => itemIds.has(itemId)),
  )
  if (used)
    throw new Error(
      'Meal is in a template. Archive instead or delete the template first.',
    )
}

export const deleteMeal = mutation({
  args: {
    householdId: v.optional(v.id('households')),
    mealId: v.id('meals'),
    expectedEditRevision: v.number(),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const owner = await requireAuthenticatedHousehold(ctx, args.householdId)
    const meal = assertOwnedOrThrow(
      await ctx.db.get(args.mealId),
      owner,
      'Meal not found.',
    )
    assertExpectedEditRevision(meal, args.expectedEditRevision, 'Meal')
    const items = await ctx.db
      .query('mealItems')
      .withIndex('by_householdId_and_mealId', (q) =>
        q.eq('householdId', owner.householdId).eq('mealId', args.mealId),
      )
      .take(MAX_INGREDIENT_LINES + 1)
    if (items.length > MAX_INGREDIENT_LINES) {
      throw new Error(
        'Meal has too many items to delete safely. Archive instead.',
      )
    }
    await assertNoTemplateUses(ctx.db, owner, items)
    await Promise.all(items.map((item) => ctx.db.delete(item._id)))
    await ctx.db.delete(args.mealId)
    if (!meal.archived) {
      await refreshDailySummary(
        ctx.db,
        owner,
        { personId: meal.personId, eatenOn: meal.eatenOn },
        Date.now(),
      )
    }
  },
})
