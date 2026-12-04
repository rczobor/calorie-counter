import { ConvexProvider } from 'convex/react'
import { useState, useSyncExternalStore, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { getLocale } from '@/i18n/locale'
import { useMessages } from '@/i18n/messages'
import { createDemoClient } from './demo-client'
import {
  createFakeStore,
  FakeStoreContext,
  householdId,
  ownerUserId,
  type FakeState,
} from './fake-backend'
import { createSampleData } from './sample-data'
import { messages } from './demo-backend.messages'

/** A household two weeks into using the app, without an assistant or AI. */
export function createDemoState(now = Date.now()): FakeState {
  return {
    ...createSampleData(now, ownerUserId, householdId),
    nextId: 1,
    preferences: null,
    connected: false,
    widgets: [],
    locale: null,
    privacyAccepted: true,
    hasSavedFood: false,
    hints: [],
    seenHints: [],
    households: [
      {
        _id: householdId,
        name: messages[getLocale()].householdName,
        role: 'admin',
      },
    ],
    aiFeatures: false,
    superAdmin: false,
    loggedMeals: 0,
  }
}

/**
 * Runs its pages on fresh sample data that lives only in this tab, under a
 * bar that invites the visitor to sign up.
 */
export default function DemoBackend({
  children,
  onSignIn,
  onSignUp,
}: {
  children: ReactNode
  onSignIn: () => void
  onSignUp: () => void
}) {
  const t = useMessages(messages)
  const [{ store, client }] = useState(() => {
    const store = createFakeStore(createDemoState())
    return { store, client: createDemoClient(store) }
  })
  // Once they have logged a meal, losing it is the reason to sign up.
  const loggedMeal = useSyncExternalStore(
    store.subscribe,
    () => store.getSnapshot().loggedMeals > 0,
    () => false,
  )
  return (
    <FakeStoreContext.Provider value={store}>
      <ConvexProvider client={client}>{children}</ConvexProvider>
      {/* Room to scroll the last content clear of the bar. */}
      <div aria-hidden="true" className="h-16" />
      {/* Floats just above the phone tab bar, and near the bottom on wider
          screens, as wide as the content column, clear of each page's title
          and seasonal scenery. */}
      <aside
        aria-label={t.label}
        className="pointer-events-none fixed inset-x-0 bottom-[calc(3.625rem+max(0.75rem,env(safe-area-inset-bottom)_-_0.5rem))] z-40 px-4 md:bottom-6"
      >
        <div className="glass pointer-events-auto mx-auto flex max-w-xl items-center md:max-w-[45rem] gap-1 rounded-3xl py-1.5 pr-1.5 pl-4">
          <p
            aria-live="polite"
            className="min-w-0 flex-1 text-sm leading-tight"
          >
            {loggedMeal ? t.mealNotKept : t.description}
          </p>
          <Button size="xs" variant="outline" onClick={onSignIn}>
            {t.signIn}
          </Button>
          {/* Neutral ink: the brand colour belongs to Log meal and Save. */}
          <Button
            size="xs"
            className="bg-foreground text-background hover:bg-foreground/90"
            onClick={onSignUp}
          >
            {t.signUp}
          </Button>
        </div>
      </aside>
    </FakeStoreContext.Provider>
  )
}
