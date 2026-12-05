// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { Calendar } from '@/components/ui/calendar'
import { DatePicker } from '@/components/ui/date-picker'
import { applySavedLocale } from '@/i18n/locale'

beforeEach(() => applySavedLocale('hu'))
afterEach(() => {
  cleanup()
  applySavedLocale(null)
})

it('shows the picked date in Hungarian', () => {
  // A past year, so the trigger always includes it.
  render(<DatePicker value="2025-12-26" onChange={() => undefined} />)

  const trigger = screen.getByRole('button', { name: 'Válassz dátumot' })
  expect(trigger.textContent).toBe('2025. dec. 26., péntek')
})

it('closes once a day is picked', async () => {
  const onChange = vi.fn()
  render(<DatePicker value="2025-12-26" onChange={onChange} />)

  fireEvent.click(screen.getByRole('button', { name: 'Válassz dátumot' }))
  const grid = await screen.findByRole('grid')
  fireEvent.click(within(grid).getByRole('button', { name: /december 24/ }))

  expect(onChange).toHaveBeenCalledWith('2025-12-24')
  await waitFor(() => expect(screen.queryByRole('grid')).toBeNull())
})

// The picker loads the calendar lazily; rendering it directly keeps this
// independent of how long that import takes.
it('starts the Hungarian calendar on Monday', () => {
  render(<Calendar mode="single" />)

  // DayPicker hides the weekday row from assistive technology.
  const weekdays = screen.getAllByRole('columnheader', { hidden: true })
  expect(weekdays[0].getAttribute('aria-label')).toBe('hétfő')
})
