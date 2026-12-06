import type { Doc } from '../_generated/dataModel'
import type { AuthenticatedOwner } from './auth'
import { DomainError } from './validation'

/**
 * A person a member linked to themselves keeps their body weight to that
 * member, and only that member changes their goal; the rest of the household
 * still sees the goal. People nobody linked stay the whole household's.
 */
export function isAnotherMembers(
  person: Pick<Doc<'people'>, 'userId'>,
  owner: AuthenticatedOwner,
) {
  return person.userId !== undefined && person.userId !== owner.userId
}

export function assertCanSeeWeight(
  person: Pick<Doc<'people'>, 'userId'>,
  owner: AuthenticatedOwner,
) {
  if (isAnotherMembers(person, owner))
    throw new DomainError(
      'Only the member linked to this person can see or change their weight.',
    )
}

export function assertCanChangeGoal(
  person: Pick<Doc<'people'>, 'userId'>,
  owner: AuthenticatedOwner,
) {
  if (isAnotherMembers(person, owner))
    throw new DomainError(
      'Only the member linked to this person can change their goal.',
    )
}

/** Archiving or deleting a linked person would take them from their member. */
export function assertCanArchive(
  person: Pick<Doc<'people'>, 'userId'>,
  owner: AuthenticatedOwner,
) {
  if (isAnotherMembers(person, owner))
    throw new DomainError(
      'Only the member linked to this person can archive or delete them.',
    )
}

/**
 * A goal plan as the rest of the household may see it once the person is no
 * longer only their member's: the direction and pace stay, the target weight
 * is as private as their weight. The calculator profile is never shared.
 */
export function sharedGoalPlan(plan: Doc<'people'>['goalPlan']) {
  return plan && plan.direction !== 'maintain'
    ? { direction: plan.direction, percentPerWeek: plan.percentPerWeek }
    : plan
}

/**
 * A goal-history reason as a viewer may see it: none for another member's
 * person, because a check-in's maintenance figure, with the goal and plan,
 * gives their weight away.
 */
export function goalReasonFor(
  person: Pick<Doc<'people'>, 'userId'>,
  owner: AuthenticatedOwner,
  reason: string | undefined,
) {
  return isAnotherMembers(person, owner) ? undefined : reason
}
