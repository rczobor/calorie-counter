import { useCallback, useRef, useState } from 'react'
import { toast, type ExternalToast } from 'sonner'

import { useLocale } from '@/i18n/locale'
import { toErrorMessage } from '@/lib/nutrition'

/** How the dialog names a confirmation that isn't a deletion. */
export type ConfirmationCopy = {
  title?: string
  confirmLabel?: string
  tone?: 'destructive' | 'default'
}

export type PendingConfirmation = ConfirmationCopy & {
  message: string
  successText: string
  action: () => Promise<unknown>
}

export function useConfirmableAction() {
  const locale = useLocale()
  const [pendingConfirmation, setPendingConfirmation] =
    useState<PendingConfirmation | null>(null)
  const [isConfirmDialogOpen, setIsConfirmDialogOpen] = useState(false)
  const [isRunning, setIsRunning] = useState(false)
  const isRunningRef = useRef(false)

  const runAction = useCallback(
    async (
      successText: string,
      action: () => Promise<unknown>,
      // Lets a success toast carry an action, such as Undo.
      successToast?: ExternalToast,
    ) => {
      if (isRunningRef.current) {
        return false
      }
      isRunningRef.current = true
      setIsRunning(true)
      try {
        await action()
        toast.success(successText, successToast)
        return true
      } catch (error) {
        toast.error(toErrorMessage(error, locale))
        return false
      } finally {
        isRunningRef.current = false
        setIsRunning(false)
      }
    },
    [locale],
  )

  const confirmAndRunAction = useCallback(
    (
      message: string,
      successText: string,
      action: () => Promise<unknown>,
      copy?: ConfirmationCopy,
    ) => {
      setPendingConfirmation({ ...copy, message, successText, action })
      setIsConfirmDialogOpen(true)
    },
    [],
  )

  const handleConfirmDialogOpenChange = useCallback((open: boolean) => {
    setIsConfirmDialogOpen(open)
    if (!open) {
      setPendingConfirmation(null)
    }
  }, [])

  const confirmPendingAction = useCallback(() => {
    if (!pendingConfirmation) {
      return
    }

    const { successText, action } = pendingConfirmation
    setIsConfirmDialogOpen(false)
    setPendingConfirmation(null)
    void runAction(successText, action)
  }, [pendingConfirmation, runAction])

  return {
    pendingConfirmation,
    isConfirmDialogOpen,
    isRunning,
    runAction,
    confirmAndRunAction,
    handleConfirmDialogOpenChange,
    confirmPendingAction,
  }
}
