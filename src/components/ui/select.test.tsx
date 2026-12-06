import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { Select } from './select'

afterEach(cleanup)

const FRUIT = [
  { value: 'apple', label: 'Apple', hint: 'ripe' },
  { value: 'pear', label: 'Pear', disabled: true },
]

describe('select', () => {
  it('treats an empty-valued option as a choice, not as nothing selected', async () => {
    const onValueChange = vi.fn()
    render(
      <Select
        ariaLabel="Group"
        value=""
        options={[{ value: '', label: 'No group' }, ...FRUIT]}
        onValueChange={onValueChange}
      />,
    )
    const trigger = screen.getByRole('combobox', { name: 'Group' })
    expect(trigger.textContent).toBe('No group')

    fireEvent.click(trigger)
    fireEvent.click(await screen.findByRole('option', { name: 'Apple' }))
    expect(onValueChange).toHaveBeenLastCalledWith('apple')
  })

  it('shows the placeholder over the label of an empty-valued option', async () => {
    render(
      <Select
        ariaLabel="Group"
        placeholder="Group (optional)"
        value=""
        options={[{ value: '', label: 'No group' }, ...FRUIT]}
      />,
    )
    const trigger = screen.getByRole('combobox', { name: 'Group' })
    expect(trigger.textContent).toBe('Group (optional)')

    fireEvent.click(trigger)
    expect(await screen.findByRole('option', { name: 'No group' })).toBeTruthy()
  })

  it('shows the placeholder for an empty value no option carries', () => {
    render(<Select placeholder="Pick a fruit" value="" options={FRUIT} />)
    const trigger = screen.getByRole('combobox', { name: 'Pick a fruit' })
    expect(trigger.textContent).toBe('Pick a fruit')
    expect(trigger.hasAttribute('data-placeholder')).toBe(true)
  })

  it('shows the chosen option’s hint in the trigger and skips disabled options', async () => {
    const onValueChange = vi.fn()
    render(
      <Select
        ariaLabel="Fruit"
        value="apple"
        options={FRUIT}
        onValueChange={onValueChange}
      />,
    )
    const trigger = screen.getByRole('combobox', { name: 'Fruit' })
    expect(trigger.textContent).toBe('Apple· ripe')

    fireEvent.click(trigger)
    const pear = await screen.findByRole('option', { name: 'Pear' })
    expect(pear.getAttribute('aria-disabled')).toBe('true')
    fireEvent.click(pear)
    expect(onValueChange).not.toHaveBeenCalled()
  })
})
