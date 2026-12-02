import { Show, UserButton } from '@clerk/react'
import { isClerkConfigured } from './config'
import { messages } from './header-user.messages'
import { useMessages } from '@/i18n/messages'
import { isE2eMockMode } from '@/testing/e2e/config'

/** The account control: an avatar in the desktop bar, or avatar and name in
 * the phone Settings list (`row`). */
export default function HeaderUser({ row = false }: { row?: boolean }) {
  const t = useMessages(messages)
  if (isE2eMockMode) {
    return (
      <p
        className={
          row
            ? 'text-base text-muted-foreground'
            : 'text-xs text-muted-foreground'
        }
      >
        {t.mockSession}
      </p>
    )
  }

  if (!isClerkConfigured) {
    return <p className="text-xs text-muted-foreground">{t.authSetup}</p>
  }

  if (row)
    return (
      <Show when="signed-in">
        <UserButton showName />
      </Show>
    )
  // The avatar's 28px box, held while Clerk loads, so the theme button beside
  // it doesn't slide left when the avatar appears.
  return (
    <span className="flex size-7 shrink-0 items-center justify-center">
      <Show when="signed-in">
        <UserButton />
      </Show>
    </span>
  )
}
