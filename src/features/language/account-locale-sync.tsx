import { useMutation } from 'convex/react'
import { useEffect } from 'react'

import { api } from '../../../convex/_generated/api'
import { useLaunchQuery, useLaunchRead } from '@/features/launch/launch-preview'
import { applySavedLocale, demoLocale, forgetDemoLocale } from '@/i18n/locale'

// Its own module: every page loads it, and the Settings row's picker and
// toasts need not come along.
/** Applies the signed-in account's language whenever it loads or changes. */
export function AccountLocaleSync() {
  const { value: saved, live } = useLaunchRead(
    api.userPreferences.getLocale,
    {},
  )
  // ConsentGate holds the same subscription, so this costs no extra request.
  const consent = useLaunchQuery(api.privacy.consent, {})
  const save = useMutation(api.userPreferences.setLocale)
  const accepted = consent?.accepted === true
  useEffect(() => {
    if (saved === undefined) return
    // A language picked in the demo carries into an account without one. It
    // keeps showing, even if another tab picked another, and the account saves
    // it once it agrees to the privacy notice that covers it. A failed save is
    // tried again on the next load.
    const picked = demoLocale()
    if (saved === null && picked) {
      applySavedLocale(picked)
      if (live && accepted)
        void save({ locale: picked }).then(forgetDemoLocale, () => {})
      return
    }
    if (live) forgetDemoLocale()
    applySavedLocale(saved)
  }, [saved, live, accepted, save])
  return null
}
