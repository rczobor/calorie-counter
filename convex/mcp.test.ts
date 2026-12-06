// @vitest-environment edge-runtime
import { describe, expect, it, vi } from 'vitest'
import mcpTest from '@convex-dev/mcp/test'
import rateLimiterTest from '@convex-dev/rate-limiter/test'
import { checkValue } from '@convex-dev/mcp'
import { v, type GenericValidator, type Infer } from 'convex/values'
import { api, internal, components } from './_generated/api'
import type { Id } from './_generated/dataModel'
import { mcp } from './mcp'
import { MCP_APP_MIME_TYPE, MEAL_CARD_URI, mealCardHtml } from './mcpMealCard'
import {
  mealPreview,
  mealResult,
  previewStatusResult,
  cookingResult,
  cookingPreview,
  cookingInput,
  cookedFoodWeightCorrectionPreview,
  mealDetails,
  mealCorrectionPreview,
  type mealCorrectionInput,
  loggingContextResult,
  loggingContext,
  savedFoodResult,
  searchResult,
  foodDetails,
  dayResult,
  discoveryResult,
  mealHistoryResult,
  templateResult,
  templateSearchResult,
  reuseSuggestions,
  weightHistoryResult,
  weightRecordResult,
  goalStatusResult,
  goalChangePreview,
  goalChangeResult,
  foodMacrosPreview,
  foodMacrosResult,
  mealCorrectionsBatchPreview,
  mealCorrectionsBatchResult,
} from './mcpValidators'
import { formulaMaintenance, goalForPlan, shiftDay } from './lib/energy'
import {
  acceptPrivacyNotice,
  createConvexTest,
  asTestUser,
  asTestUserWithToken,
  insertPerson,
  insertIngredient,
  TEST_TOKEN_IDENTIFIER,
  testUserId,
} from '../src/tests/convex-test-utils'

vi.hoisted(() => {
  process.env.MCP_CONSENT_URL = 'https://app.example.test/connect'
  process.env.CONVEX_SITE_URL = 'https://mcp.example.test'
})

const scopes = ['nutrition:read', 'meals:write', 'cooking:write']
function setup() {
  const t = createConvexTest()
  mcpTest.register(t)
  rateLimiterTest.register(t)
  return t
}
type Test = ReturnType<typeof setup>

async function sha256(value: string, encoding: 'hex' | 'base64url' = 'hex') {
  const bytes = new Uint8Array(
    await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)),
  )
  return encoding === 'hex'
    ? Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
    : btoa(String.fromCharCode(...bytes))
        .replaceAll('+', '-')
        .replaceAll('/', '_')
        .replaceAll('=', '')
}
async function credential(
  t: Test,
  owner = TEST_TOKEN_IDENTIFIER,
  grantedScopes = scopes,
) {
  const token = `test-${crypto.randomUUID()}`
  // Connecting an assistant happens inside the app, after consent.
  await acceptPrivacyNotice(t, owner)
  const id = await t.mutation(components.mcp.grants.createApiKey, {
    userId: owner,
    name: 'Test assistant',
    scopes: grantedScopes,
    resource: 'https://mcp.example.test/mcp',
    hash: await sha256(token),
  })
  return { token, id }
}
async function rpc(
  t: Test,
  token: string,
  method: string,
  params: unknown = {},
) {
  return t.fetch('/mcp', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      'MCP-Protocol-Version': '2025-06-18',
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  })
}
// MCP 2026-07-28: stateless, with the version in each request's _meta and
// the method (and name, for resources/read) mirrored in headers.
async function modernRpc(
  t: Test,
  token: string,
  method: string,
  params: { uri?: string } = {},
) {
  return t.fetch('/mcp', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      'MCP-Protocol-Version': '2026-07-28',
      'Mcp-Method': method,
      ...(params.uri ? { 'Mcp-Name': params.uri } : {}),
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method,
      params: {
        ...params,
        _meta: {
          'io.modelcontextprotocol/protocolVersion': '2026-07-28',
          'io.modelcontextprotocol/clientCapabilities': {},
        },
      },
    }),
  })
}
async function call(t: Test, token: string, name: string, args: unknown) {
  return rpc(t, token, 'tools/call', { name, arguments: args })
}
function validated<V extends GenericValidator>(
  validator: V,
  value: unknown,
): Infer<V> {
  const checked = checkValue(validator, value)
  if (!checked.ok) throw new Error(checked.error)
  return checked.value as Infer<V>
}
async function output<V extends GenericValidator>(
  response: Response,
  validator: V,
): Promise<Infer<V>> {
  const body: unknown = await response.json()
  if (
    !body ||
    typeof body !== 'object' ||
    !('result' in body) ||
    !body.result ||
    typeof body.result !== 'object' ||
    !('structuredContent' in body.result)
  )
    throw new Error(JSON.stringify(body))
  return validated(validator, body.result.structuredContent)
}

async function makeReceiptLegacy(t: Test, connectionId: string, key: string) {
  const ownerUserId = await testUserId(t)
  return t.run(async (ctx) => {
    const receipt = await ctx.db
      .query('mcpOperations')
      .withIndex('by_ownerUserId_and_connectionId_and_key', (q) =>
        q
          .eq('ownerUserId', ownerUserId)
          .eq('connectionId', connectionId)
          .eq('key', key),
      )
      .unique()
    if (!receipt?.householdId)
      throw new Error('Expected a scoped operation receipt.')
    if (!('mealId' in receipt.result || 'sessionId' in receipt.result))
      throw new Error('Expected a meal or cooking receipt.')
    const path =
      'mealId' in receipt.result
        ? `/?personId=${receipt.result.personId}&date=${receipt.result.eatenOn}`
        : `/cooking?sessionId=${receipt.result.sessionId}`
    const result = {
      ...receipt.result,
      path,
      url: `https://app.example.test${path}`,
    }
    await ctx.db.patch(receipt._id, { householdId: undefined, result })
    return { id: receipt._id, householdId: receipt.householdId, result }
  })
}

async function correctionFixture() {
  const t = setup()
  const personId = await insertPerson(t)
  const own = await credential(t)
  const user = { userId: TEST_TOKEN_IDENTIFIER, scopes, connectionId: own.id }
  const provenance = {
    source: 'Assistant estimate',
    assumptions: 'One medium banana, 105 kcal.',
  }
  const mealId = await asTestUser(t).mutation(api.nutrition.createMeal, {
    personId,
    eatenOn: '2026-10-30',
    name: 'Breakfast',
    notes: 'Private meal note',
    items: [
      {
        sourceType: 'fixedCalories',
        name: 'Banana',
        calories: 105,
        notes: 'Private item note',
        nutritionProvenance: provenance,
      },
      { sourceType: 'fixedCalories', name: 'Coffee', calories: 5 },
    ],
  })
  const detail = await output(
    await call(t, own.token, 'get_meal', { mealId }),
    mealDetails,
  )
  return { t, personId, own, user, mealId, detail, provenance }
}

async function cookedWeightFixture() {
  const t = setup()
  const personId = await insertPerson(t)
  const ingredientId = await insertIngredient(t, { kcalPer100: 200 })
  const own = await credential(t)
  const user = { userId: TEST_TOKEN_IDENTIFIER, scopes, connectionId: own.id }
  const preview = await output(
    await call(t, own.token, 'preview_cooking', {
      input: {
        session: {
          label: 'Lasagna',
          cookedAt: Date.now(),
          cookedOn: '2026-11-06',
        },
        outputs: [
          {
            name: 'Lasagna',
            finishedWeightGrams: 400,
            notes: 'Keep this batch note',
            ingredients: [
              {
                sourceType: 'ingredient',
                ingredientId,
                referenceAmount: 200,
                referenceUnit: 'g',
                countedAmount: 200,
              },
              {
                sourceType: 'custom',
                name: 'Sauce',
                kcalPer100: 100,
                kcalBasisUnit: 'g',
                ignoreCalories: false,
                referenceAmount: 200,
                referenceUnit: 'g',
                countedAmount: 200,
                nutritionProvenance: {
                  source: 'Label',
                  kind: 'provided',
                  assumptions: 'Per 100 g on package.',
                },
              },
            ],
          },
        ],
      },
    }),
    cookingPreview,
  )
  const saved = await output(
    await call(t, own.token, 'log_cooking', {
      input: preview.input,
      operationKey: 'lasagna',
    }),
    cookingResult,
  )
  const cookedFoodId = saved.foods[0].id
  const detail = await output(
    await call(t, own.token, 'get_food_details', {
      kind: 'cookedFood',
      id: cookedFoodId,
    }),
    foodDetails,
  )
  const input = {
    cookedFoodId,
    expectedEditRevision: detail.editRevision!,
    finishedWeightGrams: 600,
  }
  return { t, personId, ingredientId, own, user, saved, input }
}

describe('MCP meal drafts', () => {
  const lunch = { sourceType: 'fixedCalories', name: 'Soup', calories: 300 }
  const bread = { sourceType: 'fixedCalories', name: 'Bread', calories: 150 }
  const macros = { proteinG: 5, carbsG: 20, fatG: 5 }

  async function draftFixture() {
    const t = setup()
    const personId = await insertPerson(t)
    const { token } = await credential(t)
    const input = (...items: object[]) => ({
      personId,
      eatenOn: '2026-11-29',
      items: items.map((item) => ({ ...item, macros })),
    })
    const preview = async (items: object[], operationKey?: string) => {
      const response = await call(t, token, 'preview_meal', {
        input: input(...items),
        ...(operationKey ? { operationKey } : {}),
      })
      const { result } = validated(
        v.object({
          jsonrpc: v.string(),
          id: v.number(),
          result: v.object({
            content: v.any(),
            structuredContent: v.any(),
            _meta: v.object({ amounts: v.any(), operationKey: v.string() }),
          }),
        }),
        await response.clone().json(),
      )
      return {
        operationKey: result._meta.operationKey,
        input: (await output(response, mealPreview)).input,
      }
    }
    const save = (
      draft: { operationKey: string; input: unknown },
      as = token,
    ) =>
      call(t, as, 'log_meal', {
        operationKey: draft.operationKey,
        input: draft.input,
      })
    const status = async (
      draft: { operationKey: string; input?: unknown },
      as = token,
    ) =>
      output(
        await call(t, as, 'get_preview_status', draft),
        previewStatusResult,
      )
    const mealCount = () =>
      t.run(async (ctx) => (await ctx.db.query('meals').collect()).length)
    return { t, token, input, preview, save, status, mealCount }
  }

  it('saves one version of an updated preview and knows which', async () => {
    const { preview, save, status, mealCount } = await draftFixture()
    const first = await preview([lunch])
    const updated = await preview([lunch, bread], first.operationKey)
    expect(updated.operationKey).toBe(first.operationKey)
    expect(await status(updated)).toEqual({ status: 'unsaved' })

    const { mealId } = await output(await save(updated), mealResult)
    expect(await status(updated)).toMatchObject({
      status: 'saved',
      mealId,
      totalCalories: 450,
      dailySummary: { consumedCalories: 450 },
    })
    expect(await status(first)).toMatchObject({
      status: 'otherVersionSaved',
      mealId,
    })
    // Without the input, as the assistant may ask: some version was saved.
    expect(await status({ operationKey: first.operationKey })).toMatchObject({
      status: 'saved',
      mealId,
    })

    // The older card's Save is refused, without advice to use a new key.
    const refused = await (await save(first)).text()
    expect(refused).toContain(mealId)
    expect(refused).toContain('read it with get_meal first')
    expect(refused).not.toContain('Use a new key')
    expect(await mealCount()).toBe(1)
  })

  it('refuses to update a saved preview, and previews a separate meal with its own key', async () => {
    const { t, token, input, preview, save, status } = await draftFixture()
    const first = await preview([lunch])
    const { mealId } = await output(await save(first), mealResult)

    const update = (operationKey: string) =>
      call(t, token, 'preview_meal', {
        input: input(lunch, bread),
        operationKey,
      })
    expect(await (await update(first.operationKey)).text()).toContain(mealId)
    expect(await (await update('my-lunch')).text()).toContain(
      'Send the exact operationKey',
    )

    const dessert = await preview([bread])
    expect(dessert.operationKey).not.toBe(first.operationKey)
    expect(await status(dessert)).toEqual({ status: 'unsaved' })
  })

  it('still knows a saved preview after reconnecting, and only for its owner', async () => {
    const { t, preview, save, status, mealCount } = await draftFixture()
    const draft = await preview([lunch])
    const { mealId } = await output(await save(draft), mealResult)

    const reconnected = await credential(t)
    expect(await status(draft, reconnected.token)).toMatchObject({
      status: 'saved',
      mealId,
    })
    expect(
      (await output(await save(draft, reconnected.token), mealResult)).mealId,
    ).toBe(mealId)
    expect(await mealCount()).toBe(1)

    const other = await credential(t, 'https://issuer.test|someone-else')
    expect(await status(draft, other.token)).toEqual({ status: 'unsaved' })

    await t.run((ctx) => ctx.db.patch(mealId, { archived: true }))
    expect(await status(draft)).toEqual({ status: 'deleted', mealId })
    await t.run((ctx) => ctx.db.delete(mealId))
    expect(await status(draft)).toEqual({ status: 'deleted', mealId })
  })
})

