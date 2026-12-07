import { PagePlaceholder } from '@/components/page/page-placeholder'
import {
  lazy,
  Suspense,
  useEffect,
  useLayoutEffect,
  useState,
  useSyncExternalStore,
} from 'react'
import {
  HeadContent,
  Link,
  ScriptOnce,
  Scripts,
  createRootRoute,
  useRouterState,
} from '@tanstack/react-router'
import { TanStackRouterDevtoolsPanel } from '@tanstack/react-router-devtools'
import { TanStackDevtools } from '@tanstack/react-devtools'
import { Analytics } from '@vercel/analytics/react'
import { SpeedInsights } from '@vercel/speed-insights/react'
import { SignInButton, SignOutButton, useAuth, useClerk } from '@clerk/react'
import {
  buildClerkJsScriptAttributes,
  buildClerkUIScriptAttributes,
  clerkJsScriptUrl,
  clerkUIScriptUrl,
} from '@clerk/react/internal'
import { useConvexAuth } from 'convex/react'

import Header, { BottomNavigation } from '../components/Header'
import { InstallProvider } from '@/features/install/install-provider'
import { HouseholdProvider } from '@/features/households/household-context'
import { ConsentGate } from '@/features/privacy/consent-gate'

import ClerkProvider from '../integrations/clerk/provider'
import {
  clerkPublishableKey,
  isClerkConfigured,
  sharedClerkUiUrl,
} from '../integrations/clerk/config'

import ConvexProvider, {
  hasPendingConvexWrites,
} from '../integrations/convex/provider'
import { convexUrl, isConvexConfigured } from '../integrations/convex/config'
import { ThemeProvider } from '../components/theme-provider'
import { Button } from '../components/ui/button'
import { isE2eMockMode, useE2eSignedOut } from '../testing/e2e/config'
import { DemoMode } from '@/features/demo/demo-mode'
import { readInvitationToken } from '@/features/households/invitation-token'
import { markStartup } from '@/lib/startup-timing'
import {
  beginLaunchSession,
  forgetLaunch,
  launchOwner,
} from '@/features/launch/launch-cache'
import { LaunchPreview } from '@/features/launch/launch-preview'
import { signedInBefore } from '@/features/launch/signed-in-before'
import { DraftPersistenceIdentityProvider } from '@/features/cooking/draft-persistence-identity'
import { AccountLocaleSync } from '@/features/language/account-locale-sync'
import {
  SeasonalEffects,
  useStatusBarColors,
} from '@/features/seasonal/seasonal'
import { seasonScript } from '@/features/seasonal/season'
import { macrosMemoryScript } from '@/features/meals/macros-memory'
import { useLocale } from '@/i18n/locale'
import { useMessages } from '@/i18n/messages'
import { messages } from './__root.messages'
import {
  registerServiceWorker,
  unregisterServiceWorkers,
  type AppUpdate,
} from '@/service-worker/register'
import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from '../components/ui/card'

import appCss from '../styles.css?url'
import interFont from '@fontsource-variable/inter/files/inter-latin-opsz-normal.woff2?url'

const APP_DESCRIPTION =
  'Track meals, calories, people, goals, recipes, and cooking sessions.'
// The top of each theme's page, so the status bar blends in: light's grouped
// background (--background) and the top of dark's night-sky gradient.
const LIGHT_THEME_COLOR = '#f2f2f7'
const DARK_THEME_COLOR = '#1b2942'
const IS_MAINTENANCE_MODE =
  import.meta.env.VITE_MAINTENANCE_MODE?.toLowerCase() === 'true'
const Toaster = lazy(async () => ({
  default: (await import('../components/ui/sonner')).Toaster,
}))
// Loads with the first update offer, so its toast library stays out of the
// startup code. The service worker keeps this build's files until it reloads.
const UpdateNotice = lazy(async () => ({
  default: (await import('@/service-worker/update-notice')).UpdateNotice,
}))
const clerkScriptOptions =
  clerkPublishableKey && !isE2eMockMode && !IS_MAINTENANCE_MODE
    ? { publishableKey: clerkPublishableKey }
    : null

