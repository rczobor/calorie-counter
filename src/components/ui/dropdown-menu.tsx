import type { ComponentProps, ReactNode } from 'react'
import {
  Menu,
  MenuCheckboxItem,
  MenuContent,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuItemIndicator,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
  MenuSub,
  MenuSubTrigger,
  MenuTrigger,
} from '@ui-sdk/react/menu'
import { ChevronRightIcon, CheckIcon } from 'lucide-react'

import { cn, popupContainer } from '@/lib/utils'

type StringClass<T> = Omit<T, 'className'> & { className?: string }
/** For parts that add an icon beside their children, which rules out a children function. */
type WithIcon<T> = StringClass<Omit<T, 'children'>> & { children?: ReactNode }

function DropdownMenuContent({
  align = 'start',
  alignOffset = 0,
  side = 'bottom',
  sideOffset = 4,
  className,
  ...props
}: StringClass<ComponentProps<typeof MenuContent>>) {
  return (
    <MenuContent
      container={popupContainer}
      align={align}
      alignOffset={alignOffset}
      side={side}
      sideOffset={sideOffset}
      className={cn(
        'elevated max-h-(--available-height) w-(--anchor-width) min-w-52 origin-(--transform-origin) overflow-x-hidden overflow-y-auto rounded-2xl bg-popover p-1.5 text-popover-foreground shadow-[0_12px_40px_-8px_oklch(0_0_0/0.25),0_2px_6px_-1px_oklch(0_0_0/0.1)] ring-1 ring-foreground/10 duration-100 outline-none data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:overflow-hidden data-closed:fade-out-0 data-closed:zoom-out-95',
        className,
      )}
      {...props}
    />
  )
}

function DropdownMenuLabel({
  className,
  inset,
  ...props
}: StringClass<ComponentProps<typeof MenuGroupLabel>> & {
  inset?: boolean
}) {
  return (
    <MenuGroupLabel
      data-inset={inset}
      className={cn(
        'px-3 py-1.5 text-xs text-muted-foreground data-inset:pl-9',
        className,
      )}
      {...props}
    />
  )
}

function DropdownMenuItem({
  className,
  inset,
  variant = 'default',
  onClick,
  ...props
}: StringClass<
  Omit<ComponentProps<typeof MenuItem>, 'onClick' | 'onSelect'>
> & {
  inset?: boolean
  variant?: 'default' | 'destructive'
  /** Runs when the item is chosen, by pointer or keyboard; the menu closes. */
  onClick?: (event: Event) => void
}) {
  return (
    <MenuItem
      data-inset={inset}
      data-variant={variant}
      className={cn(
        "group/dropdown-menu-item relative flex min-h-11 cursor-default items-center gap-2.5 rounded-md px-3 py-2 text-base outline-hidden select-none not-data-[variant=destructive]:data-highlighted:**:text-accent-foreground data-disabled:pointer-events-none data-disabled:opacity-50 data-highlighted:bg-accent data-highlighted:text-accent-foreground data-inset:pl-9 data-[variant=destructive]:text-destructive data-[variant=destructive]:data-highlighted:bg-destructive/10 data-[variant=destructive]:data-highlighted:text-destructive md:min-h-10 md:text-sm dark:data-[variant=destructive]:data-highlighted:bg-destructive/20 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-[1.125rem] data-[variant=destructive]:*:[svg]:text-destructive",
        className,
      )}
      // A keyboard choice fires no click, so the handler rides on onSelect.
      // Its result is dropped: a promise returned to onSelect would hold the
      // menu open, pending, until it settles.
      onSelect={
        onClick &&
        ((event) => {
          onClick(event)
        })
      }
      {...props}
    />
  )
}