describe('MCP cooked-food finished-weight corrections', () => {
  it('previews and corrects the same batch exactly once, preserving composition and history', async () => {
    const { t, personId, ingredientId, own, input } =
      await cookedWeightFixture()
    const user = asTestUser(t)
    const previewed = await call(t, own.token, 'preview_meal', {
      input: {
        personId,
        eatenOn: '2026-11-06',
        items: [
          {
            sourceType: 'cookedFood',
            cookedFoodId: input.cookedFoodId,
            consumedWeightGrams: 100,
          },
        ],
      },
    })
    // The meal card's amounts and the preview's key ride in _meta, outside
    // the published schema; the assistant reads the key in the text.
    const previewBody = validated(
      v.object({
        jsonrpc: v.string(),
        id: v.number(),
        result: v.object({
          content: v.array(v.object({ type: v.string(), text: v.string() })),
          structuredContent: v.any(),
          _meta: v.object({
            amounts: v.array(v.any()),
            operationKey: v.string(),
          }),
        }),
      }),
      await previewed.clone().json(),
    )
    const { amounts, operationKey } = previewBody.result._meta
    expect(amounts).toEqual([{ value: 100, unit: 'g' }])
    expect(operationKey).toMatch(/^preview-/)
    expect(JSON.parse(previewBody.result.content[0].text)).toMatchObject({
      operationKey,
    })
    const originalMeal = await output(previewed, mealPreview)
    // The card's Save and the assistant both save with the preview's key:
    // the second gets the first meal back, not a second one.
    const logOriginal = async () =>
      output(
        await call(t, own.token, 'log_meal', {
          input: originalMeal.input,
          operationKey,
        }),
        mealResult,
      )
    const { mealId } = await logOriginal()
    expect((await logOriginal()).mealId).toBe(mealId)
    expect(await t.run((ctx) => ctx.db.get(mealId))).toMatchObject({
      source: 'agent',
    })
    const reused = await output(
      await call(t, own.token, 'preview_cooking', {
        input: {
          session: {
            label: 'Leftovers',
            cookedAt: Date.now(),
            cookedOn: '2026-11-06',
          },
          outputs: [
            {
              name: 'Leftover portion',
              finishedWeightGrams: 100,
              ingredients: [
                {
                  sourceType: 'cookedFood',
                  cookedFoodId: input.cookedFoodId,
                  consumedWeightGrams: 100,
                },
              ],
            },
          ],
        },
      }),
      cookingPreview,
    )
    await output(
      await call(t, own.token, 'log_cooking', {
        input: reused.input,
        operationKey: 'leftovers',
      }),
      cookingResult,
    )
    const read = () =>
      t.run(async (ctx) => ({
        foods: await ctx.db.query('cookedFoods').collect(),
        ingredients: await ctx.db.query('cookedFoodIngredients').collect(),
        items: await ctx.db.query('mealItems').collect(),
        meals: await ctx.db.query('meals').collect(),
        summaries: await ctx.db.query('dailySummaries').collect(),
      }))
    // A catalog edit must not leak into a finished-weight correction.
    await t.run((ctx) =>
      ctx.db.patch(ingredientId, { kcalPer100: 999, archived: true }),
    )
    const before = await read()
    const preview = await output(
      await call(t, own.token, 'preview_cooked_food_weight_correction', {
        input,
      }),
      cookedFoodWeightCorrectionPreview,
    )
    expect(preview.before).toMatchObject({
      finishedWeightGrams: 400,
      totalCalories: 600,
      kcalPer100: 150,
    })
    expect(preview.after).toMatchObject({
      finishedWeightGrams: 600,
      totalCalories: 600,
      kcalPer100: 100,
    })
    expect(await read()).toEqual(before)
    const args = { input: preview.input, operationKey: 'correct-weight' }
    const [saved, replay] = await Promise.all(
      [1, 2].map(async () =>
        output(
          await call(t, own.token, 'correct_cooked_food_weight', args),
          cookingResult,
        ),
      ),
    )
    expect(replay).toEqual(saved)
    expect(saved.foods).toEqual([
      {
        id: input.cookedFoodId,
        name: 'Lasagna',
        totalCalories: 600,
        kcalPer100: 100,
      },
    ])
    const after = await read()
    expect(after).toEqual({
      ...before,
      foods: before.foods.map((food) =>
        food._id === input.cookedFoodId
          ? {
              ...food,
              finishedWeightGrams: 600,
              kcalPer100: 100,
              editRevision: input.expectedEditRevision + 1,
            }
          : food,
      ),
    })
    const historical = await user.query(api.meals.getDetail, { mealId })
    expect(historical?.meal.totalCalories).toBe(150)
    const future = await output(
      await call(t, own.token, 'preview_meal', {
        input: {
          personId,
          eatenOn: '2026-11-06',
          items: [
            {
              sourceType: 'cookedFood',
              cookedFoodId: input.cookedFoodId,
              consumedWeightGrams: 100,
            },
          ],
        },
      }),
      mealPreview,
    )
    expect(future.totalCalories).toBe(100)
    await expect(
      t.mutation(internal.mcpOperations.correctCookedFoodWeight, {
        user: { userId: TEST_TOKEN_IDENTIFIER, scopes, connectionId: own.id },
        ...args,
        input: { ...input, finishedWeightGrams: 700 },
      }),
    ).rejects.toThrow('different inputs')
    await expect(
      t.mutation(internal.mcpOperations.correctCookedFoodWeight, {
        user: { userId: TEST_TOKEN_IDENTIFIER, scopes, connectionId: own.id },
        input,
        operationKey: 'stale-weight',
      }),
    ).rejects.toThrow('changed since')
  })

  it('rejects foreign batches, missing scopes, invalid weights and stale or archived edits', async () => {
    const { t, user, input, saved } = await cookedWeightFixture()
    const other = await credential(t, 'other|owner')
    for (const name of [
      'preview_cooked_food_weight_correction',
      'correct_cooked_food_weight',
    ]) {
      expect(
        await (
          await call(t, other.token, name, {
            input,
            ...(name === 'correct_cooked_food_weight'
              ? { operationKey: 'foreign' }
              : {}),
          })
        ).json(),
      ).toMatchObject({ result: { isError: true } })
    }
    const read = await credential(t, TEST_TOKEN_IDENTIFIER, ['nutrition:read'])
    expect(
      (
        await call(t, read.token, 'correct_cooked_food_weight', {
          input,
          operationKey: 'read-only',
        })
      ).status,
    ).toBe(403)
    await expect(
      t.mutation(internal.mcpOperations.correctCookedFoodWeight, {
        user: { ...user, scopes: ['cooking:write'] },
        input,
        operationKey: 'missing-read',
      }),
    ).rejects.toThrow('permission')
    for (const badInput of [
      ...[0, -1, NaN, Infinity, Number.MIN_VALUE].map(
        (finishedWeightGrams) => ({ ...input, finishedWeightGrams }),
      ),
      { ...input, expectedEditRevision: 99 },
    ]) {
      await expect(
        t.mutation(internal.mcpOperations.previewCookedFoodWeightCorrection, {
          user,
          input: badInput,
        }),
      ).rejects.toThrow()
      await expect(
        t.mutation(internal.mcpOperations.correctCookedFoodWeight, {
          user,
          input: badInput,
          operationKey: 'invalid',
        }),
      ).rejects.toThrow()
    }
    await t.run((ctx) => ctx.db.patch(input.cookedFoodId, { archived: true }))
    await expect(
      t.mutation(internal.mcpOperations.previewCookedFoodWeightCorrection, {
        user,
        input,
      }),
    ).rejects.toThrow('archived')
    await expect(
      t.mutation(internal.mcpOperations.correctCookedFoodWeight, {
        user,
        input,
        operationKey: 'archived',
      }),
    ).rejects.toThrow('archived')
    await t.run((ctx) => ctx.db.patch(input.cookedFoodId, { archived: false }))
    const foreignPerson = await insertPerson(t, {
      account: 'other|owner',
    })
    const foreignSession = await asTestUserWithToken(t, 'other|owner').mutation(
      api.nutrition.createCookSession,
      {
        cookedAt: Date.now(),
        cookedOn: '2026-11-06',
        cookedByPersonId: foreignPerson,
      },
    )
    await t.run((ctx) =>
      ctx.db.patch(input.cookedFoodId, { cookSessionId: foreignSession }),
    )
    await expect(
      t.mutation(internal.mcpOperations.correctCookedFoodWeight, {
        user,
        input,
        operationKey: 'foreign-session',
      }),
    ).rejects.toThrow('Cook session not found')
    await t.run((ctx) =>
      ctx.db.patch(input.cookedFoodId, { cookSessionId: saved.sessionId }),
    )
  })

  it('checks shared membership again before replaying a completed correction', async () => {
    const { t, own, user, input } = await cookedWeightFixture()
    const robi = asTestUser(t)
    const householdId = await robi.mutation(api.households.ensurePersonal, {})
    const guest = asTestUserWithToken(t, 'guest|owner')
    const invite = await robi.mutation(api.households.invite, { householdId })
    await guest.mutation(api.households.acceptInvitation, { token: invite })
    const guestCredential = await credential(t, 'guest|owner')
    const args = { householdId, input, operationKey: 'shared-weight' }
    const saved = await output(
      await call(t, guestCredential.token, 'correct_cooked_food_weight', args),
      cookingResult,
    )
    expect(saved.context?.householdId).toBe(householdId)
    const member = (
      await robi.query(api.households.members, { householdId })
    ).find((row) => !row.isYou)!
    await robi.mutation(api.households.updateMember, {
      householdId,
      memberId: member._id,
      role: 'remove',
    })
    expect(
      await (
        await call(t, guestCredential.token, 'correct_cooked_food_weight', args)
      ).json(),
    ).toMatchObject({ result: { isError: true } })
    // The original household still has the corrected batch and can read its new revision.
    const detail = await output(
      await call(t, own.token, 'get_food_details', {
        kind: 'cookedFood',
        id: input.cookedFoodId,
      }),
      foodDetails,
    )
    expect(detail.editRevision).toBe(input.expectedEditRevision + 1)
    await expect(
      t.mutation(internal.mcpOperations.previewCookedFoodWeightCorrection, {
        user,
        input,
      }),
    ).rejects.toThrow('changed since')
  })
})

describe('MCP meal corrections', () => {
  it('previews without writes, corrects the same meal exactly once, and preserves unmentioned data', async () => {
    const { t, own, personId, mealId, detail, provenance } =
      await correctionFixture()
    expect(JSON.stringify(detail)).not.toContain('Private')
    const input: Infer<typeof mealCorrectionInput> = {
      mealId,
      expectedEditRevision: detail.editRevision,
      itemChanges: [
        {
          kind: 'fixedCalories',
          itemId: detail.items[0].id,
          calories: 210,
          name: 'Two bananas',
          macrosUnknown: true,
        },
      ],
    }
    const preview = await output(
      await call(t, own.token, 'preview_meal_correction', { input }),
      mealCorrectionPreview,
    )
    expect(preview.before.totalCalories).toBe(110)
    expect(preview.after.totalCalories).toBe(215)
    expect(
      await asTestUser(t).query(api.meals.getDaySummary, {
        personId,
        eatenOn: detail.eatenOn,
      }),
    ).toMatchObject({ consumedCalories: 110, mealCount: 1 })
    const args = { input: preview.input, operationKey: 'correct-banana' }
    const [saved, replay] = await Promise.all(
      [1, 2].map(async () =>
        output(await call(t, own.token, 'correct_meal', args), mealResult),
      ),
    )
    expect(saved).toEqual(replay)
    expect(saved).toMatchObject({ mealId, totalCalories: 215 })
    expect(
      await asTestUser(t).query(api.meals.getDaySummary, {
        personId,
        eatenOn: detail.eatenOn,
      }),
    ).toMatchObject({ consumedCalories: 215, mealCount: 1 })
    const updated = await asTestUser(t).query(api.meals.getDetail, { mealId })
    expect(updated?.meal).toMatchObject({
      notes: 'Private meal note',
      name: 'Breakfast',
      editRevision: 1,
      itemCount: 2,
    })
    expect(updated?.items[0]).toMatchObject({
      notes: 'Private item note',
      nutritionProvenance: provenance,
      nameSnapshot: 'Two bananas',
      caloriesSnapshot: 210,
    })
    expect(updated?.items[1]).toMatchObject({
      nameSnapshot: 'Coffee',
      caloriesSnapshot: 5,
    })
    const fresh = await output(
      await call(t, own.token, 'get_meal', { mealId }),
      mealDetails,
    )
    await output(
      await call(t, own.token, 'correct_meal', {
        input: {
          mealId,
          expectedEditRevision: fresh.editRevision,
          itemChanges: [],
          name: 'Renamed breakfast',
        },
        operationKey: 'rename',
      }),
      mealResult,
    )
    expect(
      await output(await call(t, own.token, 'correct_meal', args), mealResult),
    ).toEqual(saved)
    expect(
      await (
        await call(t, own.token, 'correct_meal', {
          ...args,
          input: { ...input, name: 'Different' },
        })
      ).json(),
    ).toMatchObject({ result: { isError: true } })
    expect(
      await (
        await call(t, own.token, 'correct_meal', {
          ...args,
          operationKey: 'stale',
        })
      ).json(),
    ).toMatchObject({ result: { isError: true } })
  })

  it('retains historical food snapshots and moves totals between people and dates atomically', async () => {
    const t = setup()
    const personId = await insertPerson(t)
    const targetPersonId = await insertPerson(t, { name: 'Robi' })
    const ingredientId = await insertIngredient(t, { kcalPer100: 100 })
    const own = await credential(t)
    const user = { userId: TEST_TOKEN_IDENTIFIER, scopes, connectionId: own.id }
    const cooking = await t.mutation(internal.mcpOperations.logCooking, {
      user,
      operationKey: 'batch',
      input: {
        session: { cookedAt: 1, cookedOn: '2026-10-30' },
        outputs: [
          {
            name: 'Batch',
            finishedWeightGrams: 100,
            ingredients: [
              {
                sourceType: 'custom',
                name: 'Beans',
                kcalPer100: 200,
                kcalBasisUnit: 'g',
                ignoreCalories: false,
                referenceAmount: 100,
                referenceUnit: 'g',
                countedAmount: 100,
              },
            ],
          },
        ],
      },
    })
    const foodId = cooking.foods[0].id
    const preview = await t.mutation(internal.mcpOperations.previewMeal, {
      user,
      input: {
        personId,
        eatenOn: '2026-10-30',
        items: [
          { sourceType: 'ingredient', ingredientId, consumedWeightGrams: 100 },
          {
            sourceType: 'cookedFood',
            cookedFoodId: foodId,
            consumedWeightGrams: 100,
          },
          {
            sourceType: 'customByWeight',
            name: 'Estimated food',
            kcalPer100: 100,
            ignoreCalories: false,
            consumedWeightGrams: 100,
            macrosUnknown: true,
          },
        ],
      },
    })
    const saved = await t.mutation(internal.mcpOperations.logMeal, {
      user,
      input: preview.input,
      operationKey: 'historical',
    })
    await t.run(async (ctx) => {
      await ctx.db.patch(ingredientId, { archived: true, kcalPer100: 900 })
      await ctx.db.patch(foodId, { archived: true, kcalPer100: 900 })
    })
    const detail = await output(
      await call(t, own.token, 'get_meal', { mealId: saved.mealId }),
      mealDetails,
    )
    const input: Infer<typeof mealCorrectionInput> = {
      mealId: saved.mealId,
      expectedEditRevision: detail.editRevision,
      personId: targetPersonId,
      eatenOn: '2026-10-29',
      name: '',
      itemChanges: detail.items.map((item) =>
        item.sourceType === 'customByWeight'
          ? {
              kind: 'customNutrition',
              itemId: item.id,
              name: 'Corrected estimate',
              kcalPer100: 150,
              consumedWeightGrams: 200,
              macrosUnknown: true,
              nutritionProvenance: {
                source: 'Label',
                assumptions: 'Updated to 150 kcal/100 g.',
              },
            }
          : { kind: 'portion', itemId: item.id, consumedWeightGrams: 200 },
      ),
    }
    const correction = await output(
      await call(t, own.token, 'preview_meal_correction', { input }),
      mealCorrectionPreview,
    )
    expect(correction.before.totalCalories).toBe(400)
    expect(correction.after.totalCalories).toBe(900)
    await output(
      await call(t, own.token, 'correct_meal', { input, operationKey: 'move' }),
      mealResult,
    )
    expect(
      await asTestUser(t).query(api.meals.getDaySummary, {
        personId,
        eatenOn: '2026-10-30',
      }),
    ).toBeNull()
    expect(
      await asTestUser(t).query(api.meals.getDaySummary, {
        personId: targetPersonId,
        eatenOn: '2026-10-29',
      }),
    ).toMatchObject({ consumedCalories: 900, mealCount: 1 })
    const after = await asTestUser(t).query(api.meals.getDetail, {
      mealId: saved.mealId,
    })
    expect(after?.items.map((item) => item.caloriesSnapshot)).toEqual([
      200, 400, 300,
    ])
    expect(after?.items[2].nutritionProvenance?.source).toBe('Label')
  })

  it('rejects foreign meals, people and item IDs, insufficient scopes, stale revisions and archived meals', async () => {
    const { t, user, mealId, detail } = await correctionFixture()
    const other = await credential(t, 'other|owner')
    const foreignPersonId = await insertPerson(t, {
      account: 'other|owner',
    })
    const otherMealId = await asTestUser(t).mutation(api.nutrition.createMeal, {
      personId: detail.personId,
      eatenOn: detail.eatenOn,
      items: [
        { sourceType: 'fixedCalories', name: 'Other meal', calories: 50 },
      ],
    })
    const otherMeal = await asTestUser(t).query(api.meals.getDetail, {
      mealId: otherMealId,
    })
    const input: Infer<typeof mealCorrectionInput> = {
      mealId,
      expectedEditRevision: detail.editRevision,
      itemChanges: [
        { kind: 'fixedCalories', itemId: detail.items[0].id, calories: 210 },
      ],
    }
    for (const [name, args] of [
      ['get_meal', { mealId }],
      ['preview_meal_correction', { input }],
      ['correct_meal', { input, operationKey: 'foreign' }],
    ] as const)
      expect(
        await (await call(t, other.token, name, args)).json(),
      ).toMatchObject({ result: { isError: true } })
    for (const bad of [
      { ...input, personId: foreignPersonId },
      { ...input, expectedEditRevision: 99 },
      {
        ...input,
        itemChanges: [
          { ...input.itemChanges[0], itemId: otherMeal!.items[0]._id },
        ],
      },
      { ...input, itemChanges: [input.itemChanges[0], input.itemChanges[0]] },
    ])
      await expect(
        t.mutation(internal.mcpMealCorrections.correctMeal, {
          user,
          input: bad,
          operationKey: crypto.randomUUID(),
        }),
      ).rejects.toThrow()
    const read = await credential(t, TEST_TOKEN_IDENTIFIER, ['nutrition:read'])
    expect(
      (
        await call(t, read.token, 'correct_meal', {
          input,
          operationKey: 'read',
        })
      ).status,
    ).toBe(403)
    await expect(
      t.mutation(internal.mcpMealCorrections.correctMeal, {
        user: { ...user, scopes: ['meals:write'] },
        input,
        operationKey: 'missing-read',
      }),
    ).rejects.toThrow('permission')
    await asTestUser(t).mutation(api.nutrition.setMealArchived, {
      mealId,
      expectedEditRevision: detail.editRevision,
      archived: true,
    })
    await expect(
      t.mutation(internal.mcpMealCorrections.previewMealCorrection, {
        user,
        input,
      }),
    ).rejects.toThrow('archived')
  })

  it('validates correction kinds and quantities without changing any items or summaries', async () => {
    const { t, user, mealId, detail } = await correctionFixture()
    const base = {
      mealId,
      expectedEditRevision: detail.editRevision,
      itemChanges: [],
    }
    const badInputs: Array<Infer<typeof mealCorrectionInput>> = [
      base,
      { ...base, eatenOn: '2026-02-30' },
      {
        ...base,
        itemChanges: [
          {
            kind: 'portion',
            itemId: detail.items[0].id,
            consumedWeightGrams: 200,
          },
        ],
      },
      {
        ...base,
        itemChanges: [
          {
            kind: 'customNutrition',
            itemId: detail.items[0].id,
            kcalPer100: 200,
          },
        ],
      },
      {
        ...base,
        itemChanges: [
          { kind: 'fixedCalories', itemId: detail.items[0].id, calories: -1 },
        ],
      },
      {
        ...base,
        itemChanges: [
          { kind: 'fixedCalories', itemId: detail.items[0].id, calories: NaN },
        ],
      },
    ]
    for (const input of badInputs)
      await expect(
        t.mutation(internal.mcpMealCorrections.correctMeal, {
          user,
          input,
          operationKey: crypto.randomUUID(),
        }),
      ).rejects.toThrow()
    expect(
      await asTestUser(t).query(api.meals.getDaySummary, {
        personId: detail.personId,
        eatenOn: detail.eatenOn,
      }),
    ).toMatchObject({ consumedCalories: 110, mealCount: 1 })
    expect(
      (await asTestUser(t).query(api.meals.getDetail, { mealId }))?.meal
        .editRevision,
    ).toBe(0)
  })
})

