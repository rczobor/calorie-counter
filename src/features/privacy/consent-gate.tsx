import { lazy, Suspense, type ReactNode } from 'react'
import { api } from '../../../convex/_generated/api'
import { PagePlaceholder } from '@/components/page/page-placeholder'
import { useMessages } from '@/i18n/messages'
import {
  useLaunchPreview,
  useLaunchQuery,
} from '@/features/launch/launch-preview'
import { messages } from './consent-gate.messages'

// Only an account that has not agreed yet sees the screen, so it loads then.
const ConsentScreen = lazy(async () => ({
  default: (await import('./consent-screen')).ConsentScreen,
}))

/**
 * Holds the signed-in app until the account consents to the current privacy
 * notice. The server enforces the same rule, so this only decides what to show.
 */
export function ConsentGate({ children }: { children: ReactNode }) {
  const t = useMessages(messages)
  const preview = useLaunchPreview()
  const consent = useLaunchQuery(api.privacy.consent, {})
  // Start the household list now so the gate costs no extra round trip;
  // HouseholdProvider reuses this subscription.
  useLaunchQuery(api.households.list, {})
  // The screen's choices need the live session, so a copy that has not
  // agreed yet waits for it.
  if (consent === undefined || (preview && !consent.accepted))
    return <PagePlaceholder label={t.checking} />
  return consent.accepted ? (
    children
  ) : (
    <Suspense fallback={<PagePlaceholder label={t.checking} />}>
      <ConsentScreen />
    </Suspense>
  )
}
