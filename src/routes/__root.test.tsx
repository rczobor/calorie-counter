// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import type { PropsWithChildren } from 'react'
import { afterEach, expect, it, vi } from 'vitest'

const mockConvexConfig = vi.hoisted(() => ({ isConvexConfigured: false }))
// The sign-in service: loading until `auth` is set; `failed` when its script
// could not load.
const mockClerk = vi.hoisted(() => ({
  failed: false,
  auth: { isLoaded: true, isSignedIn: false, userId: null } as {
    isLoaded: boolean
    isSignedIn?: boolean
    userId?: string | null
  },
}))
const mockLaunch = vi.hoisted(() => ({
  owner: null as string | null,
  begin: vi.fn(),
  forget: vi.fn(),
}))
const mockPathname = vi.hoisted(() => ({ value: '/' }))

const mockUseConvexAuth = vi.fn<
  () => { isLoading: boolean; isAuthenticated: boolean }
>(() => {
  throw new Error('useConvexAuth must not run without a Convex provider')
})

vi.mock('@clerk/react', () => ({
  ClerkProvider: ({ children }: PropsWithChildren) => children,
  SignInButton: ({ children }: PropsWithChildren) => children,
  SignOutButton: ({ children }: PropsWithChildren) => children,
  UserButton: () => null,
  useAuth: () => mockClerk.auth,
  useClerk: () => ({
    status: mockClerk.failed ? 'error' : 'ready',
    on: () => {},
    off: () => {},
  }),
}))

vi.mock('convex/react', () => ({
  useConvexAuth: () => mockUseConvexAuth(),
}))

vi.mock('@/features/launch/launch-cache', () => ({
  launchOwner: () => mockLaunch.owner,
  beginLaunchSession: mockLaunch.begin,
  forgetLaunch: mockLaunch.forget,
}))

vi.mock('../integrations/clerk/config', () => ({
  isClerkConfigured: true,
  clerkPublishableKey: '',
}))

vi.mock('../integrations/convex/config', () => ({
  convexUrl: '',
  get isConvexConfigured() {
    return mockConvexConfig.isConvexConfigured
  },
}))

vi.mock('@tanstack/react-router', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  Link: ({ children }: PropsWithChildren) => children,
  useRouterState: ({
    select,
  }: {
    select: (state: { location: { pathname: string } }) => unknown
  }) => select({ location: { pathname: mockPathname.value } }),
}))

vi.mock('@/features/demo/demo-mode', () => ({
  DemoMode: ({ children }: PropsWithChildren) => (
    <section aria-label="Demo">{children}</section>
  ),
}))

vi.mock('../integrations/clerk/provider', () => ({
  default: ({ children }: PropsWithChildren) => children,
}))

vi.mock('../integrations/convex/provider', () => ({
  default: ({ children }: PropsWithChildren) => children,
}))

import { allowsDemo, AuthGate } from './__root'
import { useLaunchPreview } from '@/features/launch/launch-preview'
import { useDraftPersistenceIdentity } from '@/features/cooking/draft-persistence-identity'

afterEach(() => {
  cleanup()
  mockConvexConfig.isConvexConfigured = false
  mockClerk.failed = false
  mockClerk.auth = { isLoaded: true, isSignedIn: false, userId: null }
  mockLaunch.owner = null
  mockLaunch.begin.mockClear()
  mockLaunch.forget.mockClear()
  mockPathname.value = '/'
  mockUseConvexAuth.mockReset()
  window.location.hash = ''
  localStorage.clear()
})

function Probe() {
  const preview = useLaunchPreview()
  const { userId } = useDraftPersistenceIdentity()
  return <p>{`${preview ? 'From the copy' : 'Live'} for ${userId}`}</p>
}

function signedIn(userId: string, convex: 'loading' | 'ready' | 'failed') {
  mockConvexConfig.isConvexConfigured = true
  mockClerk.auth = { isLoaded: true, isSignedIn: true, userId }
  mockUseConvexAuth.mockReturnValue({
    isLoading: convex === 'loading',
    isAuthenticated: convex === 'ready',
  })
}

it('shows Convex setup guidance without invoking auth outside a provider', () => {
  render(
    <AuthGate>
      <p>Protected content</p>
    </AuthGate>,
  )

  expect(screen.getByText('Data setup required')).toBeTruthy()
  expect(screen.getByText(/VITE_CONVEX_URL/)).toBeTruthy()
  expect(screen.queryByText('Protected content')).toBeNull()
  expect(mockUseConvexAuth).not.toHaveBeenCalled()
})

it('shows signed-out visitors the demo, or sign-in when a link needs an account', () => {
  mockConvexConfig.isConvexConfigured = true
  mockUseConvexAuth.mockReturnValue({
    isLoading: false,
    isAuthenticated: false,
  })
  const { rerender } = render(
    <AuthGate demo={<p>Sample day</p>}>
      <p>Protected content</p>
    </AuthGate>,
  )
  expect(screen.getByRole('region', { name: 'Demo' }).textContent).toBe(
    'Sample day',
  )

  rerender(
    <AuthGate>
      <p>Protected content</p>
    </AuthGate>,
  )
  expect(screen.queryByRole('region', { name: 'Demo' })).toBeNull()
  expect(
    screen.getByRole('button', { name: 'Sign in to continue' }),
  ).toBeTruthy()
  // A signed-out device keeps no one's day.
  expect(mockLaunch.forget).toHaveBeenCalled()
})

