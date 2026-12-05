// @vitest-environment jsdom
import { render, screen } from '@testing-library/react'
import type { PropsWithChildren } from 'react'
import { afterEach, expect, it, vi } from 'vitest'

const mockConvexConfig = vi.hoisted(() => ({ isConvexConfigured: false }))
const mockClerk = vi.hoisted(() => ({ failed: false }))

const mockUseConvexAuth = vi.fn(() => {
  throw new Error('useConvexAuth must not run without a Convex provider')
})

vi.mock('@clerk/react', () => ({
  ClerkFailed: ({ children }: PropsWithChildren) =>
    mockClerk.failed ? children : null,
  ClerkLoaded: ({ children }: PropsWithChildren) =>
    mockClerk.failed ? null : children,
  ClerkLoading: () => null,
  ClerkProvider: ({ children }: PropsWithChildren) => children,
  Show: ({ children, when }: PropsWithChildren<{ when: string }>) =>
    when === 'signed-out' ? children : null,
  SignInButton: ({ children }: PropsWithChildren) => children,
  SignOutButton: ({ children }: PropsWithChildren) => children,
  UserButton: () => null,
}))

vi.mock('convex/react', () => ({
  useConvexAuth: () => mockUseConvexAuth(),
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

afterEach(() => {
  mockConvexConfig.isConvexConfigured = false
  mockClerk.failed = false
  window.location.hash = ''
})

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
