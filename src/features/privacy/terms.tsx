import { PageShell } from '@/components/page/page-shell'
import { SettingsBreadcrumbs } from '@/components/page/settings-breadcrumbs'
import { useMessages } from '@/i18n/messages'
import {
  ContactEmail,
  OPERATOR,
  Section,
  useDocumentDate,
} from './public-document'
import { messages } from './terms.messages'

/** The day the terms last changed. */
const TERMS_DATE = '2026-11-30'

export function Terms() {
  const t = useMessages(messages)
  const updated = useDocumentDate(TERMS_DATE)
  return (
    <PageShell
      title={t.title}
      subtitle={t.updated(updated)}
      breadcrumbs={<SettingsBreadcrumbs current={t.title} />}
      contentClassName="max-w-3xl"
    >
      <div className="mt-6 space-y-8 type-body text-foreground [&_p]:text-pretty">
        <p>{t.intro(OPERATOR.name)}</p>
        <Section title={t.accountHeading}>
          <ul className="list-disc space-y-1.5 pl-5">
            {t.account.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </Section>
        <Section title={t.nutritionHeading}>
          <p>{t.nutrition}</p>
        </Section>
        <Section title={t.assistantsHeading}>
          <p>{t.assistants}</p>
        </Section>
        <Section title={t.useHeading}>
          <p>{t.use}</p>
        </Section>
        <Section title={t.contentHeading}>
          <p>{t.content}</p>
        </Section>
        <Section title={t.availabilityHeading}>
          <p>{t.availability}</p>
        </Section>
        <Section title={t.contactHeading}>
          <p>{t.contact(<ContactEmail />)}</p>
        </Section>
      </div>
    </PageShell>
  )
}