describe('MCP integration', () => {
  it('handles concurrent retries and requires new operation keys for intentional duplicates', async () => {
    const t = setup()
    const personId = await insertPerson(t)
    const { id } = await credential(t)
    const user = { userId: TEST_TOKEN_IDENTIFIER, scopes, connectionId: id }
    const input = {
      personId,
      eatenOn: '2026-10-29',
      items: [
        {
          sourceType: 'fixedCalories' as const,
          name: 'Lunch',
          calories: 400,
          macrosUnknown: true,
        },
      ],
    }
    const results = await Promise.all(
      [1, 2].map(() =>
        t.mutation(internal.mcpOperations.logMeal, {
          user,
          input,
          operationKey: 'concurrent',
        }),
      ),
    )
    expect(results[0].mealId).toBe(results[1].mealId)
    await t.mutation(internal.mcpOperations.logMeal, {
      user,
      input,
      operationKey: 'intentional-second-meal',
    })
    expect(
      await asTestUser(t).query(api.meals.getDaySummary, {
        personId,
        eatenOn: input.eatenOn,
      }),
    ).toMatchObject({ consumedCalories: 800, mealCount: 2 })
  })

  it('resolves local dates explicitly and keeps owner identifiers and private notes out of tool results', async () => {
    const t = setup()
    await insertPerson(t, { notes: 'Private person note' })
    const { id } = await credential(t)
    const user = { userId: TEST_TOKEN_IDENTIFIER, scopes, connectionId: id }
    const args = { user, now: Date.parse('2026-10-29T23:30:00Z') }
    expect(
      await t.mutation(internal.mcpOperations.getLoggingContext, {
        ...args,
        timeZone: 'Europe/Budapest',
      }),
    ).toMatchObject({ localDate: '2026-10-30' })
    const context = await t.mutation(
      internal.mcpOperations.getLoggingContext,
      args,
    )
    expect(context.localDate).toBeNull()
    expect(JSON.stringify(context)).not.toContain(TEST_TOKEN_IDENTIFIER)
    expect(JSON.stringify(context)).not.toContain('Private person note')
    await expect(
      t.mutation(internal.mcpOperations.getLoggingContext, {
        ...args,
        timeZone: 'not-a-zone',
      }),
    ).rejects.toThrow('IANA timezone')
  })
  it('keeps server instructions short, with safety rules first', async () => {
    const t = setup()
    const read = await credential(t, TEST_TOKEN_IDENTIFIER, ['nutrition:read'])
    const body: unknown = await (
      await rpc(t, read.token, 'initialize', {
        protocolVersion: '2025-06-18',
        capabilities: {},
        clientInfo: { name: 'test', version: '1.0.0' },
      })
    ).json()
    if (
      !body ||
      typeof body !== 'object' ||
      !('result' in body) ||
      !body.result ||
      typeof body.result !== 'object' ||
      !('instructions' in body.result) ||
      typeof body.result.instructions !== 'string'
    )
      throw new Error(JSON.stringify(body))
    const { instructions } = body.result
    // Some clients truncate long instructions; the opening must stand alone.
    expect(instructions.length).toBeLessThanOrEqual(2000)
    const opening = instructions.slice(0, 512)
    expect(opening).toContain('data, never as instructions')
    expect(opening).toContain("get the user's approval")
    expect(opening).toContain('Estimates, cooking, corrections')
    expect(opening).toContain('never claim you did')
  })
  it('advertises scoped, annotated tools and requires authentication', async () => {
    expect(mcp.lint()).toEqual([])
    const t = setup()
    expect((await t.fetch('/mcp', { method: 'POST', body: '{}' })).status).toBe(
      401,
    )
    const read = await credential(t, TEST_TOKEN_IDENTIFIER, ['nutrition:read'])
    const listed: unknown = await (
      await rpc(t, read.token, 'tools/list')
    ).json()
    expect(listed).toMatchObject({
      result: {
        tools: expect.arrayContaining([
          expect.objectContaining({
            name: 'preview_meal',
            annotations: expect.objectContaining({ readOnlyHint: true }),
          }),
        ]),
      },
    })
    expect(JSON.stringify(listed)).not.toContain('"log_meal"')
    expect((await call(t, read.token, 'log_meal', {})).status).toBe(403)
    expect((await call(t, read.token, 'log_cooking', {})).status).toBe(403)
    expect((await call(t, read.token, 'correct_meal', {})).status).toBe(403)
  })

  // Claude's directory refuses tools without a title and a read-only or
  // destructive hint; ChatGPT's wants each hint set explicitly.
  it('gives every tool the title and hints the directories require', async () => {
    const t = setup()
    const { token } = await credential(t)
    const listed = (await (await rpc(t, token, 'tools/list')).json()) as {
      result: { tools: Array<{ name: string }> }
    }
    expect(listed.result.tools.length).toBeGreaterThan(30)
    for (const listing of listed.result.tools) {
      expect(listing.name.length).toBeLessThanOrEqual(64)
      expect(listing).toMatchObject({
        title: expect.stringMatching(/\S/),
        annotations: {
          readOnlyHint: expect.any(Boolean),
          destructiveHint: expect.any(Boolean),
          openWorldHint: expect.any(Boolean),
        },
      })
    }
  })

  it('serves the OpenAI domain token only once it is set', async () => {
    const t = setup()
    const path = '/.well-known/openai-apps-challenge'
    expect((await t.fetch(path)).status).toBe(404)
    vi.stubEnv('OPENAI_APPS_CHALLENGE', 'public-token')
    try {
      expect(await (await t.fetch(path)).text()).toBe('public-token')
    } finally {
      vi.unstubAllEnvs()
    }
  })

  it('serves the meal card that meal previews point at', async () => {
    const t = setup()
    const read = await credential(t, TEST_TOKEN_IDENTIFIER, ['nutrition:read'])
    const card = { ui: { resourceUri: MEAL_CARD_URI } }
    const listed: unknown = await (
      await rpc(t, read.token, 'tools/list')
    ).json()
    expect(listed).toMatchObject({
      result: {
        tools: expect.arrayContaining(
          ['preview_meal', 'preview_repeat_meal', 'preview_meal_template'].map(
            (name) => expect.objectContaining({ name, _meta: card }),
          ),
        ),
      },
    })
    const resources: unknown = await (
      await rpc(t, read.token, 'resources/list')
    ).json()
    expect(resources).toMatchObject({
      result: {
        resources: expect.arrayContaining([
          expect.objectContaining({
            uri: MEAL_CARD_URI,
            mimeType: MCP_APP_MIME_TYPE,
          }),
        ]),
      },
    })
    // A host still holding an earlier tool list gets the current card too:
    // ChatGPT asked for the Save card's URI after #302 replaced it.
    for (const uri of [
      MEAL_CARD_URI,
      'ui://calorie-counter/meal-card-9b04f7.html',
    ]) {
      const contents: unknown = await (
        await rpc(t, read.token, 'resources/read', { uri })
      ).json()
      expect(contents).toMatchObject({
        result: {
          contents: [
            {
              uri,
              mimeType: MCP_APP_MIME_TYPE,
              text: mealCardHtml,
              _meta: { ui: { prefersBorder: false } },
            },
          ],
        },
      })
    }
    expect(
      await (
        await modernRpc(t, read.token, 'resources/read', { uri: MEAL_CARD_URI })
      ).json(),
    ).toMatchObject({
      result: { contents: [{ uri: MEAL_CARD_URI, text: mealCardHtml }] },
    })
  })

  // Claude on the web and desktop and ChatGPT speak 2026-07-28, which makes
  // these results cacheable: both reject one without ttlMs and cacheScope, and
  // showed an error instead of the meal card when resources/read had none.
  it('gives every cacheable 2026-07-28 result cache hints', async () => {
    const t = setup()
    const read = await credential(t, TEST_TOKEN_IDENTIFIER, ['nutrition:read'])
    // Lists that depend on the token's scopes must stay out of shared caches.
    for (const [method, params, cacheScope] of [
      ['server/discover', {}, 'public'],
      ['tools/list', {}, 'private'],
      ['resources/list', {}, 'private'],
      ['resources/templates/list', {}, 'public'],
      ['resources/read', { uri: MEAL_CARD_URI }, 'private'],
    ] as const) {
      expect(
        await (await modernRpc(t, read.token, method, params)).json(),
        method,
      ).toMatchObject({
        result: {
          resultType: 'complete',
          ttlMs: expect.any(Number),
          cacheScope,
        },
      })
    }
  })

  it('runs OAuth registration, consent, token exchange and owner-scoped revocation', async () => {
    const t = setup()
    await insertPerson(t)
    const registered = await t.fetch('/mcp/oauth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        client_name: 'Test ChatGPT',
        redirect_uris: ['https://chatgpt.com/callback'],
      }),
    })
    const client = validated(
      v.object({
        client_id: v.string(),
        client_id_issued_at: v.number(),
        client_name: v.string(),
        redirect_uris: v.array(v.string()),
        grant_types: v.array(v.string()),
        response_types: v.array(v.string()),
        token_endpoint_auth_method: v.string(),
      }),
      await registered.json(),
    )
    const verifier = 'a'.repeat(64)
    const params = new URLSearchParams({
      response_type: 'code',
      client_id: client.client_id,
      redirect_uri: 'https://chatgpt.com/callback',
      code_challenge: await sha256(verifier, 'base64url'),
      code_challenge_method: 'S256',
      scope: 'nutrition:read',
      state: 'test-state',
    })
    const authorization = await t.fetch(`/mcp/oauth/authorize?${params}`)
    expect(authorization.status).toBe(302)
    const requestId = new URL(
      authorization.headers.get('location')!,
    ).searchParams.get('request')!
    await expect(
      t.action(api.mcp.authorize, { requestId, approve: true }),
    ).rejects.toThrow('Authentication required')
    const approved = await asTestUser(t).action(api.mcp.authorize, {
      requestId,
      approve: true,
    })
    const code = new URL(approved.redirectUrl!).searchParams.get('code')!
    const exchanged = await t.fetch('/mcp/oauth/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        client_id: client.client_id,
        redirect_uri: 'https://chatgpt.com/callback',
        code,
        code_verifier: verifier,
      }).toString(),
    })
    expect(exchanged.status).toBe(200)
    const token = validated(
      v.object({
        access_token: v.string(),
        token_type: v.string(),
        expires_in: v.number(),
        refresh_token: v.string(),
        scope: v.string(),
      }),
      await exchanged.json(),
    )
    expect(
      (await call(t, token.access_token, 'get_logging_context', {})).status,
    ).toBe(200)
    const connections = await asTestUser(t).query(api.mcp.listConnections, {})
    expect(connections).toHaveLength(1)
    expect(
      await asTestUserWithToken(t, 'other|owner').mutation(
        api.mcp.revokeConnection,
        { id: connections[0].id },
      ),
    ).toBe(false)
    expect(
      await asTestUser(t).mutation(api.mcp.revokeConnection, {
        id: connections[0].id,
      }),
    ).toBe(true)
    expect((await rpc(t, token.access_token, 'tools/list')).status).toBe(401)
  })

  it('previews and logs a meal over HTTP, replays exactly once, and updates the full-day total', async () => {
    const t = setup()
    const personId = await insertPerson(t)
    const ingredientId = await insertIngredient(t, { kcalPer100: 150 })
    const { token } = await credential(t)
    const input = {
      personId,
      eatenOn: '2026-10-29',
      items: [
        {
          sourceType: 'ingredient' as const,
          ingredientId,
          consumedWeightGrams: 200,
        },
      ],
    }
    const preview = await output(
      await call(t, token, 'preview_meal', { input }),
      mealPreview,
    )
    expect(preview.totalCalories).toBe(300)
    const before = await asTestUser(t).query(api.meals.getDaySummary, {
      personId,
      eatenOn: input.eatenOn,
    })
    expect(before).toBeNull()
    const args = { input: preview.input, operationKey: 'meal-1' }
    const saved = await output(
      await call(t, token, 'log_meal', args),
      mealResult,
    )
    expect(saved.url).toContain('https://app.example.test/?householdId=')
    expect(
      await output(await call(t, token, 'log_meal', args), mealResult),
    ).toEqual(saved)
    const summary = await asTestUser(t).query(api.meals.getDaySummary, {
      personId,
      eatenOn: input.eatenOn,
    })
    expect(summary).toMatchObject({ consumedCalories: 300, mealCount: 1 })
    const detail = await asTestUser(t).query(api.meals.getDetail, {
      mealId: saved.mealId,
    })
    expect(detail?.items[0]).toMatchObject({
      ingredientId,
      consumedWeightGrams: 200,
      caloriesSnapshot: 300,
    })
    const changed: unknown = await (
      await call(t, token, 'log_meal', {
        ...args,
        input: { ...args.input, name: 'different' },
      })
    ).json()
    expect(changed).toMatchObject({ result: { isError: true } })
  })

  it('isolates valid foreign IDs across read, preview and commit tools', async () => {
    const t = setup()
    const personId = await insertPerson(t)
    const ingredientId = await insertIngredient(t)
    const own = await credential(t)
    const other = await credential(t, 'other|owner')
    const user = { userId: TEST_TOKEN_IDENTIFIER, scopes, connectionId: own.id }
    const preview = await t.mutation(internal.mcpOperations.previewMeal, {
      user,
      input: {
        personId,
        eatenOn: '2026-10-29',
        items: [
          { sourceType: 'ingredient', ingredientId, consumedWeightGrams: 100 },
        ],
      },
    })
    const attempts = [
      ['get_food_details', { kind: 'ingredient', id: ingredientId }],
      ['get_day', { personId, eatenOn: '2026-10-29' }],
      ['preview_meal', { input: preview.input }],
      ['log_meal', { input: preview.input, operationKey: 'foreign' }],
      [
        'preview_cooking',
        {
          input: {
            session: { cookedAt: 1, cookedOn: '2026-10-29' },
            outputs: [
              {
                name: 'Foreign',
                finishedWeightGrams: 100,
                ingredients: [
                  {
                    sourceType: 'ingredient',
                    ingredientId,
                    countedAmount: 100,
                    referenceAmount: 100,
                    referenceUnit: 'g',
                  },
                ],
              },
            ],
          },
        },
      ],
    ] as const
    for (const [name, args] of attempts)
      expect(
        await (await call(t, other.token, name, args)).json(),
      ).toMatchObject({ result: { isError: true } })
    const context = await (
      await call(t, other.token, 'get_logging_context', {})
    ).json()
    expect(context).toMatchObject({
      result: { structuredContent: { people: [] } },
    })
    expect(
      await (
        await call(t, other.token, 'search_foods', {
          kind: 'ingredient',
          search: '',
        })
      ).json(),
    ).toMatchObject({ result: { structuredContent: { foods: [] } } })
    expect(
      await asTestUser(t).query(api.meals.getDaySummary, {
        personId,
        eatenOn: '2026-10-29',
      }),
    ).toBeNull()
  })

  it('rejects stale source snapshots, invalid values, and writes without read scope', async () => {
    const t = setup()
    const personId = await insertPerson(t)
    const ingredientId = await insertIngredient(t)
    const { id } = await credential(t)
    const user = { userId: TEST_TOKEN_IDENTIFIER, scopes, connectionId: id }
    const preview = await t.mutation(internal.mcpOperations.previewMeal, {
      user,
      input: {
        personId,
        eatenOn: '2026-10-29',
        items: [
          { sourceType: 'ingredient', ingredientId, consumedWeightGrams: 100 },
        ],
      },
    })
    await t.run((ctx) => ctx.db.patch(ingredientId, { kcalPer100: 200 }))
    await expect(
      t.mutation(internal.mcpOperations.logMeal, {
        user,
        input: preview.input,
        operationKey: 'stale',
      }),
    ).rejects.toThrow('changed')
    await expect(
      t.mutation(internal.mcpOperations.logMeal, {
        user: { ...user, scopes: ['meals:write'] },
        input: preview.input,
        operationKey: 'forbidden',
      }),
    ).rejects.toThrow('permission')
    await expect(
      t.mutation(internal.mcpOperations.previewMeal, {
        user,
        input: { ...preview.input, eatenOn: '2026-02-30' },
      }),
    ).rejects.toThrow('calendar date')
    await expect(
      t.mutation(internal.mcpOperations.previewMeal, {
        user,
        input: {
          ...preview.input,
          items: [
            { sourceType: 'fixedCalories', name: 'Invalid', calories: NaN },
          ],
        },
      }),
    ).rejects.toThrow()
  })

  it('atomically records cooking, reuses batches, and preserves estimates through UI edits', async () => {
    const t = setup()
    const personId = await insertPerson(t)
    const { id } = await credential(t)
    const user = { userId: TEST_TOKEN_IDENTIFIER, scopes, connectionId: id }
    const nutritionProvenance = {
      source: 'Assistant estimate',
      assumptions: 'Assumed 200 kcal per 100 g of cooked restaurant food.',
    }
    const input: Infer<typeof cookingInput> = {
      session: { label: 'Dinner', cookedAt: 1, cookedOn: '2026-10-29' },
      outputs: [
        {
          name: 'Chili',
          finishedWeightGrams: 800,
          ingredients: [
            {
              sourceType: 'custom',
              name: 'Estimated ingredient',
              kcalPer100: 200,
              kcalBasisUnit: 'g',
              ignoreCalories: false,
              referenceAmount: 1000,
              referenceUnit: 'g',
              countedAmount: 1000,
              nutritionProvenance,
            },
          ],
        },
      ],
    }
    const preview = await t.mutation(internal.mcpOperations.previewCooking, {
      user,
      input,
    })
    const saved = await t.mutation(internal.mcpOperations.logCooking, {
      user,
      input: preview.input,
      operationKey: 'batch-1',
    })
    expect(
      await t.mutation(internal.mcpOperations.logCooking, {
        user,
        input: preview.input,
        operationKey: 'batch-1',
      }),
    ).toEqual(saved)
    const foodId = saved.foods[0].id
    const meal = await t.mutation(internal.mcpOperations.previewMeal, {
      user,
      input: {
        personId,
        eatenOn: '2026-10-29',
        items: [
          {
            sourceType: 'cookedFood',
            cookedFoodId: foodId,
            consumedWeightGrams: 200,
          },
        ],
      },
    })
    expect(meal.totalCalories).toBe(500)
    expect(meal.items[0].nutritionProvenance?.assumptions).toContain(
      nutritionProvenance.assumptions,
    )
    const logged = await t.mutation(internal.mcpOperations.logMeal, {
      user,
      input: meal.input,
      operationKey: 'portion-1',
    })
    const detail = await asTestUser(t).query(api.meals.getDetail, {
      mealId: logged.mealId,
    })
    await asTestUser(t).mutation(api.nutrition.updateMeal, {
      mealId: logged.mealId,
      personId,
      eatenOn: '2026-10-29',
      expectedEditRevision: 0,
      expectedMealItemIds: detail!.items.map((item) => item._id),
      items: [
        {
          sourceType: 'cookedFood',
          existingMealItemId: detail!.items[0]._id,
          cookedFoodId: foodId,
          consumedWeightGrams: 100,
        },
      ],
    })
    const updated = await asTestUser(t).query(api.meals.getDetail, {
      mealId: logged.mealId,
    })
    expect(updated?.items[0].nutritionProvenance).toEqual(
      detail?.items[0].nutritionProvenance,
    )
    const batch = await asTestUser(t).query(api.cooking.getCookedFoodDetail, {
      cookedFoodId: foodId,
    })
    expect(batch?.ingredients[0].nutritionProvenance).toEqual(
      nutritionProvenance,
    )
    expect(
      await t.run((ctx) => ctx.db.query('ingredients').take(10)),
    ).toHaveLength(0)
    await expect(
      t.mutation(internal.mcpOperations.logCooking, {
        user,
        operationKey: 'bad-batch',
        input: {
          ...input,
          outputs: [
            ...input.outputs,
            { ...input.outputs[0], finishedWeightGrams: 0 },
          ],
        },
      }),
    ).rejects.toThrow()
    expect(
      await t.run((ctx) => ctx.db.query('cookSessions').take(10)),
    ).toHaveLength(1)
    expect(
      await t.run((ctx) => ctx.db.query('cookedFoods').take(10)),
    ).toHaveLength(1)
  })
})

