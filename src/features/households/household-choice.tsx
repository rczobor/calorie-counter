import type { FunctionReturnType } from 'convex/server'
import type { api } from '../../../convex/_generated/api'
import type { Id } from '../../../convex/_generated/dataModel'
import { Select } from '@/components/ui/select'
import { useMessages } from '@/i18n/messages'
import { HouseholdInvitation } from './household-invitation'
import { messages } from './household-context.messages'

/** For an account whose saved household is gone, or that has none: pick
 * another, or join one from an invitation. */
export function HouseholdChoice({
  households,
  onSelect,
}: {
  households: FunctionReturnType<typeof api.households.list>
  onSelect: (id: Id<'households'>) => void
}) {
  const t = useMessages(messages)
  return (
    <div className="mx-auto max-w-xl space-y-3 p-6">
      {households.length === 0 ? (
        <p>{t.noHouseholds}</p>
      ) : (
        <>
          <p>{t.selectionUnavailable}</p>
          <Select
            ariaLabel={t.household}
            options={households.map((row) => ({
              value: row._id,
              label: row.name,
            }))}
            onValueChange={(id) => {
              const choice = households.find((row) => row._id === id)
              if (choice) onSelect(choice._id)
            }}
          />
        </>
      )}
      <HouseholdInvitation onJoined={onSelect} />
    </div>
  )
}
