// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getFunctionName } from 'convex/server'
import { api } from '../../../convex/_generated/api'

// Live results by function name; a name without one is still loading.
const live = vi.hoisted(() => new Map<string, unknown>())
const { query, paginated, mutation } = vi.hoisted(() => ({
  query: vi.fn(),
  paginated: vi.fn(),
  mutation: vi.fn(async () => 'saved'),
}))
vi.mock('convex/react', () => ({
  useQuery: (...args: unknown[]) => query(...args),
  usePaginatedQuery: (...args: unknown[]) => paginated(...args),
  useMutation: () => mutation,
  useAction: () => mutation,
  useConvex: () => ({ query: vi.fn() }),
}))

const STORAGE_KEY = 'calorie-counter:launch'
type Modules = {
  cache: typeof import('./launch-cache')
  preview: typeof import('./launch-preview')
  hooks: typeof import('../households/convex-hooks')
}
let modules: Modules | undefined

// A fresh page, reading whatever the last one saved.
async function launch(): Promise<Modules> {
  const saved = localStorage.getItem(STORAGE_KEY)
  modules?.cache.forgetLaunch()
  if (saved !== null) localStorage.setItem(STORAGE_KEY, saved)
  vi.resetModules()
  modules = {
    cache: await import('./launch-cache'),
    preview: await import('./launch-preview'),
    hooks: await import('../households/convex-hooks'),
  }
  return modules
}

/** Saves a copy for user-1 the way a live session would. */
async function saveCopy(entries: [ReturnType<typeof getKey>, unknown][]) {
  const { cache } = await launch()
  cache.beginLaunchSession('user-1')
  for (const [key, value] of entries) cache.recordLaunch(key(cache), value)
  window.dispatchEvent(new Event('pagehide'))
}

function getKey(
  query: Parameters<Modules['cache']['launchKey']>[0],
  args: object,
) {
  return (cache: Modules['cache']) => cache.launchKey(query, args)!
}

const anna = { _id: 'person-a', name: 'Anna' }
const personKey = getKey(api.people.get, { personId: 'person-a' })
const mealsKey = getKey(api.meals.listForDay, {
  personId: 'person-a',
  eatenOn: '2026-12-06',
})

beforeEach(() => {
  localStorage.clear()
  live.clear()
  query.mockImplementation((reference, args) =>
    args === 'skip' ? undefined : live.get(getFunctionName(reference)),
  )
  paginated.mockImplementation((reference, args) => {
    const page =
      args === 'skip' ? undefined : live.get(getFunctionName(reference))
    return page
      ? {
          results: page,
          status: 'Exhausted',
          isLoading: false,
          loadMore: vi.fn(),
        }
      : {
          results: [],
          status: 'LoadingFirstPage',
          isLoading: true,
          loadMore: vi.fn(),
        }
  })
  mutation.mockClear()
})

afterEach(() => {
  cleanup()
  modules?.cache.forgetLaunch()
  modules = undefined
})

function Person({ hooks }: { hooks: Modules['hooks'] }) {
  const person = hooks.useQuery(api.people.get, { personId: 'person-a' })
  const meals = hooks.usePaginatedQuery(
    api.meals.listForDay,
    { personId: 'person-a' as never, eatenOn: '2026-12-06' },
    { initialNumItems: 20 },
  )
  return (
    <p>
      {person === undefined ? 'Loading' : (person?.name ?? 'Nobody')} ·{' '}
      {meals.status} · {meals.results.length}
    </p>
  )
}

function inSession(
  preview: boolean | undefined,
  children: ReactNode,
  user = 'user-1',
) {
  const { LaunchPreview } = modules!.preview
  return preview === undefined ? (
    children
  ) : (
    <LaunchPreview value={{ user, preview }}>{children}</LaunchPreview>
  )
}

describe('launch preview', () => {
  it('draws from the copy without asking the server while the session starts', async () => {
    await saveCopy([
      [personKey, anna],
      [mealsKey, { results: [{ _id: 'meal-1' }], more: false }],
    ])
    const { hooks } = await launch()
    render(inSession(true, <Person hooks={hooks} />))
    expect(screen.getByText('Anna · Exhausted · 1')).toBeTruthy()
    // Nothing reached the server.
    expect(query.mock.calls.every(([, args]) => args === 'skip')).toBe(true)
    expect(paginated.mock.calls.every(([, args]) => args === 'skip')).toBe(true)
  })

  it('never mistakes a skipped read for a live one', async () => {
    await saveCopy([[mealsKey, { results: [{ _id: 'meal-1' }], more: true }]])
    const { hooks } = await launch()
    // Some adapters report a skipped page as complete and empty.
    paginated.mockImplementation(() => ({
      results: [],
      status: 'Exhausted',
      isLoading: false,
      loadMore: vi.fn(),
    }))
    query.mockImplementation(() => null)
    render(inSession(true, <Person hooks={hooks} />))
    expect(screen.getByText('Loading · CanLoadMore · 1')).toBeTruthy()
  })

  it('answers from the copy until each live result arrives, then never again', async () => {
    await saveCopy([[personKey, anna]])
    const { hooks } = await launch()
    const { rerender } = render(inSession(false, <Person hooks={hooks} />))
    expect(screen.getByText(/^Anna/)).toBeTruthy()

    live.set('people:get', { ...anna, name: 'Anna B' })
    rerender(inSession(false, <Person hooks={hooks} key="live" />))
    expect(screen.getByText(/^Anna B/)).toBeTruthy()

    // Read again later, the stale copy stays retired.
    live.delete('people:get')
    rerender(inSession(false, <Person hooks={hooks} key="again" />))
    expect(screen.getByText(/^Loading/)).toBeTruthy()
  })

  it('shows another account none of the copy before its session begins', async () => {
    await saveCopy([[personKey, anna]])
    const { hooks } = await launch()
    render(inSession(false, <Person hooks={hooks} />, 'user-2'))
    expect(screen.getByText('Loading · LoadingFirstPage · 0')).toBeTruthy()
  })

  it('leaves the demo and other trees alone', async () => {
    await saveCopy([[personKey, anna]])
    const { hooks } = await launch()
    render(inSession(undefined, <Person hooks={hooks} />))
    expect(screen.getByText('Loading · LoadingFirstPage · 0')).toBeTruthy()
  })

  it('sends a write made from the copy once the session is live', async () => {
    await saveCopy([[personKey, anna]])
    const { cache, hooks } = await launch()
    let save: (() => Promise<unknown>) | undefined
    function Writer() {
      const create = hooks.useMutation(api.nutrition.createPerson)
      save = () => create({ name: 'Bea' } as never)
      return null
    }
    render(inSession(true, <Writer />))
    const result = save!()
    await act(async () => {})
    expect(mutation).not.toHaveBeenCalled()
    cache.beginLaunchSession('user-1')
    await expect(result).resolves.toBe('saved')
    expect(mutation).toHaveBeenCalledWith({ name: 'Bea' })
  })
})
