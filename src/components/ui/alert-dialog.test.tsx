// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { settle } from '@ui-sdk/core/testing'
import { afterEach, expect, it, vi } from 'vitest'

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'

afterEach(cleanup)

it('lets the caller close after confirming while cancel still requests dismissal', () => {
  const onConfirm = vi.fn()
  const onOpenChange = vi.fn()
  render(
    <AlertDialog open onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogTitle>Delete food?</AlertDialogTitle>
        <AlertDialogDescription>
          This action is permanent.
        </AlertDialogDescription>
        <AlertDialogAction onClick={onConfirm}>Delete</AlertDialogAction>
        <AlertDialogCancel>Cancel</AlertDialogCancel>
      </AlertDialogContent>
    </AlertDialog>,
  )

  fireEvent.click(screen.getByRole('button', { name: 'Delete' }))

  expect(onConfirm).toHaveBeenCalledTimes(1)
  expect(onOpenChange).not.toHaveBeenCalled()
  expect(screen.getByRole('alertdialog')).toBeTruthy()

  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))

  expect(onOpenChange).toHaveBeenCalledWith(false, expect.anything())
})

it('dims the page and ignores a press outside, while Escape still asks to close', async () => {
  const onOpenChange = vi.fn()
  render(
    <AlertDialog open onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogTitle>Delete food?</AlertDialogTitle>
        <AlertDialogCancel>Cancel</AlertDialogCancel>
      </AlertDialogContent>
    </AlertDialog>,
  )
  const dialog = screen.getByRole('alertdialog')
  const backdrop = dialog.previousElementSibling
  if (!backdrop) throw new Error('The alert rendered without its backdrop')
  expect(backdrop.getAttribute('data-slot')).toBe('alert-dialog-backdrop')

  // The press that closes a plain dialog: pointer down and up outside it.
  fireEvent.pointerDown(backdrop)
  fireEvent.pointerUp(backdrop)
  await act(settle)

  expect(onOpenChange).not.toHaveBeenCalled()

  fireEvent.keyDown(dialog, { key: 'Escape' })

  expect(onOpenChange).toHaveBeenCalledWith(
    false,
    expect.objectContaining({ reason: 'escape-key' }),
  )
})