function DropdownMenuSubTrigger({
  className,
  inset,
  children,
  ...props
}: WithIcon<ComponentProps<typeof MenuSubTrigger>> & {
  inset?: boolean
}) {
  return (
    <MenuSubTrigger
      data-inset={inset}
      className={cn(
        "flex min-h-11 cursor-default items-center gap-2.5 rounded-md px-3 py-2 text-base outline-hidden select-none data-highlighted:bg-accent data-highlighted:text-accent-foreground data-highlighted:**:text-accent-foreground data-inset:pl-9 data-open:bg-accent data-open:text-accent-foreground md:min-h-10 md:text-sm [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-3.5",
        className,
      )}
      {...props}
    >
      {children}
      <ChevronRightIcon className="ml-auto" />
    </MenuSubTrigger>
  )
}

function DropdownMenuSubContent({
  align = 'start',
  alignOffset = -3,
  side = 'right',
  sideOffset = 0,
  className,
  ...props
}: ComponentProps<typeof DropdownMenuContent>) {
  return (
    <DropdownMenuContent
      className={cn(
        'w-auto min-w-44 rounded-2xl bg-popover p-1.5 text-popover-foreground shadow-[0_12px_40px_-8px_oklch(0_0_0/0.25),0_2px_6px_-1px_oklch(0_0_0/0.1)] ring-1 ring-foreground/10 duration-100 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95',
        className,
      )}
      align={align}
      alignOffset={alignOffset}
      side={side}
      sideOffset={sideOffset}
      {...props}
    />
  )
}

const CHECKABLE_ITEM_CLASS =
  "relative flex min-h-11 cursor-default items-center gap-2.5 rounded-md py-2 pr-9 pl-3 text-base outline-hidden select-none data-disabled:pointer-events-none data-disabled:opacity-50 data-highlighted:bg-accent data-highlighted:text-accent-foreground data-highlighted:**:text-accent-foreground data-inset:pl-9 md:min-h-10 md:text-sm [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-3.5"

/** The check at the trailing edge of a checkbox or radio item, shown while it is on. */
function CheckedIndicator() {
  return (
    <MenuItemIndicator className="pointer-events-none absolute right-3 flex items-center justify-center text-foreground">
      <CheckIcon />
    </MenuItemIndicator>
  )
}

function DropdownMenuCheckboxItem({
  className,
  children,
  inset,
  ...props
}: WithIcon<ComponentProps<typeof MenuCheckboxItem>> & {
  inset?: boolean
}) {
  return (
    <MenuCheckboxItem
      data-inset={inset}
      className={cn(CHECKABLE_ITEM_CLASS, className)}
      {...props}
    >
      <CheckedIndicator />
      {children}
    </MenuCheckboxItem>
  )
}

function DropdownMenuRadioItem({
  className,
  children,
  inset,
  ...props
}: WithIcon<ComponentProps<typeof MenuRadioItem>> & {
  inset?: boolean
}) {
  return (
    <MenuRadioItem
      data-inset={inset}
      className={cn(CHECKABLE_ITEM_CLASS, className)}
      {...props}
    >
      <CheckedIndicator />
      {children}
    </MenuRadioItem>
  )
}

function DropdownMenuSeparator({
  className,
  ...props
}: StringClass<ComponentProps<typeof MenuSeparator>>) {
  return (
    <MenuSeparator
      className={cn('-mx-1.5 my-1.5 h-px bg-border', className)}
      {...props}
    />
  )
}

function DropdownMenuShortcut({ className, ...props }: ComponentProps<'span'>) {
  return (
    <span
      data-slot="dropdown-menu-shortcut"
      className={cn(
        'ml-auto text-[0.625rem] tracking-widest text-muted-foreground group-data-highlighted/dropdown-menu-item:text-accent-foreground',
        className,
      )}
      {...props}
    />
  )
}

export {
  Menu as DropdownMenu,
  MenuTrigger as DropdownMenuTrigger,
  DropdownMenuContent,
  MenuGroup as DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuItem,
  DropdownMenuCheckboxItem,
  MenuRadioGroup as DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  MenuSub as DropdownMenuSub,
  DropdownMenuSubTrigger,
  DropdownMenuSubContent,
}
