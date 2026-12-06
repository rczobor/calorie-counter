// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { settle } from '@ui-sdk/core/testing'
import { afterEach, expect, it, vi } from 'vitest'

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'

afterEach(cleanup)

it.each([
  ['a click', (item: HTMLElement) => fireEvent.click(item)],
  ['Enter', (item: HTMLElement) => fireEvent.keyDown(item, { key: 'Enter' })],
])(
  'runs the item and closes at once on %s, without waiting for its work',
  async (_, choose) => {
    const onClick = vi.fn(() => new Promise<void>(() => {}))
    render(
      <DropdownMenu>
        <DropdownMenuTrigger>More</DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem onClick={onClick}>Delete</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>,
    )
    fireEvent.click(screen.getByRole('button', { name: 'More' }))

    choose(await screen.findByRole('menuitem', { name: 'Delete' }))
    await act(settle)

    expect(onClick).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('menu')).toBeNull()
  },
)
