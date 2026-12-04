import type { ConvexReactClient } from 'convex/react'
import { getFunctionName, type FunctionReference } from 'convex/server'
import { getLocale } from '@/i18n/locale'
import {
  readPage,
  readQuery,
  runMutation,
  UnsupportedOperationError,
  type FakeState,
  type FakeStore,
} from './fake-backend'
import { messages } from './demo-client.messages'

type Args = Record<string, unknown>

// Writes the demo could make but that would hand out something real-looking:
// a widget link, or an account deletion.
const ACCOUNT_ONLY = new Set(['widgets:create', 'account:deleteMyAccount'])

function accountRequired() {
  return new Error(messages[getLocale()].accountRequired)
}

/**
 * A Convex client that never leaves the browser: the real `convex/react` hooks
 * read and write the in-memory store through it. Actions, which include the
 * AI meal draft, always refuse, so the demo can't spend model credit.
 */
export function createDemoClient(store: FakeStore): ConvexReactClient {
  // Like the real client, a result keeps its identity until the data changes,
  // so components' memoized work stays memoized.
  const results = new Map<string, { state: FakeState; value: unknown }>()
  function read(query: FunctionReference<'query'>, args: Args = {}) {
    const name = getFunctionName(query)
    const key = `${name}:${JSON.stringify(args)}`
    const state = store.getSnapshot()
    const cached = results.get(key)
    if (cached?.state === state) return cached.value
    const { paginationOpts, ...rest } = args
    // usePaginatedQuery asks for pages; the demo answers with one final page.
    const value =
      paginationOpts === undefined
        ? readQuery(state, name, args)
        : {
            page: readPage(state, name, rest),
            isDone: true,
            continueCursor: '',
          }
    results.set(key, { state, value })
    return value
  }

  const client = {
    watchQuery: (query: FunctionReference<'query'>, args?: Args) => ({
      onUpdate: store.subscribe,
      localQueryResult: () => read(query, args),
      journal: () => undefined,
    }),
    query: async (query: FunctionReference<'query'>, args?: Args) =>
      read(query, args),
    mutation: async (mutation: FunctionReference<'mutation'>, args: Args) => {
      const name = getFunctionName(mutation)
      if (ACCOUNT_ONLY.has(name)) throw accountRequired()
      try {
        return runMutation(store, name, args)
      } catch (error) {
        throw error instanceof UnsupportedOperationError
          ? accountRequired()
          : error
      }
    },
    action: async () => {
      throw accountRequired()
    },
    logger: console,
  }
  // The hooks use only the members above; the rest of the real client manages
  // a server connection the demo doesn't have.
  return client as unknown as ConvexReactClient
}
