import {
  DrawerClose,
  DrawerDescription,
  DrawerTitle,
} from '@ui-sdk/react/drawer'
import { useBlocker } from '@tanstack/react-router'
import { X } from 'lucide-react'
import { useState, type ReactNode } from 'react'

import { ConfirmDestructiveDialog } from '@/components/page/confirm-destructive-dialog'
import { Sheet } from '@/components/page/sheet'
import { Button } from '@/components/ui/button'
import { useMessages } from '@/i18n/messages'
import { messages } from './editor-dialog.messages'

/**
 * The editors' sheet (see `Sheet`). On phones it has a fixed height, and from
 * `md` up it hangs from the top, so its header stays put while the content
 * changes. The body scrolls on its own, so
 * content can keep a `sticky bottom-0` footer in reach. The body has no bottom
 * padding: a sticky element stops at the padding edge, which would let content
 * show through below the footer. The title is left-aligned in the page title
 * family, so a sheet reads as a page of the same app, with a quiet ghost close
 * beside it.
 */
export function EditorDialog({
  title,
  description,
  onClose,
  children,
  pending = false,
  dirty,
}: {
  title: string
  description?: string
  onClose: () => void
  children: ReactNode
  pending?: boolean
  /**
   * Whether the form holds unsaved edits. Passing it at all guards the
   * editor: closing it with edits asks to discard them, and so does leaving
   * the page. Editors that keep a draft (the meal editor) leave it out.
   */
  dirty?: boolean
}) {
  const t = useMessages(messages)
  const [confirmingDiscard, setConfirmingDiscard] = useState(false)
  return (
    <Sheet
      onClose={() => {
        if (dirty) setConfirmingDiscard(true)
        else onClose()
      }}
      confirmClose={dirty}
      pending={pending}
      // From the top, so the header stays put as panels open and close.
      anchor="top"
      className="h-[88dvh] max-h-[92dvh] md:h-auto md:max-h-[calc(100dvh-5rem)] md:max-w-2xl"
    >
      <div className="flex shrink-0 items-center justify-between gap-2 pt-1 pr-2 pb-2 pl-4 md:pt-3">
        <DrawerTitle className="min-w-0 truncate type-title">
          {title}
        </DrawerTitle>
        <DrawerDescription className="sr-only">
          {description ?? t.description}
        </DrawerDescription>
        <DrawerClose
          disabled={pending}
          render={
            <Button
              variant="ghost"
              size="icon"
              className="text-muted-foreground"
              aria-label={t.close}
            />
          }
        >
          <X />
        </DrawerClose>
      </div>
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-4">
        {children}
      </div>
      {dirty !== undefined ? (
        <>
          <ConfirmDestructiveDialog
            open={confirmingDiscard}
            onOpenChange={setConfirmingDiscard}
            title={t.discardTitle}
            description={t.discardDescription}
            confirmLabel={t.discard}
            onConfirm={() => {
              setConfirmingDiscard(false)
              onClose()
            }}
          />
          <LeaveGuard block={dirty || pending} />
        </>
      ) : null}
    </Sheet>
  )
}

/** Asks before a route change drops unsaved edits or a save in flight. */
function LeaveGuard({ block }: { block: boolean }) {
  const t = useMessages(messages)
  const blocker = useBlocker({
    shouldBlockFn: () => block,
    enableBeforeUnload: block,
    withResolver: true,
  })
  return (
    <ConfirmDestructiveDialog
      open={blocker.status === 'blocked'}
      onOpenChange={(open) => {
        if (!open) blocker.reset?.()
      }}
      title={t.leaveTitle}
      description={t.leaveDescription}
      confirmLabel={t.leavePage}
      onConfirm={() => blocker.proceed?.()}
    />
  )
}
