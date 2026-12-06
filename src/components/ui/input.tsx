import type { ComponentProps } from 'react'
import { Input as InputPrimitive } from '@ui-sdk/react/input'

import { cn } from '@/lib/utils'

// Fields share the capsules' fill on the page (a step above any cell in
// dark), lift translucently in sheets, and keep the stronger field border,
// which alone marks a place to type. Number
// fields hide the browser spinner: it crowded the value and its unit.
function Input({
  className,
  type,
  value,
  ...props
}: Omit<ComponentProps<typeof InputPrimitive>, 'className' | 'value'> & {
  className?: string
  value?: string | number
}) {
  return (
    <InputPrimitive
      type={type}
      // A number field takes its number as it is: React keeps the typed text
      // ("1.0") only while the value is a number equal to it, and rewrites it
      // to match a string. ui-sdk types the value as a string but hands it to
      // the element untouched.
      value={value as string | undefined}
      className={cn(
        'h-11 w-full min-w-0 rounded-full border border-input bg-field px-4 py-1 text-base tabular-nums [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none transition-[border-color,box-shadow] outline-none file:inline-flex file:h-7 file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/25 disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 md:text-sm',
        className,
      )}
      {...props}
    />
  )
}

export { Input }
