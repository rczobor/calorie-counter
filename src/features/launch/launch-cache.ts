import { getFunctionName, type FunctionReference } from 'convex/server'
import { convexToJson, jsonToConvex, type Value } from 'convex/values'
import { api } from '../../../convex/_generated/api'

/*
 * The device's copy of what Today last showed, so a launch can draw it at once
 * while sign-in and the data connection start, instead of a placeholder for
 * seconds. Each stored result answers only until its live result arrives.
 *
 * The copy belongs to one account and one build: signing out or another
 * account discards it, and a new build ignores it, because its pages may
 * expect another shape.
 */

const STORAGE_KEY = 'calorie-counter:launch'
const MAX_ENTRIES = 24
// A copy this large means something went wrong; never let it crowd out drafts.
const MAX_CHARS = 200_000
const SAVE_DELAY_MS = 1000
// The startup chunk's address carries a content hash, so it changes with
// every build whose pages could read results differently.
const BUILD = import.meta.url

// Only what Today needs for its first view, read by the gates before it.
const KEPT = new Set(
  [
    api.privacy.consent,
    api.households.list,
    api.people.listForDay,
    api.people.get,
    api.meals.listForDay,
    api.meals.getDayNutrition,
    api.weight.listRange,
    api.hints.eligible,
    api.hints.assistantConnected,
  ].map((query) => getFunctionName(query)),
)

// What every launch reads whatever the day. Each is kept only when its live
// result changes, so it would otherwise be the first pushed out by the days
// someone steps through.
const LASTING = new Set(
  [
    api.privacy.consent,
    api.households.list,
    api.people.get,
    api.hints.assistantConnected,
  ].map((query) => getFunctionName(query)),
)

type Stored = { build: string; user: string; entries: [string, unknown][] }

// The launch's copy: undefined until first read, null when there is none.
let launch: { user: string; entries: Map<string, unknown> } | null | undefined
// Live results seen since this session began, newest last.
const seen = new Map<string, Value>()
let owner: string | null = null
let saveTimer: ReturnType<typeof setTimeout> | undefined
let waiters: { resolve: () => void; reject: (error: Error) => void }[] = []

function isStored(value: unknown): value is Stored {
  if (typeof value !== 'object' || value === null) return false
  const { build, user, entries } = value as Record<string, unknown>
  return (
    build === BUILD &&
    typeof user === 'string' &&
    user.length > 0 &&
    Array.isArray(entries) &&
    entries.every(
      (entry) =>
        Array.isArray(entry) &&
        entry.length === 2 &&
        typeof entry[0] === 'string',
    )
  )
}

function readLaunch() {
  if (launch !== undefined) return launch
  launch = null
  try {
    const stored: unknown = JSON.parse(
      window.localStorage.getItem(STORAGE_KEY) ?? 'null',
    )
    if (isStored(stored)) {
      const entries = new Map<string, unknown>()
      for (const [key, json] of stored.entries)
        entries.set(
          key,
          jsonToConvex(json as Parameters<typeof jsonToConvex>[0]),
        )
      launch = { user: stored.user, entries }
    }
  } catch {
    // A copy that cannot be read is no copy; the launch loads as before.
  }
  return launch
}

/** The account whose copy this device holds, or null. */
export function launchOwner() {
  return readLaunch()?.user ?? null
}

function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`
  if (typeof value === 'object' && value !== null)
    return `{${Object.keys(value)
      .sort()
      .map(
        (key) =>
          `${JSON.stringify(key)}:${stableJson((value as Record<string, unknown>)[key])}`,
      )
      .join(',')}}`
  return JSON.stringify(value)
}

/** The copy's key for a query Today keeps, or null for any other query. */
export function launchKey(query: FunctionReference<'query'>, args: unknown) {
  const name = getFunctionName(query)
  if (!KEPT.has(name)) return null
  try {
    // Arguments are Convex values: the server would refuse anything else.
    return `${name}|${stableJson(convexToJson(args as Value))}`
  } catch {
    return null
  }
}

/** The stored result for `key`, until its live result has arrived. */
export function peekLaunch(key: string) {
  return readLaunch()?.entries.get(key)
}

/** Keeps a live result for the next launch and retires the stored one. */
export function recordLaunch(key: string, value: unknown) {
  readLaunch()?.entries.delete(key)
  if (owner === null) return
  seen.delete(key)
  // Query results are Convex values: the client decoded them from the server.
  seen.set(key, value as Value)
  if (seen.size > MAX_ENTRIES) {
    const keys = [...seen.keys()]
    seen.delete(
      keys.find((kept) => !LASTING.has(kept.slice(0, kept.indexOf('|')))) ??
        keys[0],
    )
  }
  if (saveTimer === undefined) saveTimer = setTimeout(save, SAVE_DELAY_MS)
}

function save() {
  clearTimeout(saveTimer)
  saveTimer = undefined
  if (owner === null || seen.size === 0) return
  try {
    const text = JSON.stringify({
      build: BUILD,
      user: owner,
      entries: [...seen].map(([key, value]) => [key, convexToJson(value)]),
    } satisfies Stored)
    if (text.length <= MAX_CHARS) window.localStorage.setItem(STORAGE_KEY, text)
  } catch {
    // Without room the next launch loads as before; nothing else depends on it.
  }
}

// A phone may close a backgrounded app without warning, so the copy is saved
// whenever the page is hidden.
function saveWhenHidden() {
  if (document.visibilityState === 'hidden') save()
}

/**
 * The signed-in session is live: results seen from now on are kept for the
 * next launch, and writes held back during the launch go ahead.
 */
export function beginLaunchSession(user: string) {
  if (owner === user) return
  // Another account's results, and writes held while its copy showed, are
  // not theirs.
  const previous = owner ?? launchOwner()
  if (previous !== null && previous !== user) forgetLaunch()
  owner = user
  document.addEventListener('visibilitychange', saveWhenHidden)
  window.addEventListener('pagehide', save)
  for (const waiter of waiters) waiter.resolve()
  waiters = []
}

/** Resolves once the session is live; a write made from the copy waits here. */
export function whenLaunchSession() {
  if (owner !== null) return Promise.resolve()
  return new Promise<void>((resolve, reject) => {
    waiters.push({ resolve, reject })
  })
}

/**
 * Drops the copy the moment the signed-in user goes away. Clerk signs out by
 * clearing the user, then reloads the page without ever reporting "signed
 * out", so waiting for that report would leave the copy, which the page's
 * pagehide save writes back, for whoever opens the app next.
 */
export function forgetLaunchWhenUserLeaves(
  addListener: (
    listener: (resources: { user?: { id: string } | null }) => void,
  ) => () => void,
) {
  let signedIn: string | undefined
  return addListener(({ user }) => {
    if (signedIn !== undefined && user?.id !== signedIn) forgetLaunch()
    signedIn = user?.id
  })
}

/** Drops the copy: on sign-out, or when another account signs in. */
export function forgetLaunch() {
  clearTimeout(saveTimer)
  saveTimer = undefined
  launch = null
  owner = null
  seen.clear()
  document.removeEventListener('visibilitychange', saveWhenHidden)
  window.removeEventListener('pagehide', save)
  // A write made for the account that left must never reach the next one.
  for (const waiter of waiters) waiter.reject(new Error('Signed out.'))
  waiters = []
  try {
    window.localStorage.removeItem(STORAGE_KEY)
  } catch {
    // Storage that cannot be read held no copy either.
  }
}