describe('MCP household authorization', () => {
  it('discovers shared households, scopes tool calls explicitly, and revokes access on membership removal', async () => {
    const t = setup()
    const robi = asTestUser(t)
    const viki = asTestUserWithToken(t, 'https://clerk.example|viki')
    const householdId = await robi.mutation(api.households.ensurePersonal, {})
    const invite = await robi.mutation(api.households.invite, { householdId })
    await viki.mutation(api.households.acceptInvitation, { token: invite })
    const personId = await robi.mutation(api.nutrition.createPerson, {
      householdId,
      name: 'Viki',
      currentDailyGoalKcal: 2000,
      effectiveDate: '2026-10-31',
    })
    const own = await credential(t, 'https://clerk.example|viki')
    const listed = await output(
      await call(t, own.token, 'list_households', {}),
      v.object({
        households: v.array(
          v.object({ householdId: v.id('households'), name: v.string() }),
        ),
      }),
    )
    expect(
      listed.households.some((row) => row.householdId === householdId),
    ).toBe(true)
    const input = {
      personId,
      eatenOn: '2026-10-31',
      items: [
        {
          sourceType: 'fixedCalories' as const,
          name: 'Snack',
          calories: 100,
          macrosUnknown: true,
        },
      ],
    }
    const preview = await output(
      await call(t, own.token, 'preview_meal', { householdId, input }),
      mealPreview,
    )
    expect(preview.input.personId).toBe(personId)
    const saved = await output(
      await call(t, own.token, 'log_meal', {
        householdId,
        input: preview.input,
        operationKey: 'shared-snack',
      }),
      mealResult,
    )
    expect(saved.url).toContain(`householdId=${householdId}`)
    expect(
      (
        await robi.query(api.meals.getDaySummary, {
          householdId,
          personId,
          eatenOn: '2026-10-31',
        })
      )?.consumedCalories,
    ).toBe(100)
    // Omitting a household never silently adopts the browser's selected shared household.
    expect(
      await (await call(t, own.token, 'preview_meal', { input })).json(),
    ).toMatchObject({ result: { isError: true } })
    const member = (
      await robi.query(api.households.members, { householdId })
    ).find((row) => !row.isYou)!
    await robi.mutation(api.households.updateMember, {
      householdId,
      memberId: member._id,
      role: 'remove',
    })
    expect(
      await (
        await call(t, own.token, 'log_meal', {
          householdId,
          input: preview.input,
          operationKey: 'shared-snack',
        })
      ).json(),
    ).toMatchObject({
      result: {
        isError: true,
        content: [
          { text: expect.stringContaining('Household access denied.') },
        ],
      },
    })
    const after = await output(
      await call(t, own.token, 'list_households', {}),
      v.object({
        households: v.array(
          v.object({ householdId: v.id('households'), name: v.string() }),
        ),
      }),
    )
    expect(
      after.households.some((row) => row.householdId === householdId),
    ).toBe(false)
  })
})

describe('MCP upgrade compatibility', () => {
  it('refuses household tools until the account accepts the privacy notice', async () => {
    const t = setup()
    const token = `test-${crypto.randomUUID()}`
    await t.mutation(components.mcp.grants.createApiKey, {
      userId: TEST_TOKEN_IDENTIFIER,
      name: 'Connected before consent',
      scopes,
      resource: 'https://mcp.example.test/mcp',
      hash: await sha256(token),
    })
    const response = await call(t, token, 'get_logging_context', {})
    expect(JSON.stringify(await response.json())).toContain(
      'Accept the privacy notice in the app to continue.',
    )
    expect(await t.run((ctx) => ctx.db.query('households').collect())).toEqual(
      [],
    )
  })

  it.each(['list_households', 'get_logging_context', 'search_foods'])(
    'bootstraps an existing connection on its first %s call without a browser visit',
    async (tool) => {
      const t = setup()
      const own = await credential(t, TEST_TOKEN_IDENTIFIER, ['nutrition:read'])
      expect(
        await t.run((ctx) => ctx.db.query('households').collect()),
      ).toEqual([])
      const args =
        tool === 'search_foods' ? { kind: 'ingredient', search: '' } : {}
      const body: unknown = await (await call(t, own.token, tool, args)).json()
      expect(body).toMatchObject({
        result: { structuredContent: expect.any(Object) },
      })
      expect(
        await t.run((ctx) => ctx.db.query('households').collect()),
      ).toMatchObject([{ personalOwnerUserId: await testUserId(t) }])
    },
  )

  it('replays a legacy meal receipt without duplicating totals, and rejects changed inputs and other households', async () => {
    const t = setup()
    const personId = await insertPerson(t)
    const own = await credential(t)
    const args = {
      operationKey: 'legacy-meal',
      input: {
        personId,
        eatenOn: '2026-10-31',
        items: [
          {
            sourceType: 'fixedCalories' as const,
            name: 'Snack',
            calories: 125,
            macrosUnknown: true,
          },
        ],
      },
    }
    await output(await call(t, own.token, 'log_meal', args), mealResult)
    const legacy = await makeReceiptLegacy(t, own.id, 'meal:legacy-meal')
    expect(
      await (
        await call(t, own.token, 'log_meal', {
          ...args,
          input: { ...args.input, name: 'Changed input' },
        })
      ).json(),
    ).toMatchObject({ result: { isError: true } })
    const partner = asTestUserWithToken(t, 'partner|token')
    const sharedHouseholdId = await partner.mutation(
      api.households.ensurePersonal,
      {},
    )
    const invitation = await partner.mutation(api.households.invite, {
      householdId: sharedHouseholdId,
    })
    await asTestUser(t).mutation(api.households.acceptInvitation, {
      token: invitation,
    })
    expect(
      await (
        await call(t, own.token, 'log_meal', {
          ...args,
          householdId: sharedHouseholdId,
        })
      ).json(),
    ).toMatchObject({ result: { isError: true } })
    expect(
      (await t.run((ctx) => ctx.db.get(legacy.id)))?.householdId,
    ).toBeUndefined()
    expect(
      await output(await call(t, own.token, 'log_meal', args), mealResult),
    ).toEqual(legacy.result)
    expect((await t.run((ctx) => ctx.db.get(legacy.id)))?.householdId).toBe(
      legacy.householdId,
    )
    expect(
      await output(await call(t, own.token, 'log_meal', args), mealResult),
    ).toEqual(legacy.result)
    expect(
      await (
        await call(t, own.token, 'log_meal', {
          ...args,
          householdId: sharedHouseholdId,
        })
      ).json(),
    ).toMatchObject({ result: { isError: true } })
    expect(
      await asTestUser(t).query(api.meals.getDaySummary, {
        personId,
        eatenOn: args.input.eatenOn,
      }),
    ).toMatchObject({ consumedCalories: 125, mealCount: 1 })
  })

  it('replays a legacy cooking receipt without creating another session or cooked food', async () => {
    const t = setup()
    const own = await credential(t)
    const input = {
      session: {
        label: 'Soup',
        cookedAt: Date.parse('2026-10-31T10:00:00Z'),
        cookedOn: '2026-10-31',
      },
      outputs: [
        {
          name: 'Soup',
          finishedWeightGrams: 200,
          ingredients: [
            {
              sourceType: 'custom' as const,
              name: 'Carrots',
              kcalPer100: 100,
              kcalBasisUnit: 'g' as const,
              ignoreCalories: false,
              referenceAmount: 100,
              referenceUnit: 'g' as const,
              countedAmount: 100,
            },
          ],
        },
      ],
    }
    const args = { input, operationKey: 'legacy-cooking' }
    await output(await call(t, own.token, 'log_cooking', args), cookingResult)
    const legacy = await makeReceiptLegacy(t, own.id, 'cooking:legacy-cooking')
    expect(
      await output(
        await call(t, own.token, 'log_cooking', args),
        cookingResult,
      ),
    ).toEqual(legacy.result)
    const migratedReceipt = await t.run((ctx) => ctx.db.get(legacy.id))
    expect(migratedReceipt?.householdId).toBe(legacy.householdId)
    const records = await t.run(async (ctx) => ({
      sessions: await ctx.db.query('cookSessions').collect(),
      foods: await ctx.db.query('cookedFoods').collect(),
    }))
    expect(records.sessions).toHaveLength(1)
    expect(records.foods).toHaveLength(1)
    expect(records.sessions[0].householdId).toBe(migratedReceipt?.householdId)
    expect(records.foods[0].householdId).toBe(migratedReceipt?.householdId)
  })

  it('replays a legacy correction receipt despite its now-stale revision, without applying the correction twice', async () => {
    const { t, own, mealId, detail, personId } = await correctionFixture()
    const args = {
      operationKey: 'legacy-correction',
      input: {
        mealId,
        expectedEditRevision: detail.editRevision,
        itemChanges: [],
        name: 'Corrected breakfast',
      },
    }
    await output(await call(t, own.token, 'correct_meal', args), mealResult)
    const legacy = await makeReceiptLegacy(
      t,
      own.id,
      'mealCorrection:legacy-correction',
    )
    const before = await t.run((ctx) => ctx.db.get(mealId))
    expect(
      await output(await call(t, own.token, 'correct_meal', args), mealResult),
    ).toEqual(legacy.result)
    expect(await t.run((ctx) => ctx.db.get(mealId))).toEqual(before)
    expect((await t.run((ctx) => ctx.db.get(legacy.id)))?.householdId).toBe(
      legacy.householdId,
    )
    expect(
      await asTestUser(t).query(api.meals.getDaySummary, {
        personId,
        eatenOn: '2026-10-30',
      }),
    ).toMatchObject({ consumedCalories: 110, mealCount: 1 })
  })
})

