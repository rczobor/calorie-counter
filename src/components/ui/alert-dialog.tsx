import { createContext, useContext, type ComponentProps } from 'react'
import {
  AlertDialog as AlertDialogPrimitive,
  AlertDialogBackdrop,
  AlertDialogClose,
  AlertDialogContent as AlertDialogContentPrimitive,
  AlertDialogDescription as AlertDialogDescriptionPrimitive,
  AlertDialogTitle as AlertDialogTitlePrimitive,
  AlertDialogTrigger,
} from '@ui-sdk/react/alert-dialog'

import { cn, popupContainer } from '@/lib/utils'
import { Button } from '@/components/ui/button'

type StringClass<T> = Omit<T, 'className'> & { className?: string }

/**
 * True inside a surface that already dims the page, such as a sheet. An alert
 * opened from there adds no second dim, so the surface stays readable behind
 * it. ui-sdk nests a dialog only under the one that holds its trigger, and
 * these alerts open from state.
 */
const PageDimmedContext = createContext(false)

function AlertDialog(props: ComponentProps<typeof AlertDialogPrimitive>) {
  return <AlertDialogPrimitive container={popupContainer} {...props} />
}

function AlertDialogOverlay({
  className,
  ...props
}: StringClass<ComponentProps<typeof AlertDialogBackdrop>>) {
  return (
    <AlertDialogBackdrop
      className={cn(
        'fixed inset-0 bg-black/40 duration-100 dark:bg-black/75 data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0',
        className,
      )}
      {...props}
    />
  )
}

function AlertDialogContent({
  className,
  size = 'default',
  ...props
}: StringClass<ComponentProps<typeof AlertDialogContentPrimitive>> & {
  size?: 'default' | 'sm'
}) {
  const pageDimmed = useContext(PageDimmedContext)
  return (
    <>
      {pageDimmed ? null : <AlertDialogOverlay />}
      <AlertDialogContentPrimitive
        data-size={size}
        className={cn(
          'elevated group/alert-dialog-content fixed top-1/2 left-1/2 grid w-[calc(100%-3rem)] -translate-x-1/2 -translate-y-1/2 gap-4 rounded-2xl bg-popover p-5 text-popover-foreground shadow-[0_20px_60px_-12px_oklch(0_0_0/0.35)] duration-100 outline-none data-[size=default]:max-w-sm data-[size=sm]:max-w-[18.5rem] data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95',
          className,
        )}
        {...props}
      />
    </>
  )
}

function AlertDialogHeader({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      data-slot="alert-dialog-header"
      className={cn(
        'grid grid-rows-[auto_1fr] place-items-center gap-1 text-center has-data-[slot=alert-dialog-media]:grid-rows-[auto_auto_1fr] has-data-[slot=alert-dialog-media]:gap-x-4 sm:group-data-[size=default]/alert-dialog-content:place-items-start sm:group-data-[size=default]/alert-dialog-content:text-left sm:group-data-[size=default]/alert-dialog-content:has-data-[slot=alert-dialog-media]:grid-rows-[auto_1fr]',
        className,
      )}
      {...props}
    />
  )
}

// Small alerts put both actions on one row and stack them when the labels
// don't fit (a 320px phone), so the buttons never widen the alert's grid.
function AlertDialogFooter({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      data-slot="alert-dialog-footer"
      className={cn(
        'flex flex-col-reverse gap-2 group-data-[size=sm]/alert-dialog-content:flex-row group-data-[size=sm]/alert-dialog-content:flex-wrap group-data-[size=sm]/alert-dialog-content:*:flex-auto sm:flex-row sm:justify-end',
        className,
      )}
      {...props}
    />
  )
}

function AlertDialogMedia({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      data-slot="alert-dialog-media"
      className={cn(
        "mb-2 inline-flex size-8 items-center justify-center rounded-md bg-muted sm:group-data-[size=default]/alert-dialog-content:row-span-2 *:[svg:not([class*='size-'])]:size-4",
        className,
      )}
      {...props}
    />
  )
}

function AlertDialogTitle({
  className,
  ...props
}: StringClass<ComponentProps<typeof AlertDialogTitlePrimitive>>) {
  return (
    <AlertDialogTitlePrimitive
      className={cn(
        'type-headline sm:group-data-[size=default]/alert-dialog-content:group-has-data-[slot=alert-dialog-media]/alert-dialog-content:col-start-2',
        className,
      )}
      {...props}
    />
  )
}

function AlertDialogDescription({
  className,
  ...props
}: StringClass<ComponentProps<typeof AlertDialogDescriptionPrimitive>>) {
  return (
    <AlertDialogDescriptionPrimitive
      className={cn(
        'type-subhead text-balance text-muted-foreground md:text-pretty *:[a]:underline *:[a]:underline-offset-3 *:[a]:hover:text-foreground',
        className,
      )}
      {...props}
    />
  )
}

/**
 * The confirming answer. A plain button, not a Close part: the caller closes
 * the alert once its own work is done.
 */
function AlertDialogAction(props: ComponentProps<typeof Button>) {
  return <Button {...props} />
}

/** Closes the alert. It takes the opening focus, so put it before the action. */
function AlertDialogCancel({
  className,
  variant = 'outline',
  size = 'default',
  ...props
}: StringClass<ComponentProps<typeof AlertDialogClose>> &
  Pick<ComponentProps<typeof Button>, 'variant' | 'size'>) {
  return (
    <AlertDialogClose
      render={<Button variant={variant} size={size} className={className} />}
      {...props}
    />
  )
}

export {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogMedia,
  AlertDialogOverlay,
  AlertDialogTitle,
  AlertDialogTrigger,
  PageDimmedContext,
}
