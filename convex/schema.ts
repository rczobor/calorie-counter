import { defineSchema, defineTable } from 'convex/server'
import { v } from 'convex/values'
import {
  cookingResult,
  foodMacrosResult,
  mealCorrectionsBatchResult,
  mealResult,
  savedFoodResult,
  savedFoodNutrition,
  loggingPreferences,
  mealInput,
  templateItemSource,
  templateResult,
} from './mcpValidators'

import {
  cookedFoodIngredientRecordValidator,
  cookedFoodsFields,
  cookSessionsFields,
  dailySummariesFields,
  foodGroupsFields,
  ingredientsFields,
  mealItemRecordValidator,
  mealsFields,
  peopleFields,
  personGoalHistoryFields,
  recipesFields,
  weightEntriesFields,
  recipeVersionIngredientRecordValidator,
  recipeVersionsFields,
  nutritionProvenanceValidator,
  foodIdentityValidator,
  localeValidator,
  macrosValidator,
} from './validators'
import { hintValidator } from './lib/hints'

export default defineSchema({
  // One row per account. Only tokenIdentifier names the identity provider, so
  // moving Clerk instances or domains rewrites this table and nothing else.
  users: defineTable({
    tokenIdentifier: v.string(),
  }).index('by_tokenIdentifier', ['tokenIdentifier']),
  // Account settings for the app itself; MCP logging defaults live in mcpPreferences.
  userPreferences: defineTable({
    userId: v.id('users'),
    locale: localeValidator,
  }).index('by_userId', ['userId']),
  // Explicit consent to process health data, one row per accepted notice
  // version (lib/privacy.ts).
  privacyConsents: defineTable({
    userId: v.id('users'),
    version: v.string(),
    acceptedAt: v.number(),
  }).index('by_userId_and_version', ['userId', 'version']),
  // Feature hints an account has seen (hints.ts), so none shows twice on any
  // device.
  seenHints: defineTable({
    userId: v.id('users'),
    hint: hintValidator,
    seenAt: v.number(),
  }).index('by_userId_and_hint', ['userId', 'hint']),
  mcpPreferences: defineTable({
    userId: v.id('users'),
    ...loggingPreferences.fields,
  }).index('by_userId', ['userId']),
  // At most one row, app-wide: written when the Claude API reports no credit
  // left (aiMealDraft.ts). While it exists the editor hides Describe; delete it
  // in the Convex dashboard to offer Describe again.
  aiMealDraftPauses: defineTable({ pausedAt: v.number() }),
  // Read-only credentials for Home Screen widgets (widgets.ts). Each shows one
  // person's day; only the token's SHA-256 hash is stored.
  widgetTokens: defineTable({
    userId: v.id('users'),
    householdId: v.id('households'),
    personId: v.id('people'),
    tokenHash: v.string(),
    createdAt: v.number(),
  })
    .index('by_tokenHash', ['tokenHash'])
    .index('by_userId_and_householdId', ['userId', 'householdId'])
    .index('by_householdId', ['householdId']),
  mcpSavedFoods: defineTable({
    foodIdentity: v.optional(foodIdentityValidator),
    identityKey: v.optional(v.string()),
    ownerUserId: v.id('users'),
    householdId: v.id('households'),
    name: v.string(),
    nutrition: savedFoodNutrition,
    nutritionProvenance: v.optional(nutritionProvenanceValidator),
    macros: v.optional(macrosValidator),
    sourceMealId: v.id('meals'),
    sourceItemId: v.id('mealItems'),
    createdAt: v.number(),
    archived: v.optional(v.literal(true)),
    archivedAt: v.optional(v.number()),
  })
    .index('by_householdId_and_identityKey_and_archived', [
      'householdId',
      'identityKey',
      'archived',
    ])
    .index('by_householdId_and_name', ['householdId', 'name'])
    .index('by_householdId_and_archived_and_name', [
      'householdId',
      'archived',
      'name',
    ])
    .searchIndex('search_name', {
      searchField: 'name',
      filterFields: ['householdId', 'archived'],
    }),
  mealTemplates: defineTable({
    householdId: v.id('households'),
    ownerUserId: v.id('users'),
    name: v.string(),
    sourceMealId: v.id('meals'),
    items: mealInput.fields.items,
    sourceItemIds: v.array(v.id('mealItems')),
    // Aligned with items. Absent on templates saved before sources were kept.
    itemSources: v.optional(v.array(templateItemSource)),
    ingredientIds: v.array(v.id('ingredients')),
    cookedFoodIds: v.array(v.id('cookedFoods')),
    savedFoodIds: v.array(v.id('mcpSavedFoods')),
    editRevision: v.number(),
    createdAt: v.number(),
  })
    .index('by_householdId_and_name', ['householdId', 'name'])
    .searchIndex('search_name', {
      searchField: 'name',
      filterFields: ['householdId'],
    }),
  households: defineTable({
    name: v.string(),
    personalOwnerUserId: v.optional(v.id('users')),
    createdAt: v.number(),
  }).index('by_personalOwnerUserId', ['personalOwnerUserId']),
  householdMembers: defineTable({
    householdId: v.id('households'),
    userId: v.id('users'),
    name: v.string(),
    role: v.union(v.literal('admin'), v.literal('member')),
    joinedAt: v.number(),
  })
    .index('by_userId_and_householdId', ['userId', 'householdId'])
    .index('by_householdId', ['householdId']),
  householdInvitations: defineTable({
    householdId: v.id('households'),
    tokenHash: v.string(),
    createdByUserId: v.id('users'),
    expiresAt: v.number(),
    acceptedAt: v.optional(v.number()),
    revokedAt: v.optional(v.number()),
  })
    .index('by_tokenHash', ['tokenHash'])
    .index('by_householdId', ['householdId'])
    .index('by_createdByUserId', ['createdByUserId']),
  mcpOperations: defineTable({
    ownerUserId: v.id('users'),
    householdId: v.optional(v.id('households')),
    connectionId: v.string(),
    operation: v.union(
      v.literal('meal'),
      v.literal('cooking'),
      v.literal('mealCorrection'),
      v.literal('cookedFoodWeightCorrection'),
      v.literal('savedFood'),
      v.literal('template'),
      v.literal('foodMacros'),
      v.literal('mealCorrectionsBatch'),
    ),
    key: v.string(),
    input: v.string(),
    result: v.union(
      mealResult,
      cookingResult,
      savedFoodResult,
      templateResult,
      foodMacrosResult,
      mealCorrectionsBatchResult,
    ),
  })
    .index('by_ownerUserId_and_connectionId_and_key', [
      'ownerUserId',
      'connectionId',
      'key',
    ])
    .index('by_ownerUserId_and_key', ['ownerUserId', 'key']),
  people: defineTable(peopleFields)
    .index('by_householdId_and_archived_and_name', [
      'householdId',
      'archived',
      'name',
    ])
    .index('by_householdId_and_userId', ['householdId', 'userId'])
    .searchIndex('search_name', {
      searchField: 'name',
      filterFields: ['householdId', 'archived'],
    }),
  personGoalHistory: defineTable(personGoalHistoryFields)
    .index('by_householdId_and_personId_and_createdAt', [
      'householdId',
      'personId',
      'createdAt',
    ])
    .index('by_householdId_and_personId_and_effectiveDate', [
      'householdId',
      'personId',
      'effectiveDate',
    ]),
  weightEntries: defineTable(weightEntriesFields).index(
    'by_householdId_and_personId_and_measuredOn',
    ['householdId', 'personId', 'measuredOn'],
  ),
  foodGroups: defineTable(foodGroupsFields)
    .index('by_householdId_and_archived_and_name', [
      'householdId',
      'archived',
      'name',
    ])
    .index('by_householdId_and_archived_and_appliesTo_and_name', [
      'householdId',
      'archived',
      'appliesTo',
      'name',
    ])
    .searchIndex('search_name', {
      searchField: 'name',
      filterFields: ['householdId', 'archived', 'appliesTo'],
    }),
  ingredients: defineTable(ingredientsFields)
    .index('by_householdId_and_archived_and_name', [
      'householdId',
      'archived',
      'name',
    ])
    .index('by_householdId_and_archived_and_kcalBasisUnit_and_name', [
      'householdId',
      'archived',
      'kcalBasisUnit',
      'name',
    ])
    .index('by_householdId_and_groupId', ['householdId', 'groupId'])
    .searchIndex('search_name', {
      searchField: 'name',
      filterFields: ['householdId', 'archived', 'kcalBasisUnit'],
    }),
  recipes: defineTable(recipesFields)
    .index('by_householdId_and_archived_and_name', [
      'householdId',
      'archived',
      'name',
    ])
    .index('by_householdId_and_archived', ['householdId', 'archived'])
    .searchIndex('search_name', {
      searchField: 'name',
      filterFields: ['householdId', 'archived'],
    }),
  recipeVersions: defineTable(recipeVersionsFields)
    .index('by_householdId_and_recipeId', ['householdId', 'recipeId'])
    .index('by_householdId_and_recipeId_and_versionNumber', [
      'householdId',
      'recipeId',
      'versionNumber',
    ]),
  recipeVersionIngredients: defineTable(recipeVersionIngredientRecordValidator)
    .index('by_householdId_and_recipeVersionId', [
      'householdId',
      'recipeVersionId',
    ])
    .index('by_householdId_and_ingredientId', ['householdId', 'ingredientId']),
  cookSessions: defineTable(cookSessionsFields)
    .index('by_householdId_and_archived_and_label', [
      'householdId',
      'archived',
      'label',
    ])
    .index('by_householdId_and_archived_and_cookedAt', [
      'householdId',
      'archived',
      'cookedAt',
    ])
    .index('by_householdId_and_cookedByPersonId', [
      'householdId',
      'cookedByPersonId',
    ])
    .searchIndex('search_searchText', {
      searchField: 'searchText',
      filterFields: ['householdId', 'archived'],
    }),
  cookedFoods: defineTable(cookedFoodsFields)
    .index('by_householdId_and_archived_and_name', [
      'householdId',
      'archived',
      'name',
    ])
    .index('by_householdId_and_archived', ['householdId', 'archived'])
    .index('by_householdId_and_cookSessionId', ['householdId', 'cookSessionId'])
    .index('by_householdId_and_cookSessionId_and_archived', [
      'householdId',
      'cookSessionId',
      'archived',
    ])
    .index('by_householdId_and_recipeId', ['householdId', 'recipeId'])
    .index('by_householdId_and_groupId', ['householdId', 'groupId'])
    .searchIndex('search_name', {
      searchField: 'name',
      filterFields: ['householdId', 'cookSessionId', 'archived'],
    }),
  cookedFoodIngredients: defineTable(cookedFoodIngredientRecordValidator)
    .index('by_householdId_and_cookedFoodId', ['householdId', 'cookedFoodId'])
    .index('by_householdId_and_ingredientId', ['householdId', 'ingredientId']),
  meals: defineTable(mealsFields)
    .searchIndex('search_name', {
      searchField: 'name',
      filterFields: ['householdId', 'personId', 'archived'],
    })
    .index('by_householdId_and_personId_and_eatenOn_and_name', [
      'householdId',
      'personId',
      'eatenOn',
      'name',
    ])
    .index('by_householdId_and_eatenOn', ['householdId', 'eatenOn'])
    .index('by_householdId_and_personId_and_eatenOn', [
      'householdId',
      'personId',
      'eatenOn',
    ])
    .index('by_householdId_and_personId_and_eatenOn_and_archived', [
      'householdId',
      'personId',
      'eatenOn',
      'archived',
    ])
    // Account activity for the usage dashboard (admin.ts).
    .index('by_ownerUserId_and_eatenOn', ['ownerUserId', 'eatenOn']),
  mealItems: defineTable(mealItemRecordValidator)
    .searchIndex('search_name', {
      searchField: 'nameSnapshot',
      filterFields: ['householdId'],
    })
    .index('by_householdId_and_mealId', ['householdId', 'mealId'])
    // Earlier logs of the same food lend their macros to new items.
    .index('by_householdId_and_nameSnapshot', ['householdId', 'nameSnapshot'])
    .index('by_householdId_and_cookedFoodId', ['householdId', 'cookedFoodId'])
    .index('by_householdId_and_ingredientId', ['householdId', 'ingredientId']),
  dailySummaries: defineTable(dailySummariesFields)
    .index('by_householdId_and_personId_and_eatenOn', [
      'householdId',
      'personId',
      'eatenOn',
    ])
    .index('by_householdId_and_eatenOn', ['householdId', 'eatenOn']),
})