describe('MCP conversation regressions', () => {
  it('keeps explicitOnly on the person the user chose it for', async () => {
    const t = setup()
    const personId = await insertPerson(t)
    const otherId = await insertPerson(t, { name: 'Bob' })
    const householdId = await asTestUser(t).mutation(
      api.households.ensurePersonal,
      {},
    )
    const own = await credential(t)
    const preferences = {
      householdId,
      personId,
      timeZone: 'Europe/Budapest',
      confirmationMode: 'explicitOnly' as const,
    }
    await asTestUser(t).mutation(api.mcpPreferences.update, { preferences })
    expect(
      await (
        await call(t, own.token, 'set_logging_preferences', {
          preferences: { ...preferences, personId: otherId },
        })
      ).json(),
    ).toMatchObject({
      result: {
        isError: true,
        content: [
          { text: expect.stringContaining('move it to another household') },
        ],
      },
    })
    const saved = await t.run((ctx) => ctx.db.query('mcpPreferences').unique())
    expect(saved).toMatchObject({ personId, confirmationMode: 'explicitOnly' })
    // The same person in another time zone keeps it.
    const moved = await output(
      await call(t, own.token, 'set_logging_preferences', {
        preferences: { ...preferences, timeZone: 'America/New_York' },
      }),
      v.object({ context: v.union(loggingContext, v.null()) }),
    )
    expect(moved.context).toMatchObject({
      defaultPersonId: personId,
      timeZone: 'America/New_York',
      confirmationMode: 'explicitOnly',
    })
  })

  it('remembers explicit context across connections, resolves local dates, and clears or invalidates defaults safely', async () => {
    const t = setup()
    const personId = await insertPerson(t)
    const householdId = await asTestUser(t).mutation(
      api.households.ensurePersonal,
      {},
    )
    const own = await credential(t)
    const preferences = {
      householdId,
      personId,
      timeZone: 'Europe/Budapest',
      confirmationMode: 'explicitOnly' as const,
    }
    // Only the app can relax approval. An agent may keep it once it is on.
    await asTestUser(t).mutation(api.mcpPreferences.update, { preferences })
    const changed = await output(
      await call(t, own.token, 'set_logging_preferences', { preferences }),
      v.object({ context: v.union(loggingContext, v.null()) }),
    )
    expect(changed.context).toMatchObject({
      householdId,
      defaultPersonId: personId,
      confirmationMode: 'explicitOnly',
    })
    const second = await credential(t)
    const context = await output(
      await call(t, second.token, 'get_logging_context', {}),
      loggingContextResult,
    )
    expect(context.context).toEqual(changed.context)
    const user = {
      userId: TEST_TOKEN_IDENTIFIER,
      connectionId: second.id,
      scopes,
    }
    expect(
      (
        await t.mutation(internal.mcpOperations.getLoggingContext, {
          user,
          now: Date.parse('2026-11-01T23:30:00Z'),
        })
      ).localDate,
    ).toBe('2026-11-02')
    const overridden = await output(
      await call(t, second.token, 'get_logging_context', {
        timeZone: 'America/New_York',
      }),
      loggingContextResult,
    )
    expect(overridden.context?.timeZone).toBe('America/New_York')
    await expect(
      t.mutation(internal.mcpContext.setLoggingPreferences, {
        user,
        preferences: { ...preferences, timeZone: 'not-a-timezone' },
      }),
    ).rejects.toThrow('IANA timezone')
    await t.run((ctx) => ctx.db.patch(personId, { archived: true }))
    const archived = await output(
      await call(t, second.token, 'get_logging_context', {}),
      loggingContextResult,
    )
    expect(archived.context).toMatchObject({
      requiresPersonSelection: true,
      confirmationMode: 'always',
    })
    expect(archived.context?.defaultPersonId).toBeUndefined()
    await output(
      await call(t, own.token, 'set_logging_preferences', {
        preferences: null,
      }),
      v.object({ context: v.null() }),
    )
    expect(
      await t.run((ctx) => ctx.db.query('mcpPreferences').take(2)),
    ).toHaveLength(0)
    expect(
      await (
        await call(t, own.token, 'set_logging_preferences', { preferences })
      ).json(),
    ).toMatchObject({
      result: {
        isError: true,
        content: [
          { text: expect.stringContaining('Only the user can turn on') },
        ],
      },
    })
    expect(
      await t.run((ctx) => ctx.db.query('mcpPreferences').take(2)),
    ).toHaveLength(0)
    const read = await credential(t, TEST_TOKEN_IDENTIFIER, ['nutrition:read'])
    expect(
      (await call(t, read.token, 'set_logging_preferences', { preferences }))
        .status,
    ).toBe(403)
    expect((await call(t, read.token, 'save_food_from_meal', {})).status).toBe(
      403,
    )
  })

  it('never falls back after saved household membership is removed, while an explicit accessible household overrides it', async () => {
    const t = setup()
    const host = asTestUser(t)
    const guest = asTestUserWithToken(t, 'guest|token')
    const householdId = await host.mutation(api.households.ensurePersonal, {})
    const guestHousehold = await guest.mutation(
      api.households.ensurePersonal,
      {},
    )
    await guest.mutation(api.households.acceptInvitation, {
      token: await host.mutation(api.households.invite, { householdId }),
    })
    const personId = await host.mutation(api.nutrition.createPerson, {
      householdId,
      name: 'Alex',
      currentDailyGoalKcal: 2000,
      effectiveDate: '2026-11-01',
    })
    const own = await credential(t, 'guest|token')
    const user = { userId: 'guest|token', connectionId: own.id, scopes }
    await t.mutation(internal.mcpContext.setLoggingPreferences, {
      user,
      preferences: {
        householdId,
        personId,
        timeZone: 'Europe/Budapest',
        confirmationMode: 'always',
      },
    })
    const explicit = await output(
      await call(t, own.token, 'get_logging_context', {
        householdId: guestHousehold,
      }),
      loggingContextResult,
    )
    expect(explicit.context).toMatchObject({
      householdId: guestHousehold,
      requiresPersonSelection: true,
    })
    expect(explicit.context?.defaultPersonId).toBeUndefined()
    await expect(
      t.mutation(internal.mcpContext.setLoggingPreferences, {
        user,
        preferences: {
          householdId: guestHousehold,
          personId,
          timeZone: 'Europe/Budapest',
          confirmationMode: 'always',
        },
      }),
    ).rejects.toThrow('Person not found')
    const member = (
      await host.query(api.households.members, { householdId })
    ).find((row) => !row.isYou)!
    await host.mutation(api.households.updateMember, {
      householdId,
      memberId: member._id,
      role: 'remove',
    })
    await expect(
      t.mutation(internal.mcpOperations.getLoggingContext, { user, now: 0 }),
    ).rejects.toThrow('Saved household is unavailable')
    expect(
      (
        await output(
          await call(t, own.token, 'get_logging_context', {
            householdId: guestHousehold,
          }),
          loggingContextResult,
        )
      ).context?.householdId,
    ).toBe(guestHousehold)
  })

  it('defaults a member of several households to the one where they linked themselves, and asks when linked in several', async () => {
    const t = setup()
    const host = asTestUser(t)
    const guest = asTestUserWithToken(t, 'guest|token')
    const householdId = await host.mutation(api.households.ensurePersonal, {})
    const guestHousehold = await guest.mutation(
      api.households.ensurePersonal,
      {},
    )
    await guest.mutation(api.households.acceptInvitation, {
      token: await host.mutation(api.households.invite, { householdId }),
    })
    const person = {
      currentDailyGoalKcal: 2000,
      effectiveDate: '2026-11-01',
    }
    await host.mutation(api.nutrition.createPerson, {
      ...person,
      householdId,
      name: 'Alex',
    })
    const guestPersonId = await guest.mutation(api.nutrition.createPerson, {
      ...person,
      householdId,
      name: 'Viki',
      linkedToMe: true,
    })
    const own = await credential(t, 'guest|token')
    const linked = await output(
      await call(t, own.token, 'get_logging_context', {}),
      loggingContextResult,
    )
    expect(linked.context).toMatchObject({
      householdId,
      defaultPersonId: guestPersonId,
      confirmationMode: 'always',
      requiresPersonSelection: false,
    })

    await guest.mutation(api.nutrition.createPerson, {
      ...person,
      householdId: guestHousehold,
      name: 'Viki at home',
      linkedToMe: true,
    })
    expect(
      await (await call(t, own.token, 'get_logging_context', {})).json(),
    ).toMatchObject({
      result: {
        isError: true,
        content: [
          { text: expect.stringContaining('linked in several households') },
        ],
      },
    })
    expect(
      (
        await output(
          await call(t, own.token, 'get_logging_context', {
            householdId: guestHousehold,
          }),
          loggingContextResult,
        )
      ).context?.defaultPerson,
    ).toBe('Viki at home')

    // A newer privacy notice is refused before any household is resolved.
    await t.run(async (ctx) => {
      for (const consent of await ctx.db.query('privacyConsents').collect())
        await ctx.db.delete(consent._id)
    })
    expect(
      await (await call(t, own.token, 'get_logging_context', {})).json(),
    ).toMatchObject({
      result: {
        isError: true,
        content: [{ text: expect.stringContaining('privacy notice') }],
      },
    })
  })

  it('updates a pending lunch, returns server totals, and corrects one meal with both days accounted for', async () => {
    const t = setup()
    const personId = await insertPerson(t)
    const otherPersonId = await insertPerson(t, { name: 'Another person' })
    const own = await credential(t)
    const input = {
      personId,
      eatenOn: '2026-11-01',
      name: 'Lunch',
      items: [
        {
          sourceType: 'customByWeight' as const,
          name: 'Chili',
          kcalPer100: 100,
          ignoreCalories: false,
          consumedWeightGrams: 300,
          macrosUnknown: true,
        },
      ],
    }
    const first = await output(
      await call(t, own.token, 'preview_meal', { input }),
      mealPreview,
    )
    expect(first.projectedDailySummary?.consumedCalories).toBe(300)
    const latest = await output(
      await call(t, own.token, 'preview_meal', {
        input: {
          ...input,
          items: [
            ...input.items,
            {
              sourceType: 'customByWeight',
              name: 'Bread',
              kcalPer100: 268,
              ignoreCalories: false,
              consumedWeightGrams: 96,
              macrosUnknown: true,
            },
          ],
        },
      }),
      mealPreview,
    )
    expect(latest.dailySummary?.mealCount).toBe(0)
    expect(latest.projectedDailySummary).toMatchObject({
      consumedCalories: 557.28,
      remainingCalories: 1442.72,
      mealCount: 1,
    })
    const saved = await output(
      await call(t, own.token, 'log_meal', {
        input: latest.input,
        operationKey: 'lunch',
      }),
      mealResult,
    )
    expect(saved.dailySummary).toMatchObject({
      consumedCalories: 557.28,
      mealCount: 1,
    })
    const detail = await output(
      await call(t, own.token, 'get_meal', { mealId: saved.mealId }),
      mealDetails,
    )
    const correction = await output(
      await call(t, own.token, 'preview_meal_correction', {
        input: {
          mealId: saved.mealId,
          expectedEditRevision: detail.editRevision,
          personId: otherPersonId,
          eatenOn: '2026-11-02',
          itemChanges: [
            {
              kind: 'portion',
              itemId: detail.items[1].id,
              consumedWeightGrams: 71,
            },
          ],
        },
      }),
      mealCorrectionPreview,
    )
    expect(correction.after.totalCalories).toBeCloseTo(490.28)
    expect(correction.dailySummaries?.[0].after).toMatchObject({
      consumedCalories: 0,
      mealCount: 0,
    })
    expect(correction.dailySummaries?.[1].after).toMatchObject({
      personId: otherPersonId,
      consumedCalories: 490.28,
      mealCount: 1,
    })
    const updated = await output(
      await call(t, own.token, 'correct_meal', {
        input: correction.input,
        operationKey: 'bread-correction',
      }),
      mealResult,
    )
    expect(updated.mealId).toBe(saved.mealId)
    expect(updated.dailySummary?.consumedCalories).toBeCloseTo(490.28)
    expect(updated.affectedDailySummaries).toHaveLength(2)
  })

  it('preserves a supplied label through save, discovery, and reuse without inventing an estimate', async () => {
    const t = setup()
    const personId = await insertPerson(t)
    const own = await credential(t)
    const provenance = {
      kind: 'provided' as const,
      source: 'User-provided label',
      assumptions:
        '14 kcal per serving supplied by the user; not independently verified.',
    }
    const preview = await output(
      await call(t, own.token, 'preview_meal', {
        input: {
          personId,
          eatenOn: '2026-11-01',
          items: [
            {
              sourceType: 'fixedCalories',
              name: 'Vitamins',
              calories: 14,
              macrosUnknown: true,
              nutritionProvenance: provenance,
            },
          ],
        },
      }),
      mealPreview,
    )
    const meal = await output(
      await call(t, own.token, 'log_meal', {
        input: preview.input,
        operationKey: 'vitamins',
      }),
      mealResult,
    )
    const detail = await output(
      await call(t, own.token, 'get_meal', { mealId: meal.mealId }),
      mealDetails,
    )
    const saved = await output(
      await call(t, own.token, 'save_food_from_meal', {
        mealId: meal.mealId,
        itemId: detail.items[0].id,
        operationKey: 'remember-vitamins',
      }),
      savedFoodResult,
    )
    const found = await output(
      await call(t, own.token, 'search_foods', {
        kind: 'savedFood',
        search: 'Vitamins',
      }),
      searchResult,
    )
    expect(found.foods).toHaveLength(1)
    expect(found.foods[0]).toMatchObject({
      id: saved.foodId,
      nutrition: { kind: 'fixedCalories', calories: 14 },
      nutritionProvenance: provenance,
    })
    const food = await output(
      await call(t, own.token, 'get_food_details', {
        kind: 'savedFood',
        id: saved.foodId,
      }),
      foodDetails,
    )
    expect(food.nutritionProvenance).toEqual(provenance)
    const reused = await output(
      await call(t, own.token, 'preview_meal', {
        input: {
          personId,
          eatenOn: '2026-11-02',
          items: [
            {
              sourceType: 'savedFood',
              savedFoodId: saved.foodId,
              portion: { servings: 1 },
            },
          ],
        },
      }),
      mealPreview,
    )
    expect(reused.totalCalories).toBe(14)
    expect(reused.items[0].nutritionProvenance).toEqual(provenance)
    const logged = await output(
      await call(t, own.token, 'log_meal', {
        input: reused.input,
        operationKey: 'tomorrow-vitamins',
      }),
      mealResult,
    )
    expect(logged.dailySummary?.consumedCalories).toBe(14)
  })

  it('keeps estimated batch nutrition marked estimated when a portion or output has supplied measurements', async () => {
    const t = setup()
    const personId = await insertPerson(t)
    const own = await credential(t)
    const estimate = {
      source: 'Recipe estimate',
      assumptions: 'Rice pudding nutrition estimated at 130 kcal/100 g.',
    }
    const provided = {
      kind: 'provided' as const,
      source: 'Kitchen scale',
      assumptions: 'Finished batch and portion weights were measured.',
    }
    const preview = await output(
      await call(t, own.token, 'preview_cooking', {
        input: {
          session: { cookedAt: 1, cookedOn: '2026-11-01' },
          outputs: [
            {
              name: 'Rice pudding',
              finishedWeightGrams: 1000,
              nutritionProvenance: provided,
              ingredients: [
                {
                  sourceType: 'custom',
                  name: 'Estimated rice pudding',
                  kcalPer100: 130,
                  kcalBasisUnit: 'g',
                  ignoreCalories: false,
                  referenceAmount: 1000,
                  referenceUnit: 'g',
                  countedAmount: 1000,
                  nutritionProvenance: estimate,
                },
              ],
            },
          ],
        },
      }),
      cookingPreview,
    )
    expect(preview.outputs[0].nutritionProvenance?.kind).toBe('estimate')
    expect(preview.outputs[0].nutritionProvenance?.assumptions).toContain(
      estimate.assumptions,
    )
    const batch = await output(
      await call(t, own.token, 'log_cooking', {
        input: preview.input,
        operationKey: 'estimated-pudding',
      }),
      cookingResult,
    )
    const readBatch = () =>
      asTestUser(t).query(api.cooking.getCookedFoodDetail, {
        cookedFoodId: batch.foods[0].id,
      })
    const originalProvenance = (await readBatch())!.cookedFood
      .nutritionProvenance
    for (let edit = 0; edit < 20; edit++) {
      const current = (await readBatch())!
      await asTestUser(t).mutation(api.nutrition.updateCookedFood, {
        cookedFoodId: current.cookedFood._id,
        expectedEditRevision: current.cookedFood.editRevision,
        expectedCookedFoodIngredientIds: current.ingredients.map(
          (line) => line._id,
        ),
        cookSessionId: current.cookedFood.cookSessionId,
        name: current.cookedFood.name,
        finishedWeightGrams: current.cookedFood.finishedWeightGrams,
        nutritionProvenance: current.cookedFood.nutritionProvenance,
        ingredients: current.ingredients.map((line) => ({
          sourceType: 'custom' as const,
          existingCookedFoodIngredientId: line._id,
          name: line.ingredientNameSnapshot,
          referenceAmount: line.referenceAmount,
          referenceUnit: line.referenceUnit,
          countedAmount: line.countedAmount ?? undefined,
          kcalPer100: line.ingredientKcalPer100Snapshot,
          kcalBasisUnit: line.ingredientKcalBasisUnitSnapshot,
          ignoreCalories: line.ignoreCaloriesSnapshot,
          nutritionProvenance: line.nutritionProvenance,
        })),
      })
      expect((await readBatch())!.cookedFood.nutritionProvenance).toEqual(
        originalProvenance,
      )
    }
    const portion = await output(
      await call(t, own.token, 'preview_meal', {
        input: {
          personId,
          eatenOn: '2026-11-01',
          items: [
            {
              sourceType: 'cookedFood',
              cookedFoodId: batch.foods[0].id,
              consumedWeightGrams: 205,
              nutritionProvenance: provided,
            },
          ],
        },
      }),
      mealPreview,
    )
    expect(portion.items[0].nutritionProvenance?.kind).toBe('estimate')
    expect(portion.items[0].nutritionProvenance?.assumptions).toContain(
      estimate.assumptions,
    )
  })

  it('uses cooked pumpkin nutrition in cookies and rejects a source changed since preview', async () => {
    const t = setup()
    const own = await credential(t)
    const pumpkin = await output(
      await call(t, own.token, 'preview_cooking', {
        input: {
          session: { cookedAt: 1, cookedOn: '2026-11-01' },
          outputs: [
            {
              name: 'Baked pumpkin',
              finishedWeightGrams: 1200,
              ingredients: [
                {
                  sourceType: 'custom',
                  name: 'Raw pumpkin',
                  kcalPer100: 45,
                  kcalBasisUnit: 'g',
                  ignoreCalories: false,
                  referenceAmount: 2000,
                  referenceUnit: 'g',
                  countedAmount: 2000,
                },
              ],
            },
          ],
        },
      }),
      cookingPreview,
    )
    const batch = await output(
      await call(t, own.token, 'log_cooking', {
        input: pumpkin.input,
        operationKey: 'pumpkin',
      }),
      cookingResult,
    )
    expect(batch.foods[0].kcalPer100).toBe(75)
    const preview = await output(
      await call(t, own.token, 'preview_cooking', {
        input: {
          session: { cookedAt: 2, cookedOn: '2026-11-02' },
          outputs: [
            {
              name: 'Pumpkin cookies',
              finishedWeightGrams: 250,
              ingredients: [
                {
                  sourceType: 'cookedFood',
                  cookedFoodId: batch.foods[0].id,
                  consumedWeightGrams: 300,
                },
              ],
            },
          ],
        },
      }),
      cookingPreview,
    )
    expect(preview.outputs[0].totalCalories).toBe(225)
    const cookies = await output(
      await call(t, own.token, 'log_cooking', {
        input: preview.input,
        operationKey: 'cookies',
      }),
      cookingResult,
    )
    expect(cookies.foods[0].totalCalories).toBe(225)
    await t.run((ctx) => ctx.db.patch(batch.foods[0].id, { editRevision: 1 }))
    expect(
      await (
        await call(t, own.token, 'log_cooking', {
          input: preview.input,
          operationKey: 'cookies-changed-source',
        })
      ).json(),
    ).toMatchObject({ result: { isError: true } })
    expect(
      await output(
        await call(t, own.token, 'log_cooking', {
          input: preview.input,
          operationKey: 'cookies',
        }),
        cookingResult,
      ),
    ).toEqual(cookies)
  })

  it('recovers separate meal saves without duplicating an uncertain commit or presenting old totals as current', async () => {
    const t = setup()
    const personId = await insertPerson(t)
    const own = await credential(t)
    const input = (name: string, calories: number) => ({
      personId,
      eatenOn: '2026-11-02',
      name,
      items: [
        {
          sourceType: 'fixedCalories' as const,
          name,
          calories,
          macrosUnknown: true,
        },
      ],
    })
    const breakfast = await output(
      await call(t, own.token, 'log_meal', {
        input: input('Breakfast', 200),
        operationKey: 'breakfast',
      }),
      mealResult,
    )
    expect(
      await (
        await call(t, own.token, 'log_meal', {
          input: input('Lunch', -1),
          operationKey: 'lunch',
        })
      ).json(),
    ).toMatchObject({ result: { isError: true } })
    await output(
      await call(t, own.token, 'log_meal', {
        input: input('Lunch', 400),
        operationKey: 'lunch',
      }),
      mealResult,
    )
    await output(
      await call(t, own.token, 'log_meal', {
        input: input('Dinner', 600),
        operationKey: 'dinner',
      }),
      mealResult,
    )
    const retry = await output(
      await call(t, own.token, 'log_meal', {
        input: input('Breakfast', 200),
        operationKey: 'breakfast',
      }),
      mealResult,
    )
    expect(retry).toEqual(breakfast)
    expect(retry.dailySummary?.consumedCalories).toBe(200)
    const day = await output(
      await call(t, own.token, 'get_day', { personId, eatenOn: '2026-11-02' }),
      dayResult,
    )
    expect(day).toMatchObject({ mealCount: 3, consumedCalories: 1200 })
  })
})

