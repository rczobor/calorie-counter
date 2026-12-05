import { useEffect } from 'react'

import { api } from '../../../convex/_generated/api'
import { useLaunchQuery } from '@/features/launch/launch-preview'
import { applySavedLocale } from '@/i18n/locale'

// Its own module: every page loads it, and the Settings row's picker and
// toasts need not come along.
/** Applies the signed-in account's language whenever it loads or changes. */
export function AccountLocaleSync() {
  const saved = useLaunchQuery(api.userPreferences.getLocale, {})
  useEffect(() => {
    if (saved !== undefined) applySavedLocale(saved)
  }, [saved])
  return null
}
