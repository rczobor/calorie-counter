// @vitest-environment edge-runtime
import { afterEach, describe, expect, it, vi } from 'vitest'
import { api } from './_generated/api'
import {
  asTestUser,
  asTestUserWithToken,
  createConvexTest,
  readEditRevision,
  TEST_TOKEN_IDENTIFIER,
} from '../src/tests/convex-test-utils'

async function setupHousehold() {
  const t = createConvexTest()
  const robi = asTestUser(t)
  const viki = asTestUserWithToken(t, 'https://clerk.example|viki')
  const householdId = await robi.mutation(api.households.ensurePersonal, {})
  const token = await robi.mutation(api.households.invite, { householdId })
  await viki.mutation(api.households.acceptInvitation, { token })
  return { t, robi, viki, householdId }
}
const riceSnapshot = {
  name: 'Rice',
  kcalPer100: 100,
  kcalBasisUnit: 'g' as const,
  ignoreCalories: false,
}
const page = { numItems: 20, cursor: null }
afterEach(() => vi.useRealTimers())

describe('household sharing', () => {
  it('follows an account to a new Clerk identity when only its users row changes', async () => {
    const { t, robi, householdId } = await setupHousehold()
    await robi.mutation(api.nutrition.createPerson, {
      householdId,
      name: 'Alex',
      currentDailyGoalKcal: 2000,
      effectiveDate: '2026-04-04',
    })
    await robi.mutation(api.userPreferences.setLocale, { locale: 'hu' })
    const read = async (user: typeof robi) => ({
      households: await user.query(api.households.list, {}),
      people: (
        await user.query(api.people.list, {
          householdId,
          archived: false,
          paginationOpts: page,
        })
      ).page.map((person) => person.name),
      locale: await user.query(api.userPreferences.getLocale, {}),
    })
    const before = await read(robi)

    const movedToken = 'https://clerk.production.example|user_prod'
    await t.run(async (ctx) => {
      const user = await ctx.db
        .query('users')
        .withIndex('by_tokenIdentifier', (q) =>
          q.eq('tokenIdentifier', TEST_TOKEN_IDENTIFIER),
        )
        .unique()
      if (!user) throw new Error('Expected the account row.')
      await ctx.db.patch(user._id, { tokenIdentifier: movedToken })
    })

    expect(await read(asTestUserWithToken(t, movedToken))).toEqual(before)
    expect(
      await t.run((ctx) => ctx.db.query('households').collect()),
    ).toHaveLength(2)
  })

  it('creates one personal household idempotently', async () => {
    const t = createConvexTest()
    const user = asTestUser(t)
    const householdId = await user.mutation(api.households.ensurePersonal, {})
    expect(await user.mutation(api.households.ensurePersonal, {})).toBe(
      householdId,
    )
    expect(
      await t.run((ctx) => ctx.db.query('householdMembers').collect()),
    ).toHaveLength(1)
    expect(await user.query(api.households.list, {})).toEqual([
      { _id: householdId, name: 'My household', role: 'admin' },
    ])
  })

  it('shares people, catalog, recipes, cooking, meals, and summaries while keeping original households separate', async () => {
    const { t, robi, viki, householdId } = await setupHousehold()
    const personId = await robi.mutation(api.nutrition.createPerson, {
      householdId,
      name: 'Viki',
      currentDailyGoalKcal: 2000,
      effectiveDate: '2026-10-31',
    })
    const groupId = await viki.mutation(api.nutrition.createFoodGroup, {
      householdId,
      name: 'Staples',
      appliesTo: 'ingredient',
    })
    const ingredientId = await robi.mutation(api.nutrition.createIngredient, {
      householdId,
      name: 'Rice',
      groupId,
      kcalPer100: 100,
      ignoreCalories: false,
    })
    expect(
      (
        await viki.query(api.catalog.getIngredient, {
          householdId,
          ingredientId,
        })
      )?.groupName,
    ).toBe('Staples')
    const recipe = await viki.mutation(api.nutrition.createRecipe, {
      householdId,
      name: 'Rice bowl',
      ingredientLines: [
        {
          sourceType: 'ingredient',
          ingredientId,
          expectedSnapshot: riceSnapshot,
          referenceAmount: 100,
          referenceUnit: 'g',
        },
      ],
    })
    expect(
      (
        await robi.query(api.recipes.getCurrent, {
          householdId,
          recipeId: recipe.recipeId,
        })
      )?.ingredients,
    ).toHaveLength(1)
    const sessionId = await robi.mutation(api.nutrition.createCookSession, {
      householdId,
      label: 'Dinner',
      cookedAt: Date.now(),
      cookedByPersonId: personId,
    })
    const food = await viki.mutation(api.nutrition.createCookedFood, {
      householdId,
      cookSessionId: sessionId,
      name: 'Rice bowl',
      recipeId: recipe.recipeId,
      recipeVersionId: recipe.recipeVersionId,
      finishedWeightGrams: 200,
      ingredients: [
        {
          countedAmount: 100,
          sourceType: 'ingredient',
          ingredientId,
          expectedSnapshot: riceSnapshot,
          referenceAmount: 100,
          referenceUnit: 'g',
        },
      ],
    })
    const detail = await robi.query(api.cooking.getCookedFoodDetail, {
      householdId,
      cookedFoodId: food.cookedFoodId,
    })
    expect(detail?.cookSession?.cookedByPersonName).toBe('Viki')
    expect(detail?.linkedRecipe?.recipeId).toBe(recipe.recipeId)
    const mealId = await viki.mutation(api.nutrition.createMeal, {
      householdId,
      personId,
      eatenOn: '2026-10-31',
      items: [
        {
          sourceType: 'cookedFood',
          cookedFoodId: food.cookedFoodId,
          expectedSnapshot: {
            name: 'Rice bowl',
            kcalPer100: 50,
            kcalBasisUnit: 'g',
            ignoreCalories: false,
          },
          consumedWeightGrams: 100,
        },
      ],
    })
    expect(
      (
        await robi.query(api.meals.getDaySummary, {
          householdId,
          personId,
          eatenOn: '2026-10-31',
        })
      )?.consumedCalories,
    ).toBe(50)
    expect(
      (
        await robi.query(api.people.search, {
          householdId,
          archived: false,
          search: 'Viki',
        })
      )[0]?._id,
    ).toBe(personId)
    const vikiHousehold = (await viki.query(api.households.list, {})).find(
      (row) => row._id !== householdId,
    )
    expect(vikiHousehold).toBeDefined()
    expect(
      (
        await viki.query(api.people.list, {
          householdId: vikiHousehold!._id,
          archived: false,
          paginationOpts: page,
        })
      ).page,
    ).toEqual([])
    await expect(
      robi.mutation(api.nutrition.deleteCookedFood, {
        householdId,
        cookedFoodId: food.cookedFoodId,
        expectedEditRevision: await readEditRevision(t, food.cookedFoodId),
      }),
    ).rejects.toThrow('meal history')
    expect(
      (await robi.query(api.meals.getDetail, { householdId, mealId }))
        ?.items[0],
    ).toMatchObject({ caloriesSnapshot: 50 })
  })

  it('rejects foreign household IDs and foreign relationships, including search and writes', async () => {
    const { robi, viki, householdId } = await setupHousehold()
    const privateId = (await viki.query(api.households.list, {})).find(
      (row) => row._id !== householdId,
    )!._id
    const ingredientId = await viki.mutation(api.nutrition.createIngredient, {
      householdId: privateId,
      name: 'Private rice',
      kcalPer100: 100,
      ignoreCalories: false,
    })
    await expect(
      robi.query(api.catalog.searchIngredients, {
        householdId: privateId,
        archived: false,
        search: 'rice',
      }),
    ).rejects.toThrow('access denied')
    await expect(
      robi.mutation(api.nutrition.createPerson, {
        householdId: privateId,
        name: 'Intruder',
        currentDailyGoalKcal: 2000,
        effectiveDate: '2026-10-31',
      }),
    ).rejects.toThrow('access denied')
    expect(
      await viki.query(api.catalog.getIngredient, {
        householdId,
        ingredientId,
      }),
    ).toBeNull()
    await expect(
      viki.mutation(api.nutrition.createRecipe, {
        householdId,
        name: 'Invalid',
        ingredientLines: [
          {
            sourceType: 'ingredient',
            ingredientId,
            expectedSnapshot: riceSnapshot,
            referenceAmount: 100,
            referenceUnit: 'g',
          },
        ],
      }),
    ).rejects.toThrow('ingredients are missing')
  })

  it('revokes access immediately without deleting people or meals and cannot be bypassed by bootstrap', async () => {
    const { t, robi, viki, householdId } = await setupHousehold()
    const personId = await viki.mutation(api.nutrition.createPerson, {
      householdId,
      name: 'Viki',
      currentDailyGoalKcal: 2000,
      effectiveDate: '2026-10-31',
    })
    const member = (
      await robi.query(api.households.members, { householdId })
    ).find((row) => !row.isYou)!
    await robi.mutation(api.households.updateMember, {
      householdId,
      memberId: member._id,
      role: 'remove',
    })
    await expect(
      viki.query(api.people.get, { householdId, personId }),
    ).rejects.toThrow('access denied')
    expect((await t.run((ctx) => ctx.db.get(personId)))?.householdId).toBe(
      householdId,
    )
    expect(await viki.query(api.households.list, {})).toHaveLength(1)
    expect(
      await robi.query(api.people.get, { householdId, personId }),
    ).toMatchObject({ name: 'Viki' })
  })

  it('enforces admin roles, protects the last admin, and allows transfer and leaving', async () => {
    const { robi, viki, householdId } = await setupHousehold()
    const rows = await robi.query(api.households.members, { householdId })
    const admin = rows.find((row) => row.isYou)!
    const member = rows.find((row) => !row.isYou)!
    await expect(
      viki.mutation(api.households.rename, { householdId, name: 'Forbidden' }),
    ).rejects.toThrow('Only household admins')
    await expect(
      viki.mutation(api.households.invite, { householdId }),
    ).rejects.toThrow('Only household admins')
    await expect(
      viki.mutation(api.households.updateMember, {
        householdId,
        memberId: admin._id,
        role: 'remove',
      }),
    ).rejects.toThrow('Only household admins')
    await expect(
      robi.mutation(api.households.updateMember, {
        householdId,
        memberId: admin._id,
        role: 'member',
      }),
    ).rejects.toThrow('last admin')
    await robi.mutation(api.households.rename, {
      householdId,
      name: '  Robi and Viki  ',
    })
    expect((await robi.query(api.households.list, {}))[0].name).toBe(
      'Robi and Viki',
    )
    await robi.mutation(api.households.updateMember, {
      householdId,
      memberId: member._id,
      role: 'admin',
    })
    await robi.mutation(api.households.updateMember, {
      householdId,
      memberId: admin._id,
      role: 'remove',
    })
    await expect(
      robi.query(api.households.members, { householdId }),
    ).rejects.toThrow('access denied')
    expect(
      await viki.query(api.households.members, { householdId }),
    ).toHaveLength(1)
  })

  it('lets each member link one person to themselves and nobody else', async () => {
    const { robi, viki, householdId } = await setupHousehold()
    const create = (name: string) =>
      robi.mutation(api.nutrition.createPerson, {
        householdId,
        name,
        currentDailyGoalKcal: 2000,
        effectiveDate: '2026-04-04',
      })
    const robiId = await create('Robi')
    const otherId = await create('Other')
    const link = (user: typeof robi, personId: typeof robiId, linked = true) =>
      user.mutation(api.nutrition.setPersonLinkedToMe, {
        householdId,
        personId,
        linked,
      })
    const linkedAccount = async (user: typeof robi, personId: typeof robiId) =>
      (await user.query(api.people.get, { householdId, personId }))
        ?.linkedAccount

    expect(await robi.query(api.people.linkedToMe, { householdId })).toBeNull()
    await link(robi, otherId)
    // Linking another person moves the account's link.
    await link(robi, robiId)
    expect(await robi.query(api.people.linkedToMe, { householdId })).toBe(
      robiId,
    )
    expect(await viki.query(api.people.linkedToMe, { householdId })).toBeNull()
    expect(await linkedAccount(robi, otherId)).toBeUndefined()
    expect(await linkedAccount(robi, robiId)).toBe('you')
    expect(await linkedAccount(viki, robiId)).toBe('other')
    await expect(link(viki, robiId)).rejects.toThrow('another member')
    await expect(link(viki, robiId, false)).rejects.toThrow('another member')
    const versionBefore = await robi.query(api.people.get, {
      householdId,
      personId: robiId,
    })
    await link(robi, robiId, false)
    expect(await linkedAccount(robi, robiId)).toBeUndefined()
    expect(
      (await robi.query(api.people.get, { householdId, personId: robiId }))
        ?.editRevision,
    ).toBe(versionBefore?.editRevision)
  })

  it('keeps archiving and deleting a linked person to their member', async () => {
    const { t, robi, viki, householdId } = await setupHousehold()
    const personId = await robi.mutation(api.nutrition.createPerson, {
      householdId,
      name: 'Robi',
      currentDailyGoalKcal: 2000,
      effectiveDate: '2026-04-04',
    })
    await robi.mutation(api.nutrition.setPersonLinkedToMe, {
      householdId,
      personId,
      linked: true,
    })
    const expectedEditRevision = await readEditRevision(t, personId)
    await expect(
      viki.mutation(api.nutrition.setPersonArchived, {
        householdId,
        personId,
        expectedEditRevision,
        archived: true,
      }),
    ).rejects.toThrow('Only the member linked to this person')
    await expect(
      viki.mutation(api.nutrition.deletePerson, {
        householdId,
        personId,
        expectedEditRevision,
      }),
    ).rejects.toThrow('Only the member linked to this person')
    await robi.mutation(api.nutrition.setPersonArchived, {
      householdId,
      personId,
      expectedEditRevision,
      archived: true,
    })
    expect((await t.run((ctx) => ctx.db.get(personId)))?.archived).toBe(true)
  })

  it('saves a link with a new or edited person in one write', async () => {
    const { robi, viki, householdId } = await setupHousehold()
    const robiId = await robi.mutation(api.nutrition.createPerson, {
      householdId,
      name: 'Robi',
      currentDailyGoalKcal: 2000,
      effectiveDate: '2026-04-04',
      linkedToMe: true,
    })
    expect(await robi.query(api.people.linkedToMe, { householdId })).toBe(
      robiId,
    )
    // Viki can't take Robi's person, so her whole save fails: the rename
    // doesn't land without the link.
    await expect(
      viki.mutation(api.nutrition.updatePerson, {
        householdId,
        personId: robiId,
        expectedEditRevision: 0,
        name: 'Renamed',
        effectiveDate: new Date().toISOString().slice(0, 10),
        linkedToMe: true,
      }),
    ).rejects.toThrow('another member')
    expect(
      (await robi.query(api.people.get, { householdId, personId: robiId }))
        ?.name,
    ).toBe('Robi')
  })

  it('unlinks a member’s person when they leave the household', async () => {
    const { t, robi, viki, householdId } = await setupHousehold()
    const personId = await robi.mutation(api.nutrition.createPerson, {
      householdId,
      name: 'Viki',
      currentDailyGoalKcal: 2000,
      effectiveDate: '2026-04-04',
    })
    await viki.mutation(api.nutrition.setPersonLinkedToMe, {
      householdId,
      personId,
      linked: true,
    })
    const leaving = (
      await viki.query(api.households.members, { householdId })
    ).find((row) => row.isYou)!
    vi.useFakeTimers()
    await viki.mutation(api.households.updateMember, {
      householdId,
      memberId: leaving._id,
      role: 'remove',
    })
    // The link holds until Viki's private weight is gone.
    await t.finishAllScheduledFunctions(vi.runAllTimers)
    expect(
      (await robi.query(api.people.get, { householdId, personId }))
        ?.linkedAccount,
    ).toBeUndefined()
    await robi.mutation(api.nutrition.setPersonLinkedToMe, {
      householdId,
      personId,
      linked: true,
    })
  })

  it('keeps invitations hashed, single-use, revocable, and expired on the server', async () => {
    const t = createConvexTest()
    const robi = asTestUser(t)
    const viki = asTestUserWithToken(t, 'viki|token')
    const householdId = await robi.mutation(api.households.ensurePersonal, {})
    const token = await robi.mutation(api.households.invite, { householdId })
    const stored = (
      await t.run((ctx) => ctx.db.query('householdInvitations').collect())
    )[0]
    expect(stored.tokenHash).not.toContain(token)
    expect(stored).not.toHaveProperty('token')
    expect(
      await viki.query(api.households.inspectInvitation, {
        token,
        now: Date.now(),
      }),
    ).toEqual({ householdId, name: 'My household' })
    await robi.mutation(api.households.revokeInvitation, {
      householdId,
      invitationId: stored._id,
    })
    expect(
      await viki.query(api.households.inspectInvitation, {
        token,
        now: Date.now(),
      }),
    ).toBeNull()
    await expect(
      viki.mutation(api.households.acceptInvitation, { token }),
    ).rejects.toThrow('expired')
    const expired = await robi.mutation(api.households.invite, { householdId })
    vi.useFakeTimers()
    vi.setSystemTime(Date.now() + 8 * 24 * 60 * 60 * 1000)
    await expect(
      viki.mutation(api.households.acceptInvitation, { token: expired }),
    ).rejects.toThrow('expired')
    // An old `now` from the client doesn't reveal an expired invitation.
    expect(
      await viki.query(api.households.inspectInvitation, {
        token: expired,
        now: 0,
      }),
    ).toBeNull()
    vi.useRealTimers()
    const usable = await robi.mutation(api.households.invite, { householdId })
    await viki.mutation(api.households.acceptInvitation, { token: usable })
    await expect(
      asTestUserWithToken(t, 'other|token').mutation(
        api.households.acceptInvitation,
        { token: usable },
      ),
    ).rejects.toThrow('already used')
  })

  it('creates a separate personal household when a new account accepts an invitation directly', async () => {
    const t = createConvexTest()
    const robi = asTestUser(t)
    const householdId = await robi.mutation(api.households.ensurePersonal, {})
    const token = await robi.mutation(api.households.invite, { householdId })
    const newcomer = t.withIdentity({
      tokenIdentifier: 'https://clerk.example|new-account',
    })
    await newcomer.mutation(api.households.acceptInvitation, { token })
    const households = await newcomer.query(api.households.list, {})
    expect(households).toHaveLength(2)
    expect(households.find((row) => row._id !== householdId)?.role).toBe(
      'admin',
    )
  })

  it('requires a valid invitation to regain membership after leaving the only household', async () => {
    const { robi, viki, householdId } = await setupHousehold()
    const members = await robi.query(api.households.members, { householdId })
    const creator = members.find((row) => row.isYou)!
    const partner = members.find((row) => !row.isYou)!
    await robi.mutation(api.households.updateMember, {
      householdId,
      memberId: partner._id,
      role: 'admin',
    })
    await robi.mutation(api.households.updateMember, {
      householdId,
      memberId: creator._id,
      role: 'remove',
    })
    // Bootstrap gives a new household of their own, never the one they left.
    const personalId = await robi.mutation(api.households.ensurePersonal, {})
    expect(personalId).not.toBe(householdId)
    expect(await robi.query(api.households.list, {})).toEqual([
      { _id: personalId, name: 'My household', role: 'admin' },
    ])
    expect(await robi.mutation(api.households.ensurePersonal, {})).toBe(
      personalId,
    )
    const token = await viki.mutation(api.households.invite, { householdId })
    expect(
      await robi.query(api.households.inspectInvitation, {
        token,
        now: Date.now(),
      }),
    ).toEqual({ householdId, name: 'My household' })
    await robi.mutation(api.households.acceptInvitation, { token })
    expect(await robi.query(api.households.list, {})).toEqual(
      expect.arrayContaining([
        { _id: householdId, name: 'My household', role: 'member' },
      ]),
    )
  })

  it('repairs an account removed from its household before removal cleared the link', async () => {
    const { t, robi, householdId } = await setupHousehold()
    // The state removal left before it cleared personalOwnerUserId.
    await t.run(async (ctx) => {
      const household = await ctx.db.get(householdId)
      const row = await ctx.db
        .query('householdMembers')
        .withIndex('by_userId_and_householdId', (q) =>
          q
            .eq('userId', household!.personalOwnerUserId!)
            .eq('householdId', householdId),
        )
        .unique()
      await ctx.db.delete(row!._id)
    })
    const personalId = await robi.mutation(api.households.ensurePersonal, {})
    expect(personalId).not.toBe(householdId)
    expect(
      (await t.run((ctx) => ctx.db.get(householdId)))?.personalOwnerUserId,
    ).toBeUndefined()
  })

  it('gives a creator removed by another admin a new household of their own', async () => {
    const { t, robi, viki, householdId } = await setupHousehold()
    const members = await robi.query(api.households.members, { householdId })
    await robi.mutation(api.households.updateMember, {
      householdId,
      memberId: members.find((row) => !row.isYou)!._id,
      role: 'admin',
    })
    await viki.mutation(api.households.updateMember, {
      householdId,
      memberId: members.find((row) => row.isYou)!._id,
      role: 'remove',
    })
    expect(
      (await t.run((ctx) => ctx.db.get(householdId)))?.personalOwnerUserId,
    ).toBeUndefined()
    const personalId = await robi.mutation(api.households.ensurePersonal, {})
    expect(personalId).not.toBe(householdId)
    await expect(
      robi.query(api.households.members, { householdId }),
    ).rejects.toThrow('access denied')
  })

  it('makes no new household for a creator who leaves theirs for another', async () => {
    const { robi, viki, householdId } = await setupHousehold()
    const vikiHouseholdId = await viki.mutation(
      api.households.ensurePersonal,
      {},
    )
    await robi.mutation(api.households.acceptInvitation, {
      token: await viki.mutation(api.households.invite, {
        householdId: vikiHouseholdId,
      }),
    })
    const members = await robi.query(api.households.members, { householdId })
    await robi.mutation(api.households.updateMember, {
      householdId,
      memberId: members.find((row) => !row.isYou)!._id,
      role: 'admin',
    })
    await robi.mutation(api.households.updateMember, {
      householdId,
      memberId: members.find((row) => row.isYou)!._id,
      role: 'remove',
    })
    expect(await robi.mutation(api.households.ensurePersonal, {})).toBe(
      vikiHouseholdId,
    )
    expect(await robi.query(api.households.list, {})).toEqual([
      expect.objectContaining({ _id: vikiHouseholdId }),
    ])
  })

  it('paginates past newer revoked invitations so an older active link can be revoked', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-10-31T10:00:00Z'))
    const t = createConvexTest()
    const user = asTestUser(t)
    const householdId = await user.mutation(api.households.ensurePersonal, {})
    const token = await user.mutation(api.households.invite, { householdId })
    const oldest = await user.query(api.households.invitations, {
      householdId,
      paginationOpts: page,
    })
    const oldestId = oldest.page[0]._id
    for (let index = 0; index < 20; index++) {
      vi.setSystemTime(Date.now() + 1000)
      await user.mutation(api.households.invite, { householdId })
      const newest = await user.query(api.households.invitations, {
        householdId,
        paginationOpts: { numItems: 1, cursor: null },
      })
      await user.mutation(api.households.revokeInvitation, {
        householdId,
        invitationId: newest.page[0]._id,
      })
    }
    const first = await user.query(api.households.invitations, {
      householdId,
      paginationOpts: page,
    })
    expect(first.page).toHaveLength(20)
    expect(first.page.every((row) => row.revokedAt !== undefined)).toBe(true)
    expect(first.isDone).toBe(false)
    const older = await user.query(api.households.invitations, {
      householdId,
      paginationOpts: { ...page, cursor: first.continueCursor },
    })
    expect(older.page).toEqual([expect.objectContaining({ _id: oldestId })])
    expect(older.isDone).toBe(true)
    await user.mutation(api.households.revokeInvitation, {
      householdId,
      invitationId: older.page[0]._id,
    })
    await expect(
      asTestUserWithToken(t, 'other|account').mutation(
        api.households.acceptInvitation,
        { token },
      ),
    ).rejects.toThrow('expired')
  })

  it('requires authentication for household discovery, bootstrap, and invitation inspection', async () => {
    const t = createConvexTest()
    await expect(t.query(api.households.list, {})).rejects.toThrow(
      'Authentication required',
    )
    await expect(t.mutation(api.households.ensurePersonal, {})).rejects.toThrow(
      'Authentication required',
    )
    await expect(
      t.query(api.households.inspectInvitation, {
        token: 'invalid',
        now: Date.now(),
      }),
    ).rejects.toThrow('Authentication required')
  })
})
