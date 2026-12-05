// @vitest-environment edge-runtime
// Identity, household and account invariants the schema does not enforce,
// kept as regression tests for the counterexamples once found.
import mcpTest from '@convex-dev/mcp/test'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { api, internal } from './_generated/api'
import { hashWidgetToken } from './widgets'
import {
  asTestUser,
  asTestUserWithToken,
  createConvexTest,
  testUserId,
} from '../src/tests/convex-test-utils'

vi.hoisted(() => {
  process.env.CONVEX_SITE_URL = 'https://widget.example.test'
})

const VIKI = 'https://example.test|viki'

function setup() {
  vi.useFakeTimers()
  const t = createConvexTest()
  mcpTest.register(t)
  return t
}

afterEach(() => {
  vi.useRealTimers()
})

/** Robi's personal household, shared with Viki as a plain member. */
async function sharedHousehold() {
  const t = setup()
  const robi = asTestUser(t)
  const viki = asTestUserWithToken(t, VIKI)
  const householdId = await robi.mutation(api.households.ensurePersonal, {})
  await viki.mutation(api.households.acceptInvitation, {
    token: await robi.mutation(api.households.invite, { householdId }),
  })
  const rows = await robi.query(api.households.members, { householdId })
  return {
    t,
    robi,
    viki,
    householdId,
    robiMember: rows.find((row) => row.isYou)!,
    vikiMember: rows.find((row) => !row.isYou)!,
  }
}

describe('identity invariants', () => {
  // Invariant: an invitation is never both accepted and revoked.
  it('does not revoke an invitation that was already accepted', async () => {
    const { t, robi, householdId } = await sharedHousehold()
    const [invitation] = await t.run((ctx) =>
      ctx.db.query('householdInvitations').collect(),
    )
    expect(invitation.acceptedAt).toBeDefined()

    await robi
      .mutation(api.households.revokeInvitation, {
        householdId,
        invitationId: invitation._id,
      })
      .catch(() => undefined)

    const after = await t.run((ctx) => ctx.db.get(invitation._id))
    expect(
      after?.acceptedAt !== undefined && after.revokedAt !== undefined,
    ).toBe(false)
  })

  // Invariant: account deletion leaves no households.personalOwnerUserId
  // pointing at the deleted users row.
  it('clears personalOwnerUserId even after the owner left their personal household', async () => {
    const { t, robi, viki, householdId, robiMember, vikiMember } =
      await sharedHousehold()
    await robi.mutation(api.households.updateMember, {
      householdId,
      memberId: vikiMember._id,
      role: 'admin',
    })
    // Viki, now an admin, removes Robi from Robi's own personal household.
    await viki.mutation(api.households.updateMember, {
      householdId,
      memberId: robiMember._id,
      role: 'remove',
    })
    const robiId = await testUserId(t)

    await robi.mutation(api.account.deleteMyAccount, {})
    await t.finishAllScheduledFunctions(vi.runAllTimers)

    const household = await t.run((ctx) => ctx.db.get(householdId))
    expect(await t.run((ctx) => ctx.db.get(robiId))).toBeNull()
    expect(household?.personalOwnerUserId).not.toBe(robiId)
  })

  // Invariant: deleting a household deletes every row that references it,
  // including a former member's widget token, which otherwise reports
  // "paused" (fixable by rejoining) for a household that no longer exists.
  it('removes widget tokens that point at a deleted household', async () => {
    const { t, robi, viki, householdId, vikiMember } = await sharedHousehold()
    const personId = await robi.mutation(api.nutrition.createPerson, {
      householdId,
      name: 'Alex',
      currentDailyGoalKcal: 2000,
      effectiveDate: '2026-04-04',
    })
    const widget = await viki.mutation(api.widgets.create, {
      householdId,
      personId,
    })
    // Viki leaves; her widget stays listed so she can remove it.
    await viki.mutation(api.households.updateMember, {
      householdId,
      memberId: vikiMember._id,
      role: 'remove',
    })
    // Robi, now the only member, deletes his account and the household.
    await robi.mutation(api.account.deleteMyAccount, {})
    await t.finishAllScheduledFunctions(vi.runAllTimers)
    expect(await t.run((ctx) => ctx.db.get(householdId))).toBeNull()

    const orphans = await t.run(async (ctx) => {
      const rows = await ctx.db.query('widgetTokens').collect()
      const missing = []
      for (const row of rows)
        if (!(await ctx.db.get(row.householdId))) missing.push(row._id)
      return missing
    })
    const status = await t.query(internal.widgets.readDay, {
      tokenHash: await hashWidgetToken(widget.token),
      eatenOn: '2026-04-04',
    })
    expect({ orphans, status }).toEqual({
      orphans: [],
      status: { status: 'removed' },
    })
  })

  // Invariant: account deletion removes every invitation the deleted account
  // created. It reads only the household's first 200 invitations, and
  // nothing caps how many an admin creates.
  it('deletes all of a deleted account’s invitations in a shared household', async () => {
    const { t, robi, householdId } = await sharedHousehold()
    // Raw identity: skips the per-call bootstrap the helper repeats.
    const robiRaw = t.withIdentity({
      subject: 'user-1',
      tokenIdentifier: 'user-1|token',
      issuer: 'https://example.test',
    })
    for (let index = 0; index < 200; index++)
      await robiRaw.mutation(api.households.invite, { householdId })
    const robiId = await testUserId(t)

    await robi.mutation(api.account.deleteMyAccount, {})
    await t.finishAllScheduledFunctions(vi.runAllTimers)

    const left = await t.run(async (ctx) =>
      (await ctx.db.query('householdInvitations').collect()).filter(
        (row) => row.createdByUserId === robiId,
      ),
    )
    expect(left).toHaveLength(0)
  }, 60_000)
})
