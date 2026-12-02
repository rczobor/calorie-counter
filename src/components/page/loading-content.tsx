import { Skeleton } from '@/components/ui/skeleton'
import { useMessages } from '@/i18n/messages'
import { cn } from '@/lib/utils'
import { messages } from './loading-content.messages'

/** A list row with a title and a detail line (RecordRow, History's days). */
export const RECORD_ROW_HEIGHT = 'h-[3.875rem]'

export function LoadingRows({
  label,
  rows = 3,
  inset = false,
  rowClassName,
  className,
}: {
  label: string
  rows?: number
  /** Rows of an inset group: padded cells with hairlines like `inset-rows`. */
  inset?: boolean
  /** Match the real row's height so data replaces the rows without a jump. */
  rowClassName?: string
  className?: string
}) {
  return (
    <div
      role="status"
      aria-label={label}
      className={cn(inset ? 'inset-rows' : 'divide-y', className)}
    >
      <SkeletonRows rows={rows} inset={inset} className={rowClassName} />
    </div>
  )
}

export function SkeletonRows({
  rows,
  inset = false,
  className,
}: {
  rows: number
  inset?: boolean
  className?: string
}) {
  return Array.from({ length: rows }, (_, index) => (
    <div
      key={index}
      aria-hidden="true"
      className={cn(
        'flex h-16 items-center justify-between gap-4',
        inset && 'px-4',
        className,
      )}
    >
      <div className="space-y-2">
        <Skeleton className="h-4 w-36" />
        <Skeleton className="h-3 w-24" />
      </div>
      <Skeleton className="h-4 w-16" />
    </div>
  ))
}

export function EditorSkeleton({ label }: { label?: string }) {
  const t = useMessages(messages)
  return (
    <div
      role="status"
      aria-label={label ?? t.loadingEditor}
      className="min-h-96 space-y-6 py-4"
    >
      <div className="grid gap-4 sm:grid-cols-2">
        {[0, 1, 2, 3].map((key) => (
          <div key={key} aria-hidden="true" className="space-y-2">
            <Skeleton className="h-3 w-20" />
            <Skeleton className="h-9 w-full" />
          </div>
        ))}
      </div>
      <LoadingRows label={t.loadingFoods} rows={2} />
    </div>
  )
}
