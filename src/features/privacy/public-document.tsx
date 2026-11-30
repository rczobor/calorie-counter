import { useHydrated } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { useLocale } from '@/i18n/locale'
import { formatDate } from '@/lib/dates'

/** Runs the app: the notice's data controller and the support contact. */
export const OPERATOR = {
  name: 'Robi Czobor',
  email: 'czobor94@gmail.com',
}

export function ContactEmail() {
  return (
    <a
      className="font-medium text-primary underline underline-offset-2"
      href={`mailto:${OPERATOR.email}`}
    >
      {OPERATOR.email}
    </a>
  )
}

export function Section({
  title,
  children,
}: {
  title: string
  children: ReactNode
}) {
  return (
    <section className="space-y-2">
      <h2 className="type-headline">{title}</h2>
      {children}
    </section>
  )
}

/**
 * A document's date. The browser's region decides its format, which the
 * prerendered page can't know, so it stays ISO until hydration.
 */
export function useDocumentDate(date: string) {
  const locale = useLocale()
  return useHydrated() ? formatDate(date, locale, { year: 'always' }) : date
}
