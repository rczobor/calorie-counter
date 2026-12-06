import {
  createDrawerController,
  Drawer,
  DrawerBackdrop,
  DrawerContent,
} from '@ui-sdk/react/drawer'
import { useEffect, useState, type ReactNode, type RefObject } from 'react'

import { PageDimmedContext } from '@/components/ui/alert-dialog'
import { cn, popupContainer } from '@/lib/utils'

/**
 * React focuses an `autoFocus` field as it mounts, without the attribute the
 * drawer looks for, and the drawer then moves focus to its first control.
 * Marking the field makes the drawer choose it instead.
 */
function keepAutoFocus(sheet: HTMLElement | null) {
  const focused = document.activeElement
  if (focused && sheet?.contains(focused))
    focused.setAttribute('data-autofocus', '')
}

/**
 * A bottom sheet on phones that swipes down to close, and a centred dialog
 * from `md` up. It opens as it mounts and its parent unmounts it in `onClose`.
 * Callers render `DrawerTitle`, `DrawerDescription` and `DrawerClose` inside
 * it, and size the frame with `className`. Like an iOS sheet it has large top
 * corners and a grabber, and in dark mode it sits one level up (`elevated`).
 *
 * The drawer owns the sheet's `translate` and the backdrop's opacity: it
 * slides the sheet in, follows the finger, and fades instead under reduced
 * motion. It lays the sheet out in a full-screen flex column that ends above
 * the on-screen keyboard, so margins place the frame and it may shrink.
 *
 * Touch can swipe from anywhere, and the drawer only starts a swipe once a
 * scrolled body is back at its top. A mouse drags by the grabber alone, so
 * dragging over the body selects text instead.
 */
export function Sheet({
  onClose,
  pending = false,
  confirmClose = false,
  initialFocus,
  anchor = 'center',
  className,
  children,
}: {
  onClose: () => void
  /** Blocks every way of closing, so a save in flight is not abandoned. */
  pending?: boolean
  /**
   * The sheet stays up when dismissed and `onClose` decides, such as by
   * asking to discard unsaved edits first.
   */
  confirmClose?: boolean
  initialFocus?: RefObject<HTMLElement | null>
  /**
   * Where the dialog sits from `md` up. A centred dialog whose content
   * changes height moves its header and close button by half the change;
   * `top` keeps them still, for dialogs whose content grows and shrinks.
   */
  anchor?: 'center' | 'top'
  className?: string
  children: ReactNode
}) {
  // A drawer that mounts open skips its entrance, so open it once mounted.
  const [controller] = useState(createDrawerController)
  useEffect(() => {
    controller.setOpen(true)
  }, [controller])
  return (
    <Drawer
      container={popupContainer}
      controller={controller}
      // The scroll-snap driver, the default on touch screens, pins the sheet
      // to the bottom edge, which the dialog from `md` up cannot use.
      driver="pointer"
      onOpenChange={(open, details) => {
        if (open) return
        // Cancelling lets a released swipe settle back into place.
        if (pending || confirmClose) details.cancel()
        if (!pending) onClose()
      }}
    >
      <DrawerBackdrop className="bg-black/35 dark:bg-black/75" />
      <DrawerContent
        ref={keepAutoFocus}
        initialFocus={initialFocus && (() => initialFocus.current)}
        className={cn(
          'elevated relative flex min-h-0 w-full flex-col rounded-t-3xl bg-background shadow-[0_-8px_40px_-12px_oklch(0_0_0/0.3)] outline-none data-dragging:select-none',
          // Fill the gap below when a swipe overshoots upwards.
          "after:pointer-events-none after:absolute after:inset-x-0 after:top-full after:h-12 after:bg-background after:content-['']",
          'md:mx-auto md:overflow-hidden md:rounded-3xl md:after:hidden',
          // Auto margins take the free space, so they set where it rests.
          anchor === 'top' ? 'md:mt-16 md:mb-auto' : 'md:my-auto',
          className,
        )}
      >
        <div
          aria-hidden="true"
          className="flex shrink-0 cursor-grab justify-center pt-1.5 active:cursor-grabbing md:hidden"
        >
          <div className="h-[5px] w-9 rounded-full bg-muted-foreground/40" />
        </div>
        <div
          className="flex min-h-0 flex-1 flex-col"
          // The drawer cannot limit dragging to touch, so each press that is
          // not a finger marks the body as not draggable. A capture handler
          // runs before the drawer reads the mark for that press.
          onPointerDownCapture={(event) =>
            event.currentTarget.toggleAttribute(
              'data-drawer-no-drag',
              event.pointerType !== 'touch',
            )
          }
        >
          <PageDimmedContext value>{children}</PageDimmedContext>
        </div>
      </DrawerContent>
    </Drawer>
  )
}
