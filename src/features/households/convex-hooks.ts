import { useCallback } from 'react'
import {
  useAction as useConvexAction,
  useConvex as useConvexClient,
  useMutation as useConvexMutation,
  type OptionalRestArgsOrSkip,
  type PaginatedQueryArgs,
  type PaginatedQueryReference,
} from 'convex/react'
import type { FunctionReference, OptionalRestArgs } from 'convex/server'
import { whenLaunchSession } from '@/features/launch/launch-cache'
import {
  useLaunchPaginatedQuery,
  useLaunchPreview,
  useLaunchQuery,
} from '@/features/launch/launch-preview'
import { useHousehold } from './household-context'

// Every request carries its device's household; server-side membership remains authoritative.
// While a launch draws from the device's copy, reads answer from it and writes
// wait for the session (see launch-preview.tsx).
export function useQuery<Query extends FunctionReference<'query'>>(
  query: Query,
  ...args: OptionalRestArgsOrSkip<Query>
) {
  const { householdId } = useHousehold()
  const [input] = args
  const scoped =
    input === 'skip' ? 'skip' : householdId ? { ...input, householdId } : input
  return useLaunchQuery(query, ...([scoped] as OptionalRestArgsOrSkip<Query>))
}

// A write made while the launch still draws from the device's copy is sent
// once the session is live.
function afterLaunch<Result>(preview: boolean, send: () => Promise<Result>) {
  return preview ? whenLaunchSession().then(send) : send()
}

export function useMutation<Mutation extends FunctionReference<'mutation'>>(
  reference: Mutation,
) {
  const { householdId } = useHousehold()
  const preview = useLaunchPreview()
  const mutation = useConvexMutation(reference)
  return useCallback(
    (...args: OptionalRestArgs<Mutation>) => {
      const [input] = args
      return afterLaunch(preview, () =>
        mutation(
          ...([
            householdId ? { ...input, householdId } : input,
          ] as OptionalRestArgs<Mutation>),
        ),
      )
    },
    [householdId, mutation, preview],
  )
}

export function useAction<Action extends FunctionReference<'action'>>(
  reference: Action,
) {
  const { householdId } = useHousehold()
  const preview = useLaunchPreview()
  const action = useConvexAction(reference)
  return useCallback(
    (...args: OptionalRestArgs<Action>) => {
      const [input] = args
      return afterLaunch(preview, () =>
        action(
          ...([
            householdId ? { ...input, householdId } : input,
          ] as OptionalRestArgs<Action>),
        ),
      )
    },
    [householdId, action, preview],
  )
}

export function usePaginatedQuery<Query extends PaginatedQueryReference>(
  query: Query,
  args: PaginatedQueryArgs<Query> | 'skip',
  options: { initialNumItems: number },
) {
  const { householdId } = useHousehold()
  const scoped =
    args === 'skip' ? 'skip' : householdId ? { ...args, householdId } : args
  return useLaunchPaginatedQuery(query, scoped, options)
}

export function useConvex() {
  const client = useConvexClient()
  const { householdId } = useHousehold()
  const query = useCallback(
    <Query extends FunctionReference<'query'>>(
      reference: Query,
      ...args: OptionalRestArgs<Query>
    ) => {
      const [input] = args
      return client.query(
        reference,
        ...([
          householdId ? { ...input, householdId } : input,
        ] as OptionalRestArgs<Query>),
      )
    },
    [client, householdId],
  )
  return { query }
}