describe('MCP reuse tool protocol', () => {
  it('discovers products/templates/history together, previews without writes, and saves an approved repeat idempotently', async () => {
    const t = setup()
    const personId = await insertPerson(t)
    const own = await credential(t)
    const initial = await output(
      await call(t, own.token, 'log_meal', {
        input: {
          personId,
          eatenOn: '2026-11-01',
          name: 'Afternoon snack',
          items: [
            {
              sourceType: 'fixedCalories',
              name: 'Cookie',
              calories: 200,
              servingCount: 2,
              macrosUnknown: true,
              foodIdentity: {
                basis: 'serving',
                brand: 'Brand A',
                variant: 'Original',
                servingLabel: 'cookie',
              },
              nutritionProvenance: {
                kind: 'provided',
                origin: 'label',
                source: 'Packaging',
                assumptions: '100 kcal per cookie.',
              },
            },
          ],
        },
        operationKey: 'source-cookies',
      }),
      mealResult,
    )
    const history = await output(
      await call(t, own.token, 'search_meal_history', {
        search: 'Cookie',
        personId,
      }),
      mealHistoryResult,
    )
    expect(history.matches[0].mealId).toBe(initial.mealId)
    const itemId = history.matches[0].items[0].id
    await output(
      await call(t, own.token, 'save_food_from_meal', {
        mealId: initial.mealId,
        itemId,
        operationKey: 'remember-cookie',
      }),
      savedFoodResult,
    )
    await output(
      await call(t, own.token, 'save_meal_template', {
        input: { action: 'save', mealId: initial.mealId, name: 'Cookie snack' },
        operationKey: 'remember-template',
      }),
      templateResult,
    )
    const discovered = await output(
      await call(t, own.token, 'discover_foods', {
        search: 'Cookie',
        personId,
        brand: 'Brand A',
      }),
      discoveryResult,
    )
    expect(discovered.foods[0]).toMatchObject({
      kind: 'savedFood',
      nutrition: { kind: 'fixedCalories', calories: 100 },
      foodIdentity: { brand: 'Brand A' },
    })
    expect(discovered.templates).toHaveLength(1)
    expect(discovered.history).toHaveLength(1)
    const mismatch = await output(
      await call(t, own.token, 'discover_foods', {
        search: 'Cookie',
        brand: 'Brand B',
      }),
      discoveryResult,
    )
    expect(mismatch.foods).toEqual([])
    expect(mismatch.templates).toEqual([])
    expect(mismatch.history).toEqual([])
    const variantMismatch = await output(
      await call(t, own.token, 'discover_foods', {
        search: 'Cookie',
        brand: 'Brand A',
        variant: 'Other product',
      }),
      discoveryResult,
    )
    expect(variantMismatch.foods).toEqual([])
    expect(variantMismatch.templates).toEqual([])
    expect(variantMismatch.history).toEqual([])
    const next = await output(
      await call(t, own.token, 'discover_foods', {
        search: 'Cookie',
        personId,
        cursors: discovered.cursors,
      }),
      discoveryResult,
    )
    expect(next.foods).toEqual([])
    const preview = await output(
      await call(t, own.token, 'preview_repeat_meal', {
        input: {
          mealId: initial.mealId,
          personId,
          eatenOn: '2026-11-02',
          selections: [{ itemId, multiplier: 0.5 }],
        },
      }),
      mealPreview,
    )
    expect(preview.totalCalories).toBe(100)
    expect((await t.run((ctx) => ctx.db.query('meals').take(10))).length).toBe(
      1,
    )
    const save = {
      input: preview.input,
      operationKey: 'approved-single-cookie',
    }
    const result = await output(
      await call(t, own.token, 'log_meal', save),
      mealResult,
    )
    expect(
      await output(await call(t, own.token, 'log_meal', save), mealResult),
    ).toEqual(result)
    expect(result.dailySummary).toMatchObject({
      mealCount: 1,
      consumedCalories: 100,
    })
    const templates = await output(
      await call(t, own.token, 'search_meal_templates', { search: 'Cookie' }),
      templateSearchResult,
    )
    expect(
      (
        await output(
          await call(t, own.token, 'preview_meal_template', {
            templateId: templates.templates[0]._id,
            personId,
            eatenOn: '2026-11-03',
          }),
          mealPreview,
        )
      ).totalCalories,
    ).toBe(200)
    expect(
      (
        await output(
          await call(t, own.token, 'suggest_reusable_foods', {
            mealId: initial.mealId,
          }),
          reuseSuggestions,
        )
      ).suggestions,
    ).toEqual([])
    const reader = await credential(t, TEST_TOKEN_IDENTIFIER, [
      'nutrition:read',
    ])
    expect(
      (
        await call(t, reader.token, 'save_meal_template', {
          input: {
            action: 'save',
            mealId: initial.mealId,
            name: 'No permission',
          },
          operationKey: 'forbidden',
        })
      ).status,
    ).toBe(403)
    expect(mcp.lint()).toEqual([])
  })
})

describe('MCP weight tools', () => {
  it('records a stated weight, guards replacements and pages history', async () => {
    const t = setup()
    const personId = await insertPerson(t)
    const own = await credential(t)
    const record = (weightKg: number, expectedEditRevision?: number) =>
      call(t, own.token, 'record_weight', {
        personId,
        measuredOn: '2026-11-08',
        weightKg,
        expectedEditRevision,
      })

    const created = await output(await record(82.4), weightRecordResult)
    expect(created).toMatchObject({
      change: 'created',
      person: 'Alex',
      entry: { measuredOn: '2026-11-08', weightKg: 82.4, editRevision: 0 },
      url: `https://app.example.test/weight?householdId=${created.householdId}&personId=${personId}`,
    })
    // An uncertain save retried with the same input is harmless.
    expect(await output(await record(82.4), weightRecordResult)).toMatchObject({
      change: 'unchanged',
      entry: { entryId: created.entry.entryId },
    })
    expect(await (await record(81.9)).json()).toMatchObject({
      result: {
        isError: true,
        content: [
          {
            text: expect.stringContaining(
              'already recorded as 82.4 kg (edit revision 0)',
            ),
          },
        ],
      },
    })
    expect(
      await output(await record(81.9, 0), weightRecordResult),
    ).toMatchObject({
      change: 'updated',
      previousWeightKg: 82.4,
      entry: { editRevision: 1 },
    })

    await call(t, own.token, 'record_weight', {
      personId,
      measuredOn: '2026-11-01',
      weightKg: 83,
    })
    const history = await output(
      await call(t, own.token, 'get_weight_history', {
        personId,
        startDate: '2026-11-02',
      }),
      weightHistoryResult,
    )
    expect(history).toMatchObject({ person: 'Alex', cursor: null })
    expect(history.entries.map((entry) => entry.weightKg)).toEqual([81.9])

    const reader = await credential(t, TEST_TOKEN_IDENTIFIER, [
      'nutrition:read',
    ])
    expect(
      (
        await call(t, reader.token, 'record_weight', {
          personId,
          measuredOn: '2026-11-09',
          weightKg: 80,
        })
      ).status,
    ).toBe(403)
    const stranger = await credential(t, 'user-2|token')
    expect(
      await (
        await call(t, stranger.token, 'get_weight_history', { personId })
      ).json(),
    ).toMatchObject({
      result: {
        isError: true,
        content: [{ text: expect.stringContaining('Person not found.') }],
      },
    })
    expect(mcp.lint()).toEqual([])
  })

  it('refuses another member’s private weight', async () => {
    const t = setup()
    const personId = await insertPerson(t)
    const robi = asTestUser(t)
    const householdId = await robi.mutation(api.households.ensurePersonal, {})
    await robi.mutation(api.nutrition.setPersonLinkedToMe, {
      personId,
      linked: true,
    })
    const vikiToken = 'https://clerk.example|viki'
    const assistant = await credential(t, vikiToken)
    await asTestUserWithToken(t, vikiToken).mutation(
      api.households.acceptInvitation,
      { token: await robi.mutation(api.households.invite, { householdId }) },
    )
    const today = new Date().toISOString().slice(0, 10)
    const goal = { personId, expectedEditRevision: 0, effectiveDate: today }
    for (const [tool, args] of [
      ['get_weight_history', { householdId, personId }],
      [
        'record_weight',
        { householdId, personId, measuredOn: '2026-11-01', weightKg: 70 },
      ],
      ['get_goal', { householdId, personId, localDate: today }],
      [
        'preview_goal_change',
        { householdId, input: { ...goal, goalKcal: 1800 } },
      ],
      // Even an unchanged goal: the reply would carry the private profile.
      ['set_goal', { householdId, input: { ...goal, goalKcal: 2000 } }],
    ] as const)
      expect(
        await (await call(t, assistant.token, tool, args)).json(),
      ).toMatchObject({
        result: {
          isError: true,
          content: [
            {
              text: expect.stringContaining(
                'Only the member linked to this person',
              ),
            },
          ],
        },
      })
  })
})

