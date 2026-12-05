// @vitest-environment jsdom
import { renderHook } from '@testing-library/react'
import { expect, it } from 'vitest'

import { useUnsavedChanges } from '@/hooks/use-unsaved-changes'

it('compares a form with how it opened, starting again on each opening', () => {
  type Props = { signature: string; opened: string | null }
  const { result, rerender } = renderHook<boolean, Props>(
    ({ signature, opened }) => useUnsavedChanges(signature, opened),
    { initialProps: { signature: '', opened: null } },
  )
  expect(result.current).toBe(false)

  // Opening fills the fields in the same render: that is the start.
  rerender({ signature: 'Oats', opened: 'ingredient:1' })
  expect(result.current).toBe(false)
  rerender({ signature: 'Rolled oats', opened: 'ingredient:1' })
  expect(result.current).toBe(true)
  rerender({ signature: 'Oats', opened: 'ingredient:1' })
  expect(result.current).toBe(false)

  rerender({ signature: '', opened: null })
  expect(result.current).toBe(false)
  rerender({ signature: 'Rice', opened: 'ingredient:2' })
  expect(result.current).toBe(false)
})
