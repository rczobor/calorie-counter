import type { ComponentProps } from 'react'
import {
  Tabs as TabsPrimitive,
  TabsList as TabsListPrimitive,
  TabsPanel,
  TabsTab,
} from '@ui-sdk/react/tabs'

import {
  SEGMENT_CLASS,
  SEGMENT_LIST_CLASS,
  SegmentedTrack,
} from '@/components/ui/segmented'
import { cn } from '@/lib/utils'

type StringClass<T> = Omit<T, 'className'> & { className?: string }

function Tabs({
  className,
  ...props
}: StringClass<ComponentProps<typeof TabsPrimitive>>) {
  return (
    <TabsPrimitive
      className={cn('flex flex-col gap-2', className)}
      {...props}
    />
  )
}

/** Section tabs are the shared segmented control; `className` styles its track. */
function TabsList({
  className,
  ...props
}: StringClass<ComponentProps<typeof TabsListPrimitive>>) {
  return (
    <SegmentedTrack className={className}>
      <TabsListPrimitive className={SEGMENT_LIST_CLASS} {...props} />
    </SegmentedTrack>
  )
}

function TabsTrigger({
  className,
  ...props
}: StringClass<ComponentProps<typeof TabsTab>>) {
  return <TabsTab className={cn(SEGMENT_CLASS, className)} {...props} />
}

function TabsContent({
  className,
  ...props
}: StringClass<ComponentProps<typeof TabsPanel>>) {
  return (
    <TabsPanel
      className={cn('flex-1 text-sm outline-none', className)}
      {...props}
    />
  )
}

export { Tabs, TabsList, TabsTrigger, TabsContent }