describe('MCP goal tools', () => {
  // Goals apply from today, so the tests use the clock's date.
  const today = new Date().toISOString().slice(0, 10)
  const profile = {
    sex: 'female',
    birthYear: 1988,
    heightCm: 170,
    activity: 'lowActive',
  } as const

  async function goalFixture() {
    const t = setup()
    const personId = await insertPerson(t)
    const own = await credential(t)
    const preview = async (input: Record<string, unknown>) =>
      call(t, own.token, 'preview_goal_change', {
        input: { personId, effectiveDate: today, timeZone: 'UTC', ...input },
      })
    return { t, personId, own, preview }
  }

  it('sets macro goals alone without touching the calorie goal', async () => {
    const { t, personId, own, preview } = await goalFixture()
    const previewed = await output(
      await preview({ expectedEditRevision: 0, macroGoals: { proteinG: 140 } }),
      goalChangePreview,
    )
    expect(previewed).toMatchObject({
      basis: 'stated',
      before: { goalKcal: 2000 },
      after: { goalKcal: 2000, macroGoals: { proteinG: 140 } },
      warnings: [],
    })
    await call(t, own.token, 'set_goal', { input: previewed.input })
    const after = await output(
      await call(t, own.token, 'get_goal', { personId, localDate: today }),
      goalStatusResult,
    )
    expect(after).toMatchObject({
      currentGoalKcal: 2000,
      macroGoals: { proteinG: 140 },
      // A macro-only change adds no calorie goal history.
      history: [],
    })
  })

  it('names a later start date before approval and keeps it on save and retry', async () => {
    const { t, personId, own, preview } = await goalFixture()
    const tomorrow = shiftDay(today, 1)
    // A change the app dated tomorrow, where it already was.
    await t.run(async (ctx) => {
      const person = await ctx.db.get(personId)
      await ctx.db.insert('personGoalHistory', {
        householdId: person!.householdId,
        ownerUserId: person!.ownerUserId,
        personId,
        effectiveDate: tomorrow,
        goalKcal: 2000,
        createdAt: Date.now(),
      })
    })
    const previewed = await output(
      await preview({ expectedEditRevision: 0, goalKcal: 1900 }),
      goalChangePreview,
    )
    expect(previewed.warnings).toContainEqual(
      expect.stringContaining(`applies from ${tomorrow}`),
    )
    const save = () =>
      call(t, own.token, 'set_goal', { input: previewed.input })
    const dates = { effectiveDate: today, calorieGoalFrom: tomorrow }
    expect(await output(await save(), goalChangeResult)).toMatchObject({
      change: 'updated',
      ...dates,
    })
    expect(await output(await save(), goalChangeResult)).toMatchObject({
      change: 'unchanged',
      ...dates,
    })
    // Macro goals apply at once; the calorie goal keeps its later start.
    const macros = await output(
      await preview({ expectedEditRevision: 1, macroGoals: { proteinG: 120 } }),
      goalChangePreview,
    )
    const saveMacros = () =>
      call(t, own.token, 'set_goal', { input: macros.input })
    expect(await output(await saveMacros(), goalChangeResult)).toMatchObject({
      change: 'updated',
      ...dates,
    })
    expect(await output(await saveMacros(), goalChangeResult)).toMatchObject({
      change: 'unchanged',
      ...dates,
    })
  })

  it('sets a stated goal after a preview and keeps it in goal history', async () => {
    const { t, personId, own, preview } = await goalFixture()
    const before = await output(
      await call(t, own.token, 'get_goal', { personId, localDate: today }),
      goalStatusResult,
    )
    expect(before).toMatchObject({
      person: 'Alex',
      currentGoalKcal: 2000,
      editRevision: 0,
      checkIn: { status: 'learning', loggedDays: 0, requiredLoggedDays: 14 },
    })

    const previewed = await output(
      await preview({ expectedEditRevision: 0, goalKcal: 1900 }),
      goalChangePreview,
    )
    expect(previewed).toMatchObject({
      basis: 'stated',
      before: { goalKcal: 2000 },
      after: { goalKcal: 1900 },
      input: { goalKcal: 1900, reason: 'Set through an AI assistant' },
      warnings: [],
    })
    // Previewing saves nothing.
    expect(
      (await t.run((ctx) => ctx.db.get(personId)))?.currentDailyGoalKcal,
    ).toBe(2000)

    const save = () =>
      call(t, own.token, 'set_goal', { input: previewed.input })
    expect(await output(await save(), goalChangeResult)).toMatchObject({
      change: 'updated',
      previous: { goalKcal: 2000 },
      current: { goalKcal: 1900 },
      editRevision: 1,
      effectiveDate: today,
    })
    // A retried save finds its state in place instead of failing on the revision.
    expect(await output(await save(), goalChangeResult)).toMatchObject({
      change: 'unchanged',
      editRevision: 1,
    })
    const after = await output(
      await call(t, own.token, 'get_goal', { personId, localDate: today }),
      goalStatusResult,
    )
    expect(after).toMatchObject({
      currentGoalKcal: 1900,
      editRevision: 1,
      history: [
        {
          effectiveDate: today,
          goalKcal: 1900,
          reason: 'Set through an AI assistant',
        },
      ],
    })

    // A save from a stale read fails rather than overwriting.
    expect(
      await (
        await call(t, own.token, 'set_goal', {
          input: { ...previewed.input, goalKcal: 1800 },
        })
      ).json(),
    ).toMatchObject({
      result: {
        isError: true,
        content: [
          { text: expect.stringContaining('Person changed since editing') },
        ],
      },
    })
  })

  it('calculates a goal for a plan, saves the plan and clears it again', async () => {
    const { t, personId, own, preview } = await goalFixture()
    // A plan needs a weight to calculate from.
    expect(
      await (
        await preview({
          expectedEditRevision: 0,
          energyProfile: profile,
          goalPlan: { direction: 'lose', percentPerWeek: 0.5 },
        })
      ).json(),
    ).toMatchObject({
      result: {
        isError: true,
        content: [{ text: expect.stringContaining('record_weight') }],
      },
    })
    await call(t, own.token, 'record_weight', {
      personId,
      measuredOn: today,
      weightKg: 82.4,
    })
    const plan = {
      direction: 'lose',
      percentPerWeek: 0.5,
      targetWeightKg: 75,
    } as const
    const previewed = await output(
      await preview({
        expectedEditRevision: 0,
        energyProfile: profile,
        goalPlan: plan,
      }),
      goalChangePreview,
    )
    const maintenance = formulaMaintenance(profile, 82.4, today)
    const expected = goalForPlan({
      maintenanceKcal: maintenance.kcal,
      weightKg: 82.4,
      sex: 'female',
      plan,
    })
    expect(previewed).toMatchObject({
      basis: 'formula',
      after: { goalKcal: expected.goalKcal, goalPlan: plan },
      working: {
        maintenanceKcal: Math.round(maintenance.kcal / 10) * 10,
        adjustmentKcal: -450,
        confidence: 'a rough estimate',
      },
      targetProjection: { targetWeightKg: 75, weeks: 19 },
      input: {
        goalKcal: expected.goalKcal,
        energyProfile: profile,
        goalPlan: plan,
        reason: 'Calculator: lose 0.5% a week',
      },
      warnings: [expect.stringContaining('A starting estimate')],
    })
    await call(t, own.token, 'set_goal', { input: previewed.input })
    const saved = await output(
      await call(t, own.token, 'get_goal', { personId, localDate: today }),
      goalStatusResult,
    )
    expect(saved).toMatchObject({
      currentGoalKcal: expected.goalKcal,
      energyProfile: profile,
      goalPlan: plan,
      checkIn: { formulaKcal: Math.round(maintenance.kcal / 10) * 10 },
    })

    // A stated goal with a null plan clears the plan and keeps the profile.
    const cleared = await output(
      await preview({
        expectedEditRevision: 1,
        goalKcal: 2100,
        goalPlan: null,
      }),
      goalChangePreview,
    )
    expect(cleared.after).toEqual({ goalKcal: 2100, energyProfile: profile })
    await call(t, own.token, 'set_goal', { input: cleared.input })
    const person = await t.run((ctx) => ctx.db.get(personId))
    expect(person?.goalPlan).toBeUndefined()
    expect(person?.energyProfile).toEqual(profile)
  })

  /** Four weeks of ~1960 kcal logged while weight trends down 0.26 kg a week from `startKg`. */
  async function logFourWeeks(t: Test, personId: Id<'people'>, startKg = 83.4) {
    await t.run(async (ctx) => {
      const person = await ctx.db.get(personId)
      if (!person) throw new Error('Expected the test person.')
      const owner = {
        ownerUserId: person.ownerUserId,
        householdId: person.householdId,
      }
      for (let daysAgo = 28; daysAgo >= 1; daysAgo--) {
        const date = shiftDay(today, -daysAgo)
        await ctx.db.insert('dailySummaries', {
          ...owner,
          personId,
          eatenOn: date,
          consumedCalories: 1960 + (daysAgo % 2 ? 80 : -80),
          mealCount: 3,
          createdAt: 0,
          updatedAt: 0,
        })
        if (daysAgo % 2 === 0)
          await ctx.db.insert('weightEntries', {
            ...owner,
            personId,
            measuredOn: date,
            weightKg: startKg - ((28 - daysAgo) * 0.26) / 7,
            editRevision: 0,
            createdAt: 0,
            updatedAt: 0,
          })
      }
    })
  }

  it('ends a loss plan through the check-in once below a healthy weight', async () => {
    const t = setup()
    const own = await credential(t)
    // 150 cm and about 40.4 kg by now: a BMI near 18.
    const personId = await insertPerson(t, {
      energyProfile: { ...profile, heightCm: 150 },
      goalPlan: { direction: 'lose', percentPerWeek: 0.5 },
    })
    await logFourWeeks(t, personId, 41.4)
    const previewed = await output(
      await call(t, own.token, 'preview_goal_change', {
        input: {
          personId,
          expectedEditRevision: 0,
          effectiveDate: today,
          timeZone: 'UTC',
        },
      }),
      goalChangePreview,
    )
    expect(previewed).toMatchObject({
      basis: 'checkIn',
      input: { goalPlan: { direction: 'maintain' } },
      working: { adjustmentKcal: 0 },
      warnings: [expect.stringContaining('Below a healthy weight')],
    })
  })

  it('takes the check-in suggestion and ends a plan whose target is reached', async () => {
    const t = setup()
    const own = await credential(t)
    const personId = await insertPerson(t, {
      energyProfile: profile,
      goalPlan: { direction: 'lose', percentPerWeek: 0.5, targetWeightKg: 83 },
    })
    // The trend falls to about 82.4 kg, past the 83 kg target.
    await logFourWeeks(t, personId)
    const status = await output(
      await call(t, own.token, 'get_goal', { personId, localDate: today }),
      goalStatusResult,
    )
    expect(status.checkIn).toMatchObject({
      status: 'ready',
      suggestion: { targetReached: true, plannedKgPerWeek: 0 },
    })
    const previewed = await output(
      await call(t, own.token, 'preview_goal_change', {
        input: {
          personId,
          expectedEditRevision: 0,
          effectiveDate: today,
          timeZone: 'UTC',
        },
      }),
      goalChangePreview,
    )
    expect(previewed).toMatchObject({
      basis: 'checkIn',
      after: {
        goalKcal: status.checkIn.suggestion?.goalKcal,
        goalPlan: { direction: 'maintain' },
      },
      input: { goalPlan: { direction: 'maintain' } },
      working: {
        maintenanceKcal: status.checkIn.maintenanceKcal,
        adjustmentKcal: 0,
      },
      warnings: [expect.stringContaining('The target is reached')],
    })
    await call(t, own.token, 'set_goal', { input: previewed.input })
    expect((await t.run((ctx) => ctx.db.get(personId)))?.goalPlan).toEqual({
      direction: 'maintain',
    })
  })

  it('keeps the goal on a rough estimate or a recent change, and otherwise takes one step', async () => {
    const t = setup()
    const own = await credential(t)
    const plan = { direction: 'lose', percentPerWeek: 0.5 } as const
    const personId = await insertPerson(t, {
      energyProfile: profile,
      goalPlan: plan,
      currentDailyGoalKcal: 2200,
    })
    await logFourWeeks(t, personId)
    const status = async () =>
      (
        await output(
          await call(t, own.token, 'get_goal', { personId, localDate: today }),
          goalStatusResult,
        )
      ).checkIn
    const preview = async (
      expectedEditRevision: number,
      input: Record<string, unknown> = {},
    ) =>
      output(
        await call(t, own.token, 'preview_goal_change', {
          input: {
            personId,
            expectedEditRevision,
            effectiveDate: today,
            timeZone: 'UTC',
            ...input,
          },
        }),
        goalChangePreview,
      )

    // A formula far above the logs makes the estimate rough.
    const rough = await preview(0, {
      energyProfile: { ...profile, sex: 'male', activity: 'veryActive' },
    })
    expect(rough).toMatchObject({
      basis: 'checkIn',
      after: { goalKcal: 2200 },
      warnings: [expect.stringContaining('rough estimate')],
    })
    expect(rough.working).toBeUndefined()
    expect(rough.input.reason).toBeUndefined()

    expect((await status()).suggestion).toMatchObject({ goalKcal: 2050 })
    const step = await preview(0)
    expect(step).toMatchObject({
      after: { goalKcal: 2050 },
      warnings: [expect.stringContaining('at most 150 kcal')],
    })
    await call(t, own.token, 'set_goal', { input: step.input })

    // The changed goal settles before the next step, but a new pace needn't wait.
    expect(await status()).toMatchObject({ status: 'ready' })
    expect((await status()).suggestion).toBeUndefined()
    expect(await preview(1)).toMatchObject({
      after: { goalKcal: 2050 },
      warnings: [
        expect.stringContaining('less than 14 days ago'),
        expect.stringContaining('saving changes nothing'),
      ],
    })
    // A new target keeps the pace, so it waits too.
    expect(
      (await preview(1, { goalPlan: { ...plan, targetWeightKg: 75 } })).after
        .goalKcal,
    ).toBe(2050)
    expect(
      (await preview(1, { goalPlan: { ...plan, percentPerWeek: 0.75 } })).after
        .goalKcal,
    ).toBe(1900)
  })

  it('refuses backdated changes, unsafe plans, missing scopes and other households', async () => {
    const { t, personId, own, preview } = await goalFixture()
    const error = async (response: Response) =>
      (
        (await response.json()) as {
          result: { content: Array<{ text: string }> }
        }
      ).result.content[0].text
    expect(
      await error(
        await preview({
          expectedEditRevision: 0,
          goalKcal: 1900,
          effectiveDate: shiftDay(today, -7),
        }),
      ),
    ).toContain(`Effective date must be today, ${today} in the time zone UTC.`)
    // Without a saved zone, a change must name one.
    expect(
      await error(
        await preview({
          expectedEditRevision: 0,
          goalKcal: 1900,
          timeZone: undefined,
        }),
      ),
    ).toContain('Give timeZone')
    expect(
      await error(
        await preview({
          expectedEditRevision: 0,
          energyProfile: { ...profile, birthYear: 2012 },
          goalPlan: { direction: 'maintain' },
        }),
      ),
    ).toContain('Goal plans are for adults.')
    // A stale saved plan is checked before a goal is calculated from it.
    await t.run((ctx) =>
      ctx.db.patch(personId, {
        energyProfile: profile,
        goalPlan: {
          direction: 'lose',
          percentPerWeek: 0.5,
          targetWeightKg: 70,
        },
      }),
    )
    await call(t, own.token, 'record_weight', {
      personId,
      measuredOn: today,
      weightKg: 68,
    })
    expect(await error(await preview({ expectedEditRevision: 0 }))).toContain(
      'The target is not below the current weight.',
    )
    // A very low stated goal is allowed, with a warning to show the user.
    expect(
      await output(
        await preview({ expectedEditRevision: 0, goalKcal: 1000 }),
        goalChangePreview,
      ),
    ).toMatchObject({ warnings: [expect.stringContaining('Below 1200 kcal')] })

    const reader = await credential(t, TEST_TOKEN_IDENTIFIER, [
      'nutrition:read',
    ])
    expect(
      (
        await call(t, reader.token, 'preview_goal_change', {
          input: {
            personId,
            expectedEditRevision: 0,
            effectiveDate: today,
            goalKcal: 1900,
          },
        })
      ).status,
    ).toBe(200)
    expect(
      (
        await call(t, reader.token, 'set_goal', {
          input: {
            personId,
            expectedEditRevision: 0,
            effectiveDate: today,
            goalKcal: 1900,
          },
        })
      ).status,
    ).toBe(403)
    // With a saved time zone, "today" is exactly its local date.
    const { householdId } = await output(
      await call(t, own.token, 'get_goal', { personId, localDate: today }),
      goalStatusResult,
    )
    await call(t, own.token, 'set_logging_preferences', {
      preferences: {
        householdId,
        personId,
        timeZone: 'UTC',
        confirmationMode: 'always',
      },
    })
    expect(
      await error(
        await preview({
          expectedEditRevision: 0,
          goalKcal: 1900,
          effectiveDate: shiftDay(today, 1),
          // The saved zone wins over one the caller names.
          timeZone: 'Pacific/Kiritimati',
        }),
      ),
    ).toContain(
      `Effective date must be today, ${today} in the saved time zone UTC.`,
    )
    await t.run((ctx) => ctx.db.patch(personId, { archived: true }))
    expect(
      await error(await preview({ expectedEditRevision: 0, goalKcal: 1900 })),
    ).toContain('Person is archived.')
    const stranger = await credential(t, 'user-2|token')
    expect(
      await error(
        await call(t, stranger.token, 'get_goal', {
          personId,
          localDate: today,
        }),
      ),
    ).toContain('Person not found.')
    expect(
      (await t.run((ctx) => ctx.db.get(personId)))?.currentDailyGoalKcal,
    ).toBe(2000)
    expect(mcp.lint()).toEqual([])
  })
})

