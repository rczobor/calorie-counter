import { Trash2 } from 'lucide-react'
import type { ReactNode } from 'react'

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { useMessages } from '@/i18n/messages'
import { messages } from './confirm-destructive-dialog.messages'

type ConfirmDestructiveDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  onConfirm: () => void
  /** Phrasing content only: the description renders as a paragraph. */
  description?: ReactNode
  title?: string
  confirmLabel?: ReactNode
  disabled?: boolean
  /**
   * `destructive` (the default) is for deleting or discarding: red, with a
   * trash icon. Anything else asked for confirmation, such as turning a
   * setting on or changing a role, is `default`, with its own title and label.
   */
  tone?: 'destructive' | 'default'
}

export function ConfirmDestructiveDialog({
  open,
  onOpenChange,
  onConfirm,
  description,
  title,
  confirmLabel,
  disabled = false,
  tone = 'destructive',
}: ConfirmDestructiveDialogProps) {
  const t = useMessages(messages)
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent size="sm">
        <AlertDialogHeader>
          <AlertDialogTitle>{title ?? t.title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{t.cancel}</AlertDialogCancel>
          <AlertDialogAction
            className="gap-2"
            variant={tone}
            disabled={disabled}
            onClick={onConfirm}
          >
            {tone === 'destructive' ? <Trash2 className="h-4 w-4" /> : null}
            {confirmLabel ?? t.confirm}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
