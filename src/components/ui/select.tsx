import type { ComponentProps, ReactNode } from 'react'
import {
  Select as SelectPrimitive,
  SelectContent as SelectContentPrimitive,
  SelectGroup as SelectGroupPrimitive,
  SelectGroupLabel,
  SelectItem as SelectItemPrimitive,
  SelectItemIndicator,
  SelectList,
  SelectScrollDownArrow,
  SelectScrollUpArrow,
  SelectSeparator as SelectSeparatorPrimitive,
  SelectTrigger as SelectTriggerPrimitive,
  SelectValue as SelectValuePrimitive,
  type SelectSharedOptions,
} from '@ui-sdk/react/select'

import { chipClass } from '@/components/ui/button'
import { cn, popupContainer } from '@/lib/utils'
import { CheckIcon, ChevronDownIcon, ChevronUpIcon } from 'lucide-react'

type StringClass<T> = Omit<T, 'className'> & { className?: string }
// For parts that wrap their children in markup of ours, so the children
// cannot be a function of the part's state.
type PlainChildren<T> = Omit<T, 'children'> & { children?: ReactNode }

export type SelectOption<Value extends string = string> = {
  value: Value
  label: string
  /** A status capsule after the label in the open list. */
  badge?: ReactNode
  /** The same status as quiet text in the closed trigger, beside the label. */
  hint?: string
  disabled?: boolean
}

type SelectProps<Value extends string = string> = {
  options: SelectOption<Value>[]
  value?: Value | null
  onValueChange?: (value: Value | null) => void
  placeholder?: string
  ariaLabel?: string
  className?: string
  size?: 'sm' | 'default'
  /** `chip`: a prefilled choice shown as an outline capsule, like the buttons beside it. */
  variant?: 'field' | 'chip'
  /** A leading glyph that says what the choice is, such as a person icon. */
  icon?: ReactNode
} & Omit<SelectSharedOptions<Value>, 'items' | 'placeholder'>

