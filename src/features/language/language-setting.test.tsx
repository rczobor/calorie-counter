import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react'
import { getFunctionName } from 'convex/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  applySavedLocale,
  demoLocale,
  forgetDemoLocale,
  rememberDemoLocale,
  useLocale,
} from '@/i18n/locale'
import { AccountLocaleSync } from './account-locale-sync'
import { LanguageSetting } from './language-setting'

const { save, toastError } = vi.hoisted(() => ({
  save: vi.fn(),
  toastError: vi.fn(),
}))
let accountLocale: 'en' | 'hu' | null | undefined = null
let inDemo = false
let consented = true
vi.mock('@/features/demo/demo-mode', () => ({
  useDemo: () =>
    inDemo ? { openSignIn: () => {}, openSignUp: () => {} } : null,
}))
vi.mock('convex/react', () => ({
  useQuery: (reference: Parameters<typeof getFunctionName>[0]) => {
    const name = getFunctionName(reference)
    if (name === 'userPreferences:getLocale') return accountLocale
    if (name === 'privacy:consent') return { accepted: consented }
    return undefined
  },
  useMutation: () => save,
}))
vi.mock('sonner', () => ({ toast: { error: toastError } }))

async function pick(trigger: RegExp, language: string) {
  fireEvent.click(screen.getByRole('combobox', { name: trigger }))
  const option = await screen.findByRole('option', { name: language })
  fireEvent.pointerDown(option, { button: 0 })
  fireEvent.pointerUp(option, { button: 0 })
  fireEvent.click(option)
}

function CurrentLocale() {
  return <output>{useLocale()}</output>
}

beforeEach(() => {
  accountLocale = null
  inDemo = false
  consented = true
  save.mockReset()
  toastError.mockReset()
})
afterEach(() => {
  cleanup()
  applySavedLocale(null)
  forgetDemoLocale()
})

describe('language setting', () => {
  it('switches at once and saves the choice on the account', async () => {
    save.mockResolvedValue(null)
    render(<LanguageSetting />)

    await pick(/^Language: English/, 'Magyar')

    await waitFor(() => expect(save).toHaveBeenCalledWith({ locale: 'hu' }))
    expect(screen.getByRole('combobox', { name: 'Nyelv: Magyar' })).toBeTruthy()
  })

  it('returns to the saved language when the account cannot store the choice', async () => {
    // Saved Hungarian on an English browser, so a revert to the browser's
    // language would show English.
    accountLocale = 'hu'
    applySavedLocale('hu')
    save.mockRejectedValue(new Error('offline'))
    render(<LanguageSetting />)

    await pick(/^Nyelv: Magyar/, 'English')

    await waitFor(() =>
      expect(toastError).toHaveBeenCalledWith(
        'Nem sikerült menteni a nyelvet. Próbáld újra.',
      ),
    )
    expect(screen.getByRole('combobox', { name: 'Nyelv: Magyar' })).toBeTruthy()
  })

  it('applies the account’s language once it loads', () => {
    accountLocale = undefined
    const { rerender } = render(
      <>
        <AccountLocaleSync />
        <CurrentLocale />
      </>,
    )
    expect(screen.getByRole('status').textContent).toBe('en')

    accountLocale = 'hu'
    rerender(
      <>
        <AccountLocaleSync />
        <CurrentLocale />
      </>,
    )
    expect(screen.getByRole('status').textContent).toBe('hu')
  })

  it('keeps a language picked in the demo for the account signed up to next', async () => {
    inDemo = true
    save.mockResolvedValue(null)
    render(<LanguageSetting />)
    await pick(/^Language: English/, 'Magyar')
    await waitFor(() => expect(demoLocale()).toBe('hu'))
    cleanup()

    // Another demo tab picked English meanwhile.
    applySavedLocale('en')
    // The new account has chosen no language, nor yet agreed to the privacy
    // notice, which covers its language.
    inDemo = false
    consented = false
    save.mockClear()
    const sync = () => (
      <>
        <AccountLocaleSync />
        <CurrentLocale />
      </>
    )
    const { rerender } = render(sync())
    expect(screen.getByRole('status').textContent).toBe('hu')
    expect(save).not.toHaveBeenCalled()

    consented = true
    rerender(sync())
    await waitFor(() => expect(save).toHaveBeenCalledWith({ locale: 'hu' }))
    expect(screen.getByRole('status').textContent).toBe('hu')
    await waitFor(() => expect(demoLocale()).toBeNull())
  })

  it('keeps an account’s own language over one picked in the demo', () => {
    rememberDemoLocale('hu')
    applySavedLocale('hu')
    accountLocale = 'en'
    render(
      <>
        <AccountLocaleSync />
        <CurrentLocale />
      </>,
    )
    expect(screen.getByRole('status').textContent).toBe('en')
    expect(save).not.toHaveBeenCalled()
    expect(demoLocale()).toBeNull()
  })
})
