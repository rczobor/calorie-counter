import { useClerk } from '@clerk/react'
import {
  createContext,
  lazy,
  Suspense,
  useContext,
  type ReactNode,
} from 'react'
import { PagePlaceholder } from '@/components/page/page-placeholder'
import { useMessages } from '@/i18n/messages'
import { isE2eMockMode } from '@/testing/e2e/config'
import { messages } from './demo-mode.messages'

// Sample data and the in-memory backend load only for signed-out visitors.
const DemoBackend = lazy(() => import('./demo-backend'))

function useClerkPrompts() {
  const clerk = useClerk()
  return {
    openSignIn: () => clerk.openSignIn(),
    openSignUp: () => clerk.openSignUp(),
  }
}

type AccountPrompts = ReturnType<typeof useClerkPrompts>
const DemoContext = createContext<AccountPrompts | null>(null)

/** In the signed-out demo, the ways to sign in or up; otherwise null. */
export function useDemo() {
  return useContext(DemoContext)
}

// Browser tests run without Clerk; the choice is fixed per build.
const useAccountPrompts = isE2eMockMode
  ? () => ({ openSignIn: () => {}, openSignUp: () => {} })
  : useClerkPrompts

/** The app as a signed-out visitor sees it: every page, on sample data that
 * stays in the browser. */
export function DemoMode({ children }: { children: ReactNode }) {
  const t = useMessages(messages)
  const prompts = useAccountPrompts()
  return (
    <DemoContext.Provider value={prompts}>
      <Suspense fallback={<PagePlaceholder label={t.loading} />}>
        <DemoBackend
          onSignIn={prompts.openSignIn}
          onSignUp={prompts.openSignUp}
        >
          {children}
        </DemoBackend>
      </Suspense>
    </DemoContext.Provider>
  )
}