function Select<Value extends string = string>({
  options,
  value = null,
  onValueChange,
  placeholder,
  ariaLabel,
  className,
  size = 'default',
  variant = 'field',
  icon,
  ...rootProps
}: SelectProps<Value>) {
  const hasEmptyOption = options.some((option) => option.value === '')
  const normalizedValue = value === '' && !hasEmptyOption ? null : value
  // An empty value reads as the placeholder even when an option carries it
  // ("No group"), so a field left empty says what it is for.
  const showsPlaceholder = value === '' && placeholder !== undefined

  return (
    <SelectPrimitive<Value>
      items={options}
      value={normalizedValue}
      onValueChange={(nextValue) => onValueChange?.(nextValue)}
      placeholder={placeholder}
      {...rootProps}
    >
      <SelectTrigger
        className={cn(
          variant === 'chip' && SELECT_CHIP_CLASS,
          // Muted like a placeholder: an empty value is no choice yet, with
          // or without an option that carries it.
          value === '' && 'text-muted-foreground',
          className,
        )}
        size={size}
        aria-label={ariaLabel ?? placeholder}
      >
        {icon}
        <SelectValue>
          {showsPlaceholder
            ? placeholder
            : options.some((option) => option.hint)
              ? (selected) => {
                  const option = options.find(
                    (candidate) => candidate.value === selected.value,
                  )
                  if (!option) return placeholder
                  return (
                    <span className="flex min-w-0 items-center gap-1.5">
                      <span className="truncate">{option.label}</span>
                      {option.hint ? (
                        <span className="shrink-0 text-muted-foreground">
                          · {option.hint}
                        </span>
                      ) : null}
                    </span>
                  )
                }
              : undefined}
        </SelectValue>
      </SelectTrigger>
      {/* A chip's list opens below it, from its start edge, at least as
          wide as a phone menu so it covers what it overlaps rather than
          leaving half-words beside it. A field lays the selected item over
          the trigger for mouse input, which would leave a chip's leading
          icon peeking out beside the list; touch always opens below. */}
      <SelectContent
        alignItemWithTrigger={variant !== 'chip'}
        align={variant === 'chip' ? 'start' : 'center'}
        className={variant === 'chip' ? 'min-w-60' : undefined}
      >
        <SelectGroup>
          {options.map((option, index) => (
            <SelectItem
              key={`${index}-${String(option.value)}`}
              value={option.value}
              disabled={option.disabled}
            >
              {option.label}
              {option.badge}
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </SelectPrimitive>
  )
}

// The chip token the date and person pickers share, so they draw one edge,
// size and fill. The trigger's own height wins by specificity, hence the
// data-size override.
const SELECT_CHIP_CLASS = cn(chipClass, 'data-[size=default]:h-10')

function SelectGroup({
  className,
  ...props
}: StringClass<ComponentProps<typeof SelectGroupPrimitive>>) {
  return (
    <SelectGroupPrimitive
      className={cn('scroll-my-1 p-1', className)}
      {...props}
    />
  )
}

function SelectValue({
  className,
  ...props
}: StringClass<ComponentProps<typeof SelectValuePrimitive>>) {
  return (
    <SelectValuePrimitive
      className={cn('flex flex-1 text-left', className)}
      {...props}
    />
  )
}

function SelectTrigger({
  className,
  size = 'default',
  children,
  ...props
}: PlainChildren<StringClass<ComponentProps<typeof SelectTriggerPrimitive>>> & {
  size?: 'sm' | 'default'
}) {
  return (
    <SelectTriggerPrimitive
      data-size={size}
      className={cn(
        "group/select-trigger flex w-fit items-center justify-between gap-1.5 rounded-full border border-input bg-field py-2 pr-3.5 pl-4 text-base whitespace-nowrap transition-[border-color,box-shadow,background-color] outline-none hover:bg-accent focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/25 disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 data-placeholder:text-muted-foreground data-[size=default]:h-11 data-[size=sm]:h-10 data-[size=sm]:text-sm md:text-sm *:data-[slot=select-value]:line-clamp-1 *:data-[slot=select-value]:flex *:data-[slot=select-value]:items-center *:data-[slot=select-value]:gap-1.5 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
        className,
      )}
      {...props}
    >
      {children}
      {/* Turns while open, as a disclosure's chevron does. */}
      <ChevronDownIcon
        aria-hidden="true"
        className="text-muted-foreground size-4 pointer-events-none transition-transform group-data-open/select-trigger:rotate-180 motion-reduce:transition-none"
      />
    </SelectTriggerPrimitive>
  )
}

function SelectContent({
  className,
  children,
  side = 'bottom',
  sideOffset = 4,
  align = 'center',
  alignOffset = 0,
  alignItemWithTrigger = true,
  ...props
}: PlainChildren<StringClass<ComponentProps<typeof SelectContentPrimitive>>>) {
  return (
    <SelectContentPrimitive
      container={popupContainer}
      side={side}
      sideOffset={sideOffset}
      align={align}
      alignOffset={alignOffset}
      alignItemWithTrigger={alignItemWithTrigger}
      data-align-trigger={alignItemWithTrigger}
      // The list scrolls inside, so the scroll arrows stay pinned to this
      // box's edges. Tailwind's reset already clears the border and padding
      // a browser gives a popover.
      className={cn(
        'elevated flex max-h-(--available-height) min-w-44 w-(--anchor-width) origin-(--transform-origin) flex-col overflow-hidden rounded-2xl bg-popover text-popover-foreground shadow-[0_12px_40px_-8px_oklch(0_0_0/0.25),0_2px_6px_-1px_oklch(0_0_0/0.1)] ring-1 ring-foreground/10 outline-hidden duration-100 data-[align-trigger=true]:animate-none data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95',
        className,
      )}
      {...props}
    >
      <SelectScrollUpButton />
      <SelectList className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain outline-hidden">
        {children}
      </SelectList>
      <SelectScrollDownButton />
    </SelectContentPrimitive>
  )
}

/** A group's heading. ui-sdk's own `SelectLabel` names the whole select instead. */
function SelectLabel({
  className,
  ...props
}: StringClass<ComponentProps<typeof SelectGroupLabel>>) {
  return (
    <SelectGroupLabel
      className={cn('px-3 py-2 text-xs text-muted-foreground', className)}
      {...props}
    />
  )
}

function SelectItem<Value = string>({
  className,
  children,
  ...props
}: PlainChildren<
  StringClass<ComponentProps<typeof SelectItemPrimitive<Value>>>
>) {
  return (
    <SelectItemPrimitive
      className={cn(
        "data-highlighted:bg-accent data-highlighted:text-accent-foreground relative flex min-h-11 w-full cursor-default items-center gap-2.5 rounded-md py-2 pr-9 pl-3 text-base outline-hidden select-none data-disabled:pointer-events-none data-disabled:opacity-50 md:min-h-10 md:text-sm [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-[1.125rem] *:[span]:last:flex *:[span]:last:items-center *:[span]:last:gap-2",
        className,
      )}
      {...props}
    >
      <span className="flex flex-1 gap-2 shrink-0 whitespace-nowrap">
        {children}
      </span>
      <SelectItemIndicator className="pointer-events-none absolute right-3 flex size-4 items-center justify-center text-foreground">
        <CheckIcon className="pointer-events-none" />
      </SelectItemIndicator>
    </SelectItemPrimitive>
  )
}

function SelectSeparator({
  className,
  ...props
}: StringClass<ComponentProps<typeof SelectSeparatorPrimitive>>) {
  return (
    <SelectSeparatorPrimitive
      className={cn('pointer-events-none -mx-1 my-1 h-px bg-border', className)}
      {...props}
    />
  )
}

// Resting a mouse on one scrolls the list; it hides itself while the list
// cannot scroll further that way. A finger scrolls the list directly, so
// touch screens never show them.
const SCROLL_ARROW_CLASS =
  "absolute inset-x-0 z-10 flex cursor-default items-center justify-center bg-popover py-1 pointer-coarse:hidden [&_svg:not([class*='size-'])]:size-4"

function SelectScrollUpButton({
  className,
  ...props
}: StringClass<ComponentProps<typeof SelectScrollUpArrow>>) {
  return (
    <SelectScrollUpArrow
      className={cn(SCROLL_ARROW_CLASS, 'top-0', className)}
      {...props}
    >
      <ChevronUpIcon />
    </SelectScrollUpArrow>
  )
}

function SelectScrollDownButton({
  className,
  ...props
}: StringClass<ComponentProps<typeof SelectScrollDownArrow>>) {
  return (
    <SelectScrollDownArrow
      className={cn(SCROLL_ARROW_CLASS, 'bottom-0', className)}
      {...props}
    >
      <ChevronDownIcon />
    </SelectScrollDownArrow>
  )
}

export {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectScrollDownButton,
  SelectScrollUpButton,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
}
