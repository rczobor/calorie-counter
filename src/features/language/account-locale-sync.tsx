import { useMutation } from 'convex/react'
import { useEffect } from 'react'

import { api } from '../../../convex/_generated/api'
import { useLaunchRead } from '@/features/launch/launch-preview'
import { applySavedLocale, demoLocale, forgetDemoLocale } from '@/i18n/locale'

// Its own module: every page loads it, and the Settings row's picker and
// toasts need not come along.
/** Applies the signed-in account's language whenever it loads or changes. */
export function AccountLocaleSync() {
  const { value: saved, live } = useLaunchRead(
    api.userPreferences.getLocale,
    {},
  )
  const save = useMutation(api.userPreferences.setLocale)
  useEffect(() => {
    if (saved === undefined) return
    // A language picked in the demo carries into an account without one. It
    // already shows, so only the account needs it; until that is saved, the
    // next load tries again.
    const picked = demoLocale()
    if (saved === null && picked) {
      if (live) void save({ locale: picked }).then(forgetDemoLocale, () => {})
      return
    }
    if (live) forgetDemoLocale()
    applySavedLocale(saved)
  }, [saved, live, save])
  return null
}
