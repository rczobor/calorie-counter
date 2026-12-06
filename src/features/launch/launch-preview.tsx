import { createContext, useContext, useEffect, useMemo } from 'react'
import {
  usePaginatedQuery as useConvexPaginatedQuery,
  useQuery as useConvexQuery,
  type OptionalRestArgsOrSkip,
  type PaginatedQueryArgs,
  type PaginatedQueryItem,
  type PaginatedQueryReference,
  type UsePaginatedQueryReturnType,
} from 'convex/react'
import type { FunctionReference, FunctionReturnType } from 'convex/server'
import {
  launchKey,
  launchOwner,
  peekLaunch,
  recordLaunch,
} from './launch-cache'

// Inside the signed-in app: whose session it is, and whether it draws from the
// device's copy because the session is still starting. Nothing may reach the
// server meanwhile: without a session every read and write would be refused.
// Elsewhere (the demo, tests) it is undefined, and the copy is neither read
// nor kept.
const LaunchPreviewContext = createContext<
  { user: string; preview: boolean } | undefined
>(undefined)

export const LaunchPreview = LaunchPreviewContext.Provider

export function useLaunchPreview() {
  return useContext(LaunchPreviewContext)?.preview === true
}

/** Keeps a kept query's live result and answers from the copy until it arrives. */
function useLaunchValue<T>(
  query: FunctionReference<'query'>,
  args: unknown,
  live: T | undefined,
): T | undefined {
  const session = useContext(LaunchPreviewContext)
  const key = session && args !== 'skip' ? launchKey(query, args) : null
  useEffect(() => {
    if (key !== null && live !== undefined) recordLaunch(key, live)
  }, [key, live])
  // Another account's copy goes when this session begins; until then it is
  // not this account's to read.
  if (live !== undefined || key === null || launchOwner() !== session?.user)
    return live
  return peekLaunch(key) as T | undefined
}

/** A read that waits for the session, with whether its result is live yet. */
export function useLaunchRead<Query extends FunctionReference<'query'>>(
  query: Query,
  ...args: OptionalRestArgsOrSkip<Query>
) {
  const preview = useLaunchPreview()
  const [input = {}] = args
  const result = useConvexQuery(
    query,
    ...((preview ? ['skip'] : args) as OptionalRestArgsOrSkip<Query>),
  )
  // A skipped read has nothing live, whatever it reports.
  const live = preview ? undefined : result
  const value: FunctionReturnType<Query> | undefined = useLaunchValue(
    query,
    input,
    live,
  )
  return { value, live: live !== undefined }
}

/** `useQuery` that waits for the session and answers from the copy meanwhile. */
export function useLaunchQuery<Query extends FunctionReference<'query'>>(
  query: Query,
  ...args: OptionalRestArgsOrSkip<Query>
) {
  return useLaunchRead(query, ...args).value
}

const loadNothing = () => {}

/** `usePaginatedQuery` that waits for the session and answers from the copy
 * meanwhile, with the pages it last showed. */
export function useLaunchPaginatedQuery<Query extends PaginatedQueryReference>(
  query: Query,
  args: PaginatedQueryArgs<Query> | 'skip',
  options: { initialNumItems: number },
): UsePaginatedQueryReturnType<Query> {
  const preview = useLaunchPreview()
  const live = useConvexPaginatedQuery(query, preview ? 'skip' : args, options)
  // A skipped read has nothing live, whatever it reports.
  const loaded = !preview && live.status !== 'LoadingFirstPage'
  // A page still loading more was complete as far as it showed.
  const view = useMemo(
    () =>
      loaded
        ? {
            results: live.results,
            more: live.status !== 'Exhausted',
          }
        : undefined,
    [loaded, live.results, live.status],
  )
  const kept = useLaunchValue(query, args, view)
  if (loaded) return live
  if (kept === undefined)
    return preview
      ? {
          results: [],
          status: 'LoadingFirstPage',
          isLoading: true,
          loadMore: loadNothing,
        }
      : live
  const results = kept.results as PaginatedQueryItem<Query>[]
  return kept.more
    ? {
        results,
        status: 'CanLoadMore',
        isLoading: false,
        loadMore: loadNothing,
      }
    : { results, status: 'Exhausted', isLoading: false, loadMore: loadNothing }
}