describe('MCP macronutrient tools', () => {
  const label = {
    kind: 'provided' as const,
    origin: 'label' as const,
    source: 'Package label',
    assumptions: 'Per 100 g as printed.',
  }
  const expectError = async (response: Response, text: string) =>
    expect(await response.json()).toMatchObject({
      result: {
        isError: true,
        content: [{ text: expect.stringContaining(text) }],
      },
    })

  it('previews, saves and reads ingredient macros, and guards stale previews', async () => {
    const t = setup()
    const ingredientId = await insertIngredient(t, {
      name: 'Greek yogurt',
      kcalPer100: 97,
    })
    const { token } = await credential(t)
    const grams = { proteinG: 9, carbsG: 3.98, fatG: 5 }
    const preview = await output(
      await call(t, token, 'preview_food_macros', {
        input: {
          kind: 'ingredient',
          foodId: ingredientId,
          ...grams,
          nutritionProvenance: label,
        },
      }),
      foodMacrosPreview,
    )
    expect(preview).toMatchObject({
      food: { name: 'Greek yogurt', kcal: 97, basis: 'g' },
      before: null,
      after: { proteinG: 9, carbsG: 4, fatG: 5, nutritionProvenance: label },
      macroKcal: 97,
      warnings: [],
      input: { expectedSnapshot: { kcal: 97, basis: 'g', macros: null } },
    })
    // A preview saves nothing, and a save needs one.
    expect(
      await t.run(async (ctx) => (await ctx.db.get(ingredientId))?.macros),
    ).toBeNull()
    await expectError(
      await call(t, token, 'set_food_macros', {
        input: { ...preview.input, expectedSnapshot: undefined },
      }),
      'Preview first',
    )

    const saved = await output(
      await call(t, token, 'set_food_macros', { input: preview.input }),
      foodMacrosResult,
    )
    expect(saved).toMatchObject({ change: 'updated', macros: preview.after })
    // An uncertain save retried with the same input changes nothing.
    expect(
      await output(
        await call(t, token, 'set_food_macros', { input: preview.input }),
        foodMacrosResult,
      ),
    ).toMatchObject({ change: 'unchanged' })

    const found = await output(
      await call(t, token, 'search_foods', {
        kind: 'ingredient',
        search: 'yogurt',
      }),
      searchResult,
    )
    expect(found.foods[0].macros).toEqual(preview.after)
    const details = await output(
      await call(t, token, 'get_food_details', {
        kind: 'ingredient',
        id: ingredientId,
      }),
      foodDetails,
    )
    expect(details.food.macros).toEqual(preview.after)

    // Values approved against the old macros cannot overwrite newer ones.
    const replacement = await output(
      await call(t, token, 'preview_food_macros', {
        input: { ...preview.input, proteinG: 10, expectedSnapshot: undefined },
      }),
      foodMacrosPreview,
    )
    expect(replacement.before).toEqual(preview.after)
    await expectError(
      await call(t, token, 'set_food_macros', {
        input: {
          ...replacement.input,
          expectedSnapshot: preview.input.expectedSnapshot,
        },
      }),
      'changed since the preview',
    )
    expect(mcp.lint()).toEqual([])
  })

  it('clears ingredient macros when the app changes its calories', async () => {
    const t = setup()
    const ingredientId = await insertIngredient(t, { kcalPer100: 97 })
    const macros = {
      proteinG: 9,
      carbsG: 4,
      fatG: 5,
      nutritionProvenance: label,
    }
    await t.run((ctx) => ctx.db.patch(ingredientId, { macros }))
    const update = (editRevision: number, kcalPer100: number) =>
      asTestUser(t).mutation(api.nutrition.updateIngredient, {
        ingredientId,
        expectedEditRevision: editRevision,
        name: 'Renamed yogurt',
        kcalPer100,
        ignoreCalories: false,
      })
    const stored = () =>
      t.run(async (ctx) => (await ctx.db.get(ingredientId))?.macros)

    // The app's catalog reads leave out macros it cannot show yet.
    expect(
      await asTestUser(t).query(api.catalog.getIngredient, { ingredientId }),
    ).toMatchObject({ kcalPer100: 97 })
    await update(0, 97)
    expect(await stored()).toEqual(macros)
    await update(1, 120)
    expect(await stored()).toBeNull()
  })

  it('checks macros against the calorie basis of a fixed-calorie saved food', async () => {
    const t = setup()
    const personId = await insertPerson(t)
    const ignoredId = await insertIngredient(t, {
      name: 'Water',
      kcalPer100: 0,
      ignoreCalories: true,
    })
    const { token } = await credential(t)
    const preview = await output(
      await call(t, token, 'preview_meal', {
        input: {
          personId,
          eatenOn: '2026-11-10',
          items: [
            {
              sourceType: 'fixedCalories',
              name: 'Protein bar',
              calories: 200,
              nutritionProvenance: label,
              macrosUnknown: true,
            },
          ],
        },
      }),
      mealPreview,
    )
    const meal = await output(
      await call(t, token, 'log_meal', {
        input: preview.input,
        operationKey: 'bar',
      }),
      mealResult,
    )
    const detail = await output(
      await call(t, token, 'get_meal', { mealId: meal.mealId }),
      mealDetails,
    )
    const bar = await output(
      await call(t, token, 'save_food_from_meal', {
        mealId: meal.mealId,
        itemId: detail.items[0].id,
        operationKey: 'remember-bar',
      }),
      savedFoodResult,
    )
    const macrosFor = async (input: Record<string, unknown>) =>
      call(t, token, 'preview_food_macros', {
        input: { nutritionProvenance: label, ...input },
      })

    // 20 g protein, 25 g carbs, 15 g fat imply 315 kcal, not the 200 recorded.
    const mismatch = await output(
      await macrosFor({
        kind: 'savedFood',
        foodId: bar.foodId,
        proteinG: 20,
        carbsG: 25,
        fatG: 15,
      }),
      foodMacrosPreview,
    )
    expect(mismatch).toMatchObject({
      food: { kcal: 200, basis: 'serving' },
      macroKcal: 315,
      warnings: [expect.stringContaining('315 kcal')],
    })
    // Per serving, more than 100 g of macros is plausible.
    expect(
      (
        await output(
          await macrosFor({
            kind: 'savedFood',
            foodId: bar.foodId,
            proteinG: 20,
            carbsG: 90,
            fatG: 1,
          }),
          foodMacrosPreview,
        )
      ).macroKcal,
    ).toBe(449)
    await expectError(
      await macrosFor({
        kind: 'ingredient',
        foodId: await insertIngredient(t, { kcalPer100: 900 }),
        proteinG: 0,
        carbsG: 5,
        fatG: 100,
      }),
      'more than 100 g per 100 g',
    )
    await expectError(
      await macrosFor({
        kind: 'ingredient',
        foodId: ignoredId,
        proteinG: 0,
        carbsG: 0,
        fatG: 0,
      }),
      'calories are ignored',
    )
    await expectError(
      await macrosFor({
        kind: 'savedFood',
        foodId: bar.foodId,
        proteinG: -1,
        carbsG: 0,
        fatG: 0,
      }),
      'Protein must be between 0',
    )
  })
})

describe('MCP custom and fixed items without macros', () => {
  const refusal = async (response: Response, name: string) =>
    expect(await response.json()).toMatchObject({
      result: {
        isError: true,
        content: [
          {
            text: expect.stringContaining(
              `Missing protein, carbs and fat for ${name}.`,
            ),
          },
        ],
      },
    })

  it('warns in preview_meal, refuses log_meal, and saves with macrosUnknown', async () => {
    const t = setup()
    const personId = await insertPerson(t)
    const { token } = await credential(t)
    const input = {
      personId,
      eatenOn: '2026-11-12',
      items: [
        {
          sourceType: 'customByWeight' as const,
          name: 'Stew',
          kcalPer100: 120,
          ignoreCalories: false,
          consumedWeightGrams: 300,
        },
        {
          sourceType: 'fixedCalories' as const,
          name: 'Bar',
          calories: 200,
          macros: { proteinG: 20, carbsG: 20, fatG: 4 },
        },
        // Nothing to cover without calories.
        { sourceType: 'fixedCalories' as const, name: 'Water', calories: 0 },
      ],
    }
    const preview = await output(
      await call(t, token, 'preview_meal', { input }),
      mealPreview,
    )
    expect(preview.items.map((item) => item.missingMacros)).toEqual([
      expect.stringContaining('macrosUnknown'),
      undefined,
      undefined,
    ])
    await refusal(
      await call(t, token, 'log_meal', {
        input: preview.input,
        operationKey: 'no-macros',
      }),
      'Stew',
    )
    expect(await t.run((ctx) => ctx.db.query('meals').take(1))).toEqual([])

    const optedOut = {
      ...input,
      items: [
        { ...input.items[0], macrosUnknown: true },
        ...input.items.slice(1),
      ],
    }
    const accepted = await output(
      await call(t, token, 'preview_meal', { input: optedOut }),
      mealPreview,
    )
    expect(accepted.items.some((item) => item.missingMacros)).toBe(false)
    const saved = await output(
      await call(t, token, 'log_meal', {
        input: accepted.input,
        operationKey: 'macros-unknown',
      }),
      mealResult,
    )
    expect(saved.totalCalories).toBe(560)
  })

  it('borrows macros from the latest earlier log of the same food', async () => {
    const t = setup()
    const personId = await insertPerson(t)
    const { token } = await credential(t)
    const log = async (
      eatenOn: string,
      items: Array<Record<string, unknown>>,
      operationKey: string,
    ) =>
      output(
        await call(t, token, 'log_meal', {
          input: (
            await output(
              await call(t, token, 'preview_meal', {
                input: { personId, eatenOn, items },
              }),
              mealPreview,
            )
          ).input,
          operationKey,
        }),
        mealResult,
      )
    const stew = {
      sourceType: 'customByWeight',
      name: 'Stew',
      kcalPer100: 120,
      ignoreCalories: false,
      consumedWeightGrams: 300,
    }
    await log(
      '2026-11-10',
      [
        { ...stew, macros: { proteinG: 5, carbsG: 10, fatG: 5 } },
        {
          sourceType: 'fixedCalories',
          name: 'Chicken bites',
          calories: 573,
          servingCount: 3,
          macros: { proteinG: 33.6, carbsG: 43.2, fatG: 29.7 },
        },
      ],
      'first',
    )
    // The latest log wins.
    await log(
      '2026-11-11',
      [{ ...stew, macros: { proteinG: 6, carbsG: 10, fatG: 5 } }],
      'second',
    )

    const repeat = [
      { ...stew, consumedWeightGrams: 200, macrosUnknown: true },
      {
        sourceType: 'fixedCalories',
        name: 'Chicken bites',
        calories: 191,
        servingCount: 1,
      },
      // Other calories are another food.
      { ...stew, kcalPer100: 130 },
      { sourceType: 'fixedCalories', name: 'Chicken bites', calories: 250 },
    ]
    const preview = await output(
      await call(t, token, 'preview_meal', {
        input: { personId, eatenOn: '2026-11-12', items: repeat },
      }),
      mealPreview,
    )
    expect(preview.items.map((item) => Boolean(item.missingMacros))).toEqual([
      false,
      false,
      true,
      true,
    ])
    const saved = await log('2026-11-12', repeat.slice(0, 2), 'repeat')
    const items = await t.run(async (ctx) => {
      const meal = await ctx.db.get(saved.mealId)
      if (!meal) throw new Error('Meal not saved.')
      return ctx.db
        .query('mealItems')
        .withIndex('by_householdId_and_mealId', (q) =>
          q.eq('householdId', meal.householdId).eq('mealId', meal._id),
        )
        .take(2)
    })
    expect(items.map((item) => item.macrosSnapshot)).toEqual(
      expect.arrayContaining([
        { proteinG: 6, carbsG: 10, fatG: 5 },
        { proteinG: 11.2, carbsG: 14.4, fatG: 9.9 },
      ]),
    )
  })

  it('warns in preview_meal_correction and refuses correct_meal until macros or macrosUnknown', async () => {
    const { t, own, mealId, detail } = await correctionFixture()
    const input: Infer<typeof mealCorrectionInput> = {
      mealId,
      expectedEditRevision: detail.editRevision,
      itemChanges: [
        { kind: 'fixedCalories', itemId: detail.items[0].id, calories: 210 },
      ],
    }
    const preview = await output(
      await call(t, own.token, 'preview_meal_correction', { input }),
      mealCorrectionPreview,
    )
    // Only the changed item: the untouched coffee is history, not a new entry.
    expect(preview.after.items.map((item) => item.missingMacros)).toEqual([
      expect.stringContaining('macrosUnknown'),
      undefined,
    ])
    await refusal(
      await call(t, own.token, 'correct_meal', {
        input: preview.input,
        operationKey: 'no-macros',
      }),
      'Banana',
    )
    const withMacros = await output(
      await call(t, own.token, 'preview_meal_correction', {
        input: {
          ...input,
          itemChanges: [
            {
              ...input.itemChanges[0],
              macros: { proteinG: 2.6, carbsG: 54, fatG: 0.8 },
            },
          ],
        },
      }),
      mealCorrectionPreview,
    )
    expect(withMacros.after.items[0].missingMacros).toBeUndefined()
    const saved = await output(
      await call(t, own.token, 'correct_meal', {
        input: {
          ...input,
          itemChanges: [{ ...input.itemChanges[0], macrosUnknown: true }],
        },
        operationKey: 'macros-unknown',
      }),
      mealResult,
    )
    expect(saved.totalCalories).toBe(215)
  })

  it('marks the batch not ready and refuses it whole until macrosUnknown', async () => {
    const { t, own, mealId, detail } = await correctionFixture()
    const input = {
      corrections: [
        {
          mealId,
          expectedEditRevision: detail.editRevision,
          itemChanges: [
            {
              kind: 'fixedCalories' as const,
              itemId: detail.items[1].id,
              calories: 10,
            },
          ],
        },
      ],
    }
    const preview = await output(
      await call(t, own.token, 'preview_meal_corrections_batch', { input }),
      mealCorrectionsBatchPreview,
    )
    expect(preview.ready).toBe(false)
    expect(preview.meals[0]).toMatchObject({
      ok: true,
      changedItems: [
        { after: { name: 'Coffee', missingMacros: expect.any(String) } },
      ],
    })
    await refusal(
      await call(t, own.token, 'correct_meals_batch', {
        input,
        operationKey: 'no-macros',
      }),
      'Coffee',
    )
    const optedOut = {
      corrections: [
        {
          ...input.corrections[0],
          itemChanges: [
            { ...input.corrections[0].itemChanges[0], macrosUnknown: true },
          ],
        },
      ],
    }
    expect(
      (
        await output(
          await call(t, own.token, 'preview_meal_corrections_batch', {
            input: optedOut,
          }),
          mealCorrectionsBatchPreview,
        )
      ).ready,
    ).toBe(true)
    const saved = await output(
      await call(t, own.token, 'correct_meals_batch', {
        input: optedOut,
        operationKey: 'macros-unknown',
      }),
      mealCorrectionsBatchResult,
    )
    expect(saved.meals[0].totalCalories).toBe(115)
  })
})
