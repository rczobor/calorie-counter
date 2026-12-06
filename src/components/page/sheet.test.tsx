// @vitest-environment jsdom
import '@/testing/resize-observer'
import { settle } from '@ui-sdk/core/testing'
import { DrawerClose, DrawerTitle } from '@ui-sdk/react/drawer'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { Sheet } from '@/components/page/sheet'
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'

// jsdom has no layout, so without this the drawer finds nothing to focus.
beforeEach(() => {
  Element.prototype.checkVisibility = () => true
})
afterEach(() => {
  cleanup()
  Reflect.deleteProperty(Element.prototype, 'checkVisibility')
})

function renderSheet(
  props: { pending?: boolean; confirmClose?: boolean } = {},
  children?: ReactNode,
) {
  const onClose = vi.fn()
  render(
    <Sheet onClose={onClose} {...props}>
      <DrawerTitle>Log meal</DrawerTitle>
      <DrawerClose>Close</DrawerClose>
      {children}
    </Sheet>,
  )
  return onClose
}

const pressEscape = () =>
  fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })

it('closes on dismissal', async () => {
  const onClose = renderSheet()
  await screen.findByRole('dialog')

  pressEscape()

  expect(onClose).toHaveBeenCalledTimes(1)
})

it('stays open while a save is pending', async () => {
  const onClose = renderSheet({ pending: true })
  await screen.findByRole('dialog')

  pressEscape()
  fireEvent.click(screen.getByRole('button', { name: 'Close' }))

  expect(onClose).not.toHaveBeenCalled()
  expect(screen.getByRole('dialog')).toBeTruthy()
})

it('stays open and asks when closing needs confirming', async () => {
  const onClose = renderSheet({ confirmClose: true })
  await screen.findByRole('dialog')

  pressEscape()
  fireEvent.click(screen.getByRole('button', { name: 'Close' }))

  expect(onClose).toHaveBeenCalledTimes(2)
  expect(screen.getByRole('dialog')).toBeTruthy()
})

it('lets an alert opened from inside it skip its own backdrop', async () => {
  renderSheet(
    {},
    <AlertDialog open>
      <AlertDialogContent>
        <AlertDialogTitle>Discard changes?</AlertDialogTitle>
      </AlertDialogContent>
    </AlertDialog>,
  )

  await screen.findByRole('alertdialog')
  expect(
    document.querySelector('[data-slot="alert-dialog-backdrop"]'),
  ).toBeNull()
})

it('moves focus to its first control', async () => {
  renderSheet({}, <input aria-label="Search foods" />)
  await act(settle)

  expect(document.activeElement).toBe(
    screen.getByRole('button', { name: 'Close' }),
  )
})

it('leaves focus on a field that took it while mounting', async () => {
  renderSheet({}, <input aria-label="Search foods" autoFocus />)
  await act(settle)

  expect(document.activeElement).toBe(screen.getByLabelText('Search foods'))
})