export const Route = createRootRoute({
  head: () => ({
    meta: [
      {
        charSet: 'utf-8',
      },
      {
        name: 'viewport',
        // iOS reports every env(safe-area-inset-*) as 0 without
        // viewport-fit=cover, which puts the home indicator over the bottom
        // navigation in the installed app.
        content: 'width=device-width, initial-scale=1, viewport-fit=cover',
      },
      {
        name: 'description',
        content: APP_DESCRIPTION,
      },
      {
        title: 'Calorie Counter',
      },
    ],
    links: [
      // Fetch the shared UI early, but let Clerk execute it after React registers.
      ...(clerkScriptOptions && sharedClerkUiUrl
        ? [
            {
              rel: 'preload',
              as: 'script',
              href: sharedClerkUiUrl,
              crossOrigin: 'anonymous' as const,
            },
          ]
        : []),
      {
        rel: 'preload',
        href: interFont,
        as: 'font',
        type: 'font/woff2',
        crossOrigin: 'anonymous',
      },
      ...(convexUrl && !IS_MAINTENANCE_MODE
        ? [
            {
              rel: 'preconnect',
              href: convexUrl,
              crossOrigin: 'anonymous' as const,
            },
          ]
        : []),
      {
        rel: 'stylesheet',
        href: appCss,
      },
      {
        rel: 'manifest',
        href: '/manifest.json',
      },
      {
        rel: 'icon',
        href: '/favicon.ico',
        sizes: '48x48',
      },
      {
        rel: 'icon',
        href: '/pwa-icon.svg',
        sizes: 'any',
        type: 'image/svg+xml',
      },
      {
        rel: 'apple-touch-icon',
        href: '/apple-touch-icon-180x180.png',
        sizes: '180x180',
      },
    ],
    scripts: clerkScriptOptions
      ? [
          {
            ...buildClerkJsScriptAttributes(clerkScriptOptions),
            'data-clerk-js-script': true,
            src: clerkJsScriptUrl(clerkScriptOptions),
            async: true,
            crossOrigin: 'anonymous',
          },
          ...(!sharedClerkUiUrl
            ? [
                {
                  ...buildClerkUIScriptAttributes(clerkScriptOptions),
                  'data-clerk-ui-script': true,
                  src: clerkUIScriptUrl(clerkScriptOptions),
                  async: true,
                  crossOrigin: 'anonymous' as const,
                },
              ]
            : []),
        ]
      : [],
  }),
  shellComponent: RootDocument,
})

function RootDocument({ children }: { children: React.ReactNode }) {
  const locale = useLocale()
  const accountPage = useRouterState({
    select: (state) =>
      ['/settings', '/settings/integrations', '/connect'].includes(
        state.location.pathname,
      ),
  })
  const demoAllowed = useRouterState({
    select: (state) => allowsDemo(state.location),
  })
  // Readable before sign-in and before consent.
  const publicPage = useRouterState({
    select: (state) =>
      ['/privacy', '/support', '/terms'].includes(state.location.pathname),
  })
  const statusBar = useStatusBarColors({
    light: LIGHT_THEME_COLOR,
    dark: DARK_THEME_COLOR,
  })
  const [update, setUpdate] = useState<AppUpdate | null>(null)
  useEffect(() => {
    markStartup('app')
    if (IS_MAINTENANCE_MODE) unregisterServiceWorkers()
    else if (import.meta.env.PROD && !isE2eMockMode)
      registerServiceWorker(hasPendingConvexWrites, setUpdate)
  }, [])
  return (
    <html lang={locale} suppressHydrationWarning>
      <head>
        {/* The installed iPhone app starts below a solid status bar, which
            iOS paints with theme-color. Drawing the page under the clock
            instead makes iOS 26 lay a dark frosted scrim across it that a
            page cannot remove (WebKit bug 301994). iOS reads this only when
            the app is added to the Home Screen. */}
        <meta name="apple-mobile-web-app-status-bar-style" content="default" />
        <meta
          name="theme-color"
          content={statusBar.light}
          media="(prefers-color-scheme: light)"
        />
        <meta
          name="theme-color"
          content={statusBar.dark}
          media="(prefers-color-scheme: dark)"
        />
        {/* The season's classes and status bar colour, and Today's
            remembered macros card, before the first paint, so they never
            flash in after hydration. Each runs once and removes itself, so
            there is nothing to hydrate. */}
        <ScriptOnce>{seasonScript}</ScriptOnce>
        <ScriptOnce>{macrosMemoryScript}</ScriptOnce>
        <HeadContent />
      </head>
      <body>
        <Analytics />
        <SpeedInsights />
        <ThemeProvider
          attribute="class"
          defaultTheme="system"
          enableSystem
          disableTransitionOnChange
        >
          <SeasonalEffects />
          {IS_MAINTENANCE_MODE ? (
            <MaintenanceScreen />
          ) : (
            <ClerkProvider>
              <ConvexProvider>
                <InstallProvider>
                  {/* Phones reserve room for the fixed bottom navigation and keep
                      landscape content clear of the notch. */}
                  <div className="flex min-h-dvh flex-col pr-[env(safe-area-inset-right)] pb-[calc(4rem+max(0.75rem,env(safe-area-inset-bottom)_-_0.5rem))] pl-[env(safe-area-inset-left)] md:pb-0">
                    <Header />
                    {publicPage ? (
                      children
                    ) : (
                      <AuthGate
                        demo={
                          demoAllowed ? (
                            <HouseholdProvider accountPage={accountPage}>
                              {children}
                            </HouseholdProvider>
                          ) : undefined
                        }
                      >
                        <AccountLocaleSync />
                        <ConsentGate>
                          <HouseholdProvider accountPage={accountPage}>
                            {children}
                          </HouseholdProvider>
                        </ConsentGate>
                      </AuthGate>
                    )}
                    <BottomNavigation />
                  </div>
                </InstallProvider>
                <Suspense fallback={null}>
                  <Toaster
                    mobileOffset={{
                      bottom: 'calc(5rem + env(safe-area-inset-bottom))',
                    }}
                  />
                </Suspense>
                {update ? (
                  <Suspense fallback={null}>
                    <UpdateNotice update={update} />
                  </Suspense>
                ) : null}
                {import.meta.env.DEV ? (
                  <TanStackDevtools
                    config={{
                      // Clear of the phone bottom navigation and its Log meal button.
                      position: 'middle-left',
                    }}
                    plugins={[
                      {
                        name: 'Tanstack Router',
                        render: <TanStackRouterDevtoolsPanel />,
                      },
                    ]}
                  />
                ) : null}
              </ConvexProvider>
            </ClerkProvider>
          )}
        </ThemeProvider>
        <Scripts />
      </body>
    </html>
  )
}

