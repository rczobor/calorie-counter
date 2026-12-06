// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { api } from '../../../convex/_generated/api'
import {
  beginLaunchSession,
  forgetLaunch,
  launchKey,
  recordLaunch,
} from '@/features/launch/launch-cache'
import { signedInBefore } from '@/features/launch/signed-in-before'
import AppClerkProvider from './provider'

type Resources = { user?: { id: string } | null }

const clerk = vi.hoisted(() => ({
  auth: { isLoaded: true, userId: 'user_1' as string | undefined },
  listeners: new Set<(resources: Resources) => void>(),
}))
vi.mock('./config', () => ({
  clerkPublishableKey: 'pk_test_x',
  isClerkConfigured: true,
  sharedClerkUiUrl: undefined,
}))
vi.mock('@clerk/react/internal', () => ({
  InternalClerkProvider: ({ children }: { children: React.ReactNode }) =>
    children,
}))
vi.mock('@clerk/react', () => ({
  useAuth: () => clerk.auth,
  useClerk: () => ({
    addListener: (listener: (resources: Resources) => void) => {
      clerk.listeners.add(listener)
      listener({ user: clerk.auth.userId ? { id: clerk.auth.userId } : null })
      return () => clerk.listeners.delete(listener)
    },
  }),
}))

const STORAGE_KEY = 'calorie-counter:launch'

function emit(resources: Resources) {
  for (const listener of clerk.listeners) listener(resources)
}

beforeEach(() => {
  localStorage.clear()
  clerk.auth = { isLoaded: true, userId: 'user_1' }
})

afterEach(() => {
  cleanup()
  forgetLaunch()
})

describe('Clerk provider', () => {
  it('forgets the device copy when signing out reloads the page first', () => {
    // A signed-in Today whose copy is on the device.
    beginLaunchSession('user_1')
    recordLaunch(launchKey(api.households.list, {})!, [])
    window.dispatchEvent(new Event('pagehide'))
    expect(localStorage.getItem(STORAGE_KEY)).not.toBeNull()
    const { rerender } = render(<AppClerkProvider>Today</AppClerkProvider>)
    expect(localStorage.getItem(STORAGE_KEY)).not.toBeNull()

    // Clerk's sign-out: the user clears, useAuth reports "not loaded", and
    // the page reloads before it ever reports nobody signed in.
    clerk.auth = { isLoaded: false, userId: undefined }
    emit({ user: undefined })
    rerender(<AppClerkProvider>Today</AppClerkProvider>)
    window.dispatchEvent(new Event('pagehide'))

    expect(localStorage.getItem(STORAGE_KEY)).toBeNull()
  })

  it('marks the device once someone signs in, and keeps it through sign-out', () => {
    clerk.auth = { isLoaded: true, userId: undefined }
    const { rerender } = render(<AppClerkProvider>Today</AppClerkProvider>)
    expect(signedInBefore()).toBe(false)

    clerk.auth = { isLoaded: true, userId: 'user_1' }
    rerender(<AppClerkProvider>Today</AppClerkProvider>)
    expect(signedInBefore()).toBe(true)

    clerk.auth = { isLoaded: true, userId: undefined }
    rerender(<AppClerkProvider>Today</AppClerkProvider>)
    expect(signedInBefore()).toBe(true)
  })
})
