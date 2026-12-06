// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { api } from '../../../convex/_generated/api'

const STORAGE_KEY = 'calorie-counter:launch'

let page: typeof import('./launch-cache') | undefined

// Each launch is a fresh page: the module reads the copy once. The last page
// goes with its listeners, and forgetting would also clear what it saved.
async function launch() {
  const saved = localStorage.getItem(STORAGE_KEY)
  page?.forgetLaunch()
  if (saved !== null) localStorage.setItem(STORAGE_KEY, saved)
  vi.resetModules()
  page = await import('./launch-cache')
  return page
}

function leavePage() {
  window.dispatchEvent(new Event('pagehide'))
}

beforeEach(() => {
  localStorage.clear()
})

afterEach(() => {
  page?.forgetLaunch()
  page = undefined
})

describe('launch cache', () => {
  it('keeps the session’s results for the next launch of the same build', async () => {
    let cache = await launch()
    expect(cache.launchOwner()).toBeNull()
    const key = cache.launchKey(api.people.get, {
      personId: 'person-a',
      householdId: 'home',
    })!
    cache.beginLaunchSession('user-1')
    cache.recordLaunch(key, { _id: 'person-a', name: 'Anna' })
    leavePage()

    cache = await launch()
    expect(cache.launchOwner()).toBe('user-1')
    // Argument order does not matter.
    expect(
      cache.launchKey(api.people.get, {
        householdId: 'home',
        personId: 'person-a',
      }),
    ).toBe(key)
    expect(cache.peekLaunch(key)).toEqual({ _id: 'person-a', name: 'Anna' })
    // The live result retires the stored one.
    cache.recordLaunch(key, { _id: 'person-a', name: 'Anna B' })
    expect(cache.peekLaunch(key)).toBeUndefined()
  })

  it('keeps only the queries Today needs', async () => {
    const cache = await launch()
    expect(cache.launchKey(api.people.search, { search: '' })).toBeNull()
    expect(cache.launchKey(api.households.list, {})).toBe('households:list|{}')
  })

  it('ignores a copy from another build or one it cannot read', async () => {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ build: 'old', user: 'user-1', entries: [] }),
    )
    expect((await launch()).launchOwner()).toBeNull()
    localStorage.setItem(STORAGE_KEY, '{not json')
    expect((await launch()).launchOwner()).toBeNull()
  })

  it('keeps nothing until the session is live, and only the newest days', async () => {
    let cache = await launch()
    const keyFor = (day: number) =>
      cache.launchKey(api.hints.eligible, { today: `2026-12-${day}` })!
    cache.recordLaunch(keyFor(1), ['install'])
    leavePage()
    expect(localStorage.getItem(STORAGE_KEY)).toBeNull()

    cache.beginLaunchSession('user-1')
    const consentKey = cache.launchKey(api.privacy.consent, {})!
    cache.recordLaunch(consentKey, { accepted: true })
    for (let day = 1; day <= 30; day++) cache.recordLaunch(keyFor(day), [])
    leavePage()
    cache = await launch()
    expect(cache.peekLaunch(keyFor(7))).toBeUndefined()
    expect(cache.peekLaunch(keyFor(8))).toEqual([])
    expect(cache.peekLaunch(keyFor(30))).toEqual([])
    // What every launch reads outlasts the days stepped through.
    expect(cache.peekLaunch(consentKey)).toEqual({ accepted: true })
  })

  it('holds writes until the session is live', async () => {
    const cache = await launch()
    const sent = vi.fn()
    const held = cache.whenLaunchSession().then(sent)
    await Promise.resolve()
    expect(sent).not.toHaveBeenCalled()
    cache.beginLaunchSession('user-1')
    await held
    expect(sent).toHaveBeenCalledOnce()
  })

  it('drops the copy and held writes when the account signs out', async () => {
    let cache = await launch()
    cache.beginLaunchSession('user-1')
    cache.recordLaunch(cache.launchKey(api.households.list, {})!, [])
    leavePage()

    cache = await launch()
    const held = cache.whenLaunchSession()
    cache.forgetLaunch()
    await expect(held).rejects.toThrow('Signed out.')
    expect(cache.launchOwner()).toBeNull()
    expect(localStorage.getItem(STORAGE_KEY)).toBeNull()
  })

  it('gives another account none of the last one’s copy', async () => {
    let cache = await launch()
    const key = cache.launchKey(api.households.list, {})!
    cache.beginLaunchSession('user-1')
    cache.recordLaunch(key, [{ _id: 'home', name: 'Home' }])
    leavePage()

    cache = await launch()
    cache.beginLaunchSession('user-2')
    expect(cache.peekLaunch(key)).toBeUndefined()
    cache.recordLaunch(key, [])
    leavePage()
    cache = await launch()
    expect(cache.launchOwner()).toBe('user-2')
    expect(cache.peekLaunch(key)).toEqual([])
  })

  it('keeps nothing of one account for the next when they switch in place', async () => {
    let cache = await launch()
    const key = cache.launchKey(api.households.list, {})!
    cache.beginLaunchSession('user-1')
    cache.recordLaunch(key, [{ _id: 'home', name: 'Home' }])
    cache.beginLaunchSession('user-2')
    leavePage()
    expect(localStorage.getItem(STORAGE_KEY)).toBeNull()
    cache.recordLaunch(key, [])
    leavePage()
    cache = await launch()
    expect(cache.launchOwner()).toBe('user-2')
    expect(cache.peekLaunch(key)).toEqual([])
  })

  it('forgets the copy only when the signed-in user leaves', async () => {
    const cache = await launch()
    cache.beginLaunchSession('user-1')
    cache.recordLaunch(cache.launchKey(api.households.list, {})!, [])
    leavePage()
    let emit: (resources: { user?: { id: string } | null }) => void = () => {}
    cache.forgetLaunchWhenUserLeaves((listener) => {
      emit = listener
      return () => {}
    })
    // Loading and signing in, then the same user again, keep it.
    emit({ user: undefined })
    emit({ user: null })
    emit({ user: { id: 'user-1' } })
    emit({ user: { id: 'user-1' } })
    expect(localStorage.getItem(STORAGE_KEY)).not.toBeNull()
    emit({ user: undefined })
    leavePage()
    expect(localStorage.getItem(STORAGE_KEY)).toBeNull()
  })
})