it('asks someone whose session ended to sign in again instead of showing the demo', () => {
  mockConvexConfig.isConvexConfigured = true
  mockUseConvexAuth.mockReturnValue({
    isLoading: false,
    isAuthenticated: false,
  })
  // Someone signed in on this device before; now no one is.
  localStorage.setItem('calorie-counter:signed-in-before', 'true')
  const { rerender } = render(
    <AuthGate demo={<p>Sample day</p>}>
      <p>Protected content</p>
    </AuthGate>,
  )
  expect(screen.queryByRole('region', { name: 'Demo' })).toBeNull()
  expect(screen.getByText('You’re signed out')).toBeTruthy()
  expect(
    screen.getByRole('button', { name: 'Sign in to continue' }),
  ).toBeTruthy()

  // Invitation and assistant links never showed the demo, so they keep their
  // own prompt.
  rerender(
    <AuthGate>
      <p>Protected content</p>
    </AuthGate>,
  )
  expect(screen.getByText('Sign in required')).toBeTruthy()
})

it('draws Today from the device copy while sign-in starts, then goes live in place', () => {
  mockConvexConfig.isConvexConfigured = true
  mockLaunch.owner = 'user-1'
  mockClerk.auth = { isLoaded: false }
  mockUseConvexAuth.mockReturnValue({ isLoading: true, isAuthenticated: false })
  const { rerender } = render(
    <AuthGate demo={<p>Sample day</p>}>
      <Probe />
    </AuthGate>,
  )
  const shown = screen.getByText('From the copy for user-1')
  expect(screen.getByRole('status').textContent).toBe('Updating…')

  signedIn('user-1', 'loading')
  rerender(
    <AuthGate demo={<p>Sample day</p>}>
      <Probe />
    </AuthGate>,
  )
  expect(screen.getByText('From the copy for user-1')).toBe(shown)
  expect(mockLaunch.begin).not.toHaveBeenCalled()

  signedIn('user-1', 'ready')
  rerender(
    <AuthGate demo={<p>Sample day</p>}>
      <Probe />
    </AuthGate>,
  )
  // The same element, so nothing on the page was rebuilt.
  expect(screen.getByText('Live for user-1')).toBe(shown)
  expect(screen.queryByRole('status')).toBeNull()
  expect(mockLaunch.begin).toHaveBeenCalledWith('user-1')
})

it('drops another account’s copy at once and waits for the live session, as off Today', () => {
  mockLaunch.owner = 'user-1'
  signedIn('user-2', 'loading')
  const { rerender } = render(
    <AuthGate>
      <Probe />
    </AuthGate>,
  )
  expect(screen.queryByText(/for user/)).toBeNull()
  expect(mockLaunch.forget).toHaveBeenCalledOnce()

  signedIn('user-1', 'loading')
  mockPathname.value = '/history'
  rerender(
    <AuthGate>
      <Probe />
    </AuthGate>,
  )
  expect(screen.queryByText(/for user/)).toBeNull()

  signedIn('user-2', 'ready')
  rerender(
    <AuthGate>
      <Probe />
    </AuthGate>,
  )
  expect(screen.getByText('Live for user-2')).toBeTruthy()
  expect(mockLaunch.begin).toHaveBeenCalledWith('user-2')
  // Dropping the copy after the session began would end the session too.
  expect(mockLaunch.forget.mock.invocationCallOrder.at(-1)).toBeLessThan(
    mockLaunch.begin.mock.invocationCallOrder.at(-1)!,
  )
})

it('offers a way out when the data session cannot start', () => {
  mockLaunch.owner = 'user-1'
  signedIn('user-1', 'failed')
  render(
    <AuthGate>
      <Probe />
    </AuthGate>,
  )
  expect(screen.getByText('Couldn’t confirm your sign-in')).toBeTruthy()
  expect(screen.queryByText(/for user/)).toBeNull()
})

it('offers a way out when sign-in fails to load', () => {
  mockConvexConfig.isConvexConfigured = true
  mockClerk.failed = true
  render(
    <AuthGate demo={<p>Sample day</p>}>
      <p>Protected content</p>
    </AuthGate>,
  )
  expect(screen.getByText('Couldn’t load sign-in')).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy()
  expect(screen.queryByText('Sample day')).toBeNull()
})

it('keeps sign-in for links that need an account', () => {
  expect(allowsDemo({ pathname: '/cooking', searchStr: '' })).toBe(true)
  expect(allowsDemo({ pathname: '/connect', searchStr: '?code=x' })).toBe(false)
  expect(
    allowsDemo({ pathname: '/', searchStr: '?householdId=h&personId=p' }),
  ).toBe(false)
  window.location.hash = '#invite=token'
  expect(allowsDemo({ pathname: '/', searchStr: '' })).toBe(false)
})