function MaintenanceScreen() {
  const t = useMessages(messages)
  return (
    <main className="flex min-h-screen items-center justify-center px-4 py-10 sm:px-6">
      <Card className="w-full max-w-xl">
        <CardHeader className="space-y-3">
          <CardTitle>{t.maintenanceTitle}</CardTitle>
          <CardDescription>{t.maintenanceDescription}</CardDescription>
        </CardHeader>
      </Card>
    </main>
  )
}

/** Signing in is the point of assistant connection links, household
 * invitations and assistant links to a household's data, so they skip the
 * demo. */
export function allowsDemo(location: { pathname: string; searchStr: string }) {
  return (
    location.pathname !== '/connect' &&
    !readInvitationToken() &&
    !new URLSearchParams(location.searchStr).has('householdId')
  )
}

export function AuthGate({
  children,
  demo,
}: {
  children: React.ReactNode
  /** What a signed-out visitor sees instead, on sample data; without it, a
   * sign-in prompt. */
  demo?: React.ReactNode
}) {
  const t = useMessages(messages)
  if (isE2eMockMode) return <E2eSession demo={demo}>{children}</E2eSession>

  if (!isClerkConfigured) {
    return (
      <main className="flex-1 px-4 py-10 sm:px-6">
        <Card className="mx-auto max-w-xl">
          <CardHeader className="space-y-3">
            <CardTitle>{t.authSetupTitle}</CardTitle>
            <CardDescription>{t.authSetupDescription}</CardDescription>
          </CardHeader>
        </Card>
      </main>
    )
  }

  if (!isConvexConfigured) {
    return (
      <AuthStatusCard
        title={t.dataSetupTitle}
        description={t.dataSetupDescription}
      />
    )
  }

  return <ClerkSession demo={demo}>{children}</ClerkSession>
}

type SessionProps = { children: React.ReactNode; demo?: React.ReactNode }

function E2eSession({ children, demo }: SessionProps) {
  const signedOut = useE2eSignedOut()
  return (
    <SessionGate account={signedOut && demo ? null : 'e2e-user'} demo={demo}>
      {children}
    </SessionGate>
  )
}

function ClerkSession({ children, demo }: SessionProps) {
  const t = useMessages(messages)
  const clerk = useClerk()
  const failed = useSyncExternalStore(
    (onChange) => {
      clerk.on('status', onChange)
      return () => clerk.off('status', onChange)
    },
    () => clerk.status === 'error',
    () => false,
  )
  const { isLoaded, isSignedIn, userId } = useAuth()
  // Offline, a blocked script or Clerk down: without this the page stays
  // blank, and a home-screen app has no reload button.
  if (failed)
    return (
      <AuthStatusCard
        title={t.signInFailedTitle}
        description={t.signInFailedDescription}
        action={<TryAgainButton />}
      />
    )
  return (
    <SessionGate
      account={isLoaded ? (isSignedIn ? userId : null) : undefined}
      demo={demo}
    >
      {children}
    </SessionGate>
  )
}

const subscribeNoop = () => () => {}

