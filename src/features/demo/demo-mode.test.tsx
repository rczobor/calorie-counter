// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { useMutation } from 'convex/react'
import { expect, it, vi } from 'vitest'

import { api } from '../../../convex/_generated/api'
import type { Id } from '../../../convex/_generated/dataModel'
import { DemoMode, useDemo } from './demo-mode'

const { openSignIn, openSignUp } = vi.hoisted(() => ({
  openSignIn: vi.fn(),
  openSignUp: vi.fn(),
}))
vi.mock('@clerk/react', () => ({
  useClerk: () => ({ openSignIn, openSignUp }),
}))
// The loading placeholder reads the router, which isn't needed here.
vi.mock('@/components/page/page-placeholder', () => ({
  PagePlaceholder: () => null,
}))

function LogApple() {
  const createMeal = useMutation(api.nutrition.createMeal)
  const demo = useDemo()
  return (
    <button
      onClick={() =>
        void createMeal({
          personId: 'aaaaaaaaaaaaaaaaaaaa' as Id<'people'>,
          eatenOn: '2026-11-07',
          items: [{ sourceType: 'fixedCalories', name: 'Apple', calories: 80 }],
        })
      }
    >
      {demo ? 'Log in demo' : 'Log'}
    </button>
  )
}

it('invites signing up, and says so again once a meal would be lost', async () => {
  render(
    <DemoMode>
      <LogApple />
    </DemoMode>,
  )
  const bar = await screen.findByRole('complementary', { name: 'Demo' })
  expect(bar.textContent).toContain('nothing is saved')

  fireEvent.click(screen.getByRole('button', { name: 'Sign up' }))
  expect(openSignUp).toHaveBeenCalledOnce()
  fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))
  expect(openSignIn).toHaveBeenCalledOnce()

  fireEvent.click(screen.getByRole('button', { name: 'Log in demo' }))
  await waitFor(() =>
    expect(bar.textContent).toContain('Demo · your meal isn’t saved'),
  )
})
