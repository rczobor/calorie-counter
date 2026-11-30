import { useHydrated } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { PageShell } from '@/components/page/page-shell'
import { SettingsBreadcrumbs } from '@/components/page/settings-breadcrumbs'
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

/** A public page of text, held to the consent screen's reading measure. */
export function PublicDocument({
  title,
  subtitle,
  children,
}: {
  title: string
  subtitle?: string
  children: ReactNode
}) {
  return (
    <PageShell
      title={title}
      subtitle={subtitle}
      breadcrumbs={<SettingsBreadcrumbs current={title} />}
      contentClassName="max-w-3xl"
    >
      <div className="mt-6 max-w-xl space-y-8 type-body text-foreground [&_p]:text-pretty">
        {children}
      </div>
    </PageShell>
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