// Browser tests run without Clerk; the choice is fixed per build.
const SignInTrigger = isE2eMockMode
  ? ({ children }: { children: React.ReactNode; mode: 'modal' }) => children
  : SignInButton

/**
 * The signed-in app once its data session is live. While sign-in and the data
 * connection start, Today draws from the device's copy of what it last showed
 * (see launch-cache.ts), so a launch shows the day at once instead of a
 * placeholder for seconds; the live data then replaces it in place.
 */
function SessionGate({
  account,
  children,
  demo,
}: SessionProps & {
  /** Undefined while the sign-in service loads, then the account or null. */
  account: string | null | undefined
}) {
  const t = useMessages(messages)
  const { isLoading, isAuthenticated } = useConvexAuth()
  const ready = Boolean(account) && !isLoading && isAuthenticated
  const failed = Boolean(account) && !isLoading && !isAuthenticated
  // Other pages read more than the copy keeps.
  const onToday = useRouterState({
    select: (state) => state.location.pathname === '/',
  })
  // The prerendered page has no copy, so the first render matches it.
  const hydrated = useSyncExternalStore(
    subscribeNoop,
    () => true,
    () => false,
  )
  const owner = hydrated ? launchOwner() : null
  const preview =
    !ready &&
    onToday &&
    owner !== null &&
    // Once the sign-in service names another account, the copy is not theirs.
    (account === undefined || account === owner)
  useEffect(() => {
    if (account) markStartup('clerk')
  }, [account])
  // Layout effects run before the page's own effects, which keep their first
  // live results only once the session has begun.
  // Before the session begins below: once the sign-in service names someone
  // else, or no one, the copy goes, so not even a reload shows it to them.
  useLayoutEffect(() => {
    if (account === null || (account && owner !== null && account !== owner))
      forgetLaunch()
  }, [account, owner])
  useLayoutEffect(() => {
    if (!ready || !account) return
    markStartup('convex')
    beginLaunchSession(account)
  }, [ready, account])

  if (account === null) {
    // Someone whose session ended took the demo's sample household for their
    // own data gone wrong, so they are asked to sign in again instead.
    const returning = Boolean(demo) && signedInBefore()
    return demo && !returning ? (
      <DemoMode>{demo}</DemoMode>
    ) : (
      <AuthStatusCard
        title={returning ? t.signedOutTitle : t.signInTitle}
        description={returning ? t.signedOutDescription : t.signInDescription}
        action={
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <SignInTrigger mode="modal">
              <Button>{t.signIn}</Button>
            </SignInTrigger>
            <Link
              to="/privacy"
              className="inline-flex min-h-11 items-center text-sm text-muted-foreground underline underline-offset-2"
            >
              {t.privacyNotice}
            </Link>
          </div>
        }
      />
    )
  }

  if (failed) {
    return (
      <AuthStatusCard
        title={t.sessionFailedTitle}
        description={
          // The usual cause in development is a missing JWT template.
          import.meta.env.DEV
            ? t.sessionFailedSetupDescription
            : t.sessionFailedDescription
        }
        action={
          <div className="flex flex-wrap gap-2">
            <TryAgainButton />
            {isClerkConfigured && !isE2eMockMode ? (
              <SignOutButton>
                <Button variant="outline">{t.signOut}</Button>
              </SignOutButton>
            ) : null}
          </div>
        }
      />
    )
  }

  const user = ready && account ? account : preview ? owner : null
  if (!user) return <SessionLoading />
  // The same elements whether drawn from the copy or live, so the switch
  // keeps every component and its state; only the data changes.
  return (
    <DraftPersistenceIdentityProvider value={{ isLoaded: true, userId: user }}>
      <LaunchPreview value={{ user, preview: !ready }}>
        {ready ? null : (
          <span role="status" className="sr-only">
            {t.updating}
          </span>
        )}
        {children}
      </LaunchPreview>
    </DraftPersistenceIdentityProvider>
  )
}

function TryAgainButton() {
  const t = useMessages(messages)
  return <Button onClick={() => window.location.reload()}>{t.tryAgain}</Button>
}

function SessionLoading() {
  const t = useMessages(messages)
  return <PagePlaceholder label={t.preparingSession} />
}

function AuthStatusCard({
  title,
  description,
  action,
}: {
  title: string
  description: string
  action?: React.ReactNode
}) {
  return (
    <main className="flex-1 px-4 py-10 sm:px-6">
      <Card className="mx-auto max-w-xl">
        <CardHeader className="space-y-3">
          <CardTitle>{title}</CardTitle>
          <CardDescription>{description}</CardDescription>
          {action ? <div className="pt-2">{action}</div> : null}
        </CardHeader>
      </Card>
    </main>
  )
}
