import { PagePlaceholder } from '@/components/page/page-placeholder'
import {
  createContext,
  lazy,
  Suspense,
  useContext,
  useEffect,
  useState,
  useSyncExternalStore,
} from 'react'
import { useMutation } from 'convex/react'
import { api } from '../../../convex/_generated/api'
import type { Id } from '../../../convex/_generated/dataModel'
import {
  DraftPersistenceIdentityProvider,
  useDraftPersistenceIdentity,
} from '../cooking/draft-persistence-identity'
import { Button } from '@/components/ui/button'
import { toErrorMessage } from '@/lib/nutrition'
import { markStartup } from '@/lib/startup-timing'
import {
  useLaunchPreview,
  useLaunchRead,
} from '@/features/launch/launch-preview'
import { useLocale } from '@/i18n/locale'
import { useMessages } from '@/i18n/messages'
import { messages } from './household-context.messages'

export type HouseholdContextValue = {
  householdId?: Id<'households'>
  selectHousehold?: (id: Id<'households'>) => void
}
const HouseholdContext = createContext<HouseholdContextValue>({})
// Shown only to an account without a usable household, so it loads then.
const HouseholdChoice = lazy(async () => ({
  default: (await import('./household-choice')).HouseholdChoice,
}))
const subscribeNoop = () => () => {}
export function useHousehold() {
  return useContext(HouseholdContext)
}

function readSelection(key: string) {
  try {
    return window.localStorage.getItem(key)
  } catch {
    return null
  }
}

export function HouseholdProvider({
  children,
  accountPage = false,
}: {
  children: React.ReactNode
  accountPage?: boolean
}) {
  const identity = useDraftPersistenceIdentity()
  return (
    <HouseholdSession
      key={identity.userId ?? 'loading'}
      userId={identity.userId}
      accountPage={accountPage}
    >
      {children}
    </HouseholdSession>
  )
}

function HouseholdSession({
  children,
  userId,
  accountPage,
}: {
  children: React.ReactNode
  userId: string | null
  accountPage: boolean
}) {
  const t = useMessages(messages)
  const locale = useLocale()
  const storageKey = `calorie-counter:household:${userId}`
  const [selected, setSelected] = useState(() => {
    if (typeof window === 'undefined') return null
    const linked = new URLSearchParams(window.location.search).get(
      'householdId',
    )
    return linked ?? readSelection(storageKey)
  })
  const [ready, setReady] = useState(false)
  const hydrated = useSyncExternalStore(
    subscribeNoop,
    () => true,
    () => false,
  )
  // Keeps the thrown value so the fallback text follows a language switch.
  const [failure, setFailure] = useState<{ error: unknown }>()
  const error = failure ? toErrorMessage(failure.error, locale) : ''
  const preview = useLaunchPreview()
  const ensurePersonal = useMutation(api.households.ensurePersonal)
  const { value: households, live } = useLaunchRead(api.households.list, {})
  // The device's copy of the list is enough to draw the household; setting up
  // the personal one waits for the session.
  const householdsLoaded = households !== undefined && !preview
  // Removed from every household, the account gets a new personal one.
  const noHouseholds = householdsLoaded && households.length === 0
  useEffect(() => {
    if (!householdsLoaded) return
    let current = true
    void ensurePersonal({})
      .then((personalHouseholdId) => {
        if (current) {
          setSelected((previous) => previous ?? personalHouseholdId)
          setReady(true)
        }
      })
      .catch((error) => {
        if (current) setFailure({ error })
      })
    return () => {
      current = false
    }
  }, [ensurePersonal, householdsLoaded, noHouseholds])

  const household = households?.find((row) => row._id === selected)
  // A launch from the device's copy draws the household long before the live
  // list confirms it; the timings record both.
  useEffect(() => {
    if (household) markStartup(live ? 'household' : 'preview')
  }, [household, live])
  function selectHousehold(id: Id<'households'>) {
    try {
      window.localStorage.setItem(storageKey, id)
    } catch {
      /* Selection still works without storage. */
    }
    setSelected(id)
    // Deep-link context is consumed once; future switches must not revive it on refresh.
    const url = new URL(window.location.href)
    for (const key of ['householdId', 'personId', 'sessionId'])
      url.searchParams.delete(key)
    window.history.replaceState(null, '', url)
  }
  useEffect(() => {
    if (household) {
      try {
        window.localStorage.setItem(storageKey, household._id)
      } catch {
        /* Storage may be unavailable. */
      }
    }
  }, [household, storageKey])

  if (error && !household)
    return (
      <div className="mx-auto max-w-xl space-y-3 p-6" role="alert">
        <p>{error}</p>
        <Button onClick={() => window.location.reload()}>{t.retry}</Button>
      </div>
    )
  // A saved selection is usable once current membership is verified. The
  // personal-household bootstrap can finish without delaying returning users.
  if ((!ready && (!hydrated || !household)) || households === undefined)
    return <PagePlaceholder label={t.preparing} />
  if (!household && accountPage) return <>{children}</>
  if (!household)
    return (
      <Suspense fallback={<PagePlaceholder label={t.preparing} />}>
        <HouseholdChoice households={households} onSelect={selectHousehold} />
      </Suspense>
    )
  return (
    <HouseholdContext.Provider
      value={{ householdId: household._id, selectHousehold }}
    >
      <DraftPersistenceIdentityProvider
        key={household._id}
        value={{
          isLoaded: true,
          userId: userId ? `${userId}:${household._id}` : null,
        }}
      >
        {error ? (
          <p
            role="alert"
            className="mx-auto w-full max-w-3xl px-6 py-3 text-sm"
          >
            {t.setupFailed(error)}
          </p>
        ) : null}
        {children}
      </DraftPersistenceIdentityProvider>
    </HouseholdContext.Provider>
  )
}
