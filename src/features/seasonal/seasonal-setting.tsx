import { Switch } from '@/components/ui/switch'
import { useMessages } from '@/i18n/messages'
import { setTurnedOff, useSeason } from './seasonal'
import { messages } from './seasonal.messages'

// Apart from seasonal.tsx, which every page loads, so the switch loads with
// Settings only.
/** The Settings row that turns the season off on this device. */
export function SeasonalSetting() {
  const t = useMessages(messages)
  const { winter, inSeason } = useSeason()
  if (!inSeason) return null
  return (
    <label className="flex min-h-12 cursor-pointer items-center justify-between gap-3 py-2 pr-3.5 pl-4">
      <span>{t.winterTheme}</span>
      <Switch
        checked={winter}
        onCheckedChange={(next) => setTurnedOff(!next)}
      />
    </label>
  )
}
