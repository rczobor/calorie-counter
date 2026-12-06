// @vitest-environment jsdom
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from '@ui-sdk/react/field'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, expect, it } from 'vitest'

import { Input } from '@/components/ui/input'

afterEach(cleanup)

it('inherits its accessible label, description, and validation from a ui-sdk field', () => {
  render(
    <Field name="food" invalid>
      <FieldLabel>Food name</FieldLabel>
      <Input />
      <FieldDescription>Enter the food you ate.</FieldDescription>
      <FieldError>Food name is required.</FieldError>
    </Field>,
  )

  const input = screen.getByRole('textbox', { name: 'Food name' })
  const description = screen.getByText('Enter the food you ate.')
  const error = screen.getByText('Food name is required.')

  expect(input.getAttribute('name')).toBe('food')
  expect(input.getAttribute('aria-invalid')).toBe('true')
  expect(input.getAttribute('aria-describedby')?.split(' ')).toEqual(
    expect.arrayContaining([description.id, error.id]),
  )
})

it('keeps the typed text of a number field whose value is a number', () => {
  function Amount() {
    const [amount, setAmount] = useState(1)
    return (
      <Input
        aria-label="Amount"
        type="number"
        value={amount}
        onChange={(event) => setAmount(Number(event.target.value))}
      />
    )
  }
  render(<Amount />)

  const input = screen.getByRole('spinbutton', { name: 'Amount' })
  // On the way to 1.05; a string value would rewrite this to "1".
  fireEvent.change(input, { target: { value: '1.0' } })

  expect(input).toHaveProperty('value', '1.0')
})
