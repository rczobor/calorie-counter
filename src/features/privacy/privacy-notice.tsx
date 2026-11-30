import { PRIVACY_NOTICE_VERSION } from '../../../convex/lib/privacy'
import { PageShell } from '@/components/page/page-shell'
import { SettingsBreadcrumbs } from '@/components/page/settings-breadcrumbs'
import { useMessages } from '@/i18n/messages'
import { messages } from './privacy-notice.messages'
import {
  ContactEmail,
  OPERATOR,
  Section,
  useDocumentDate,
} from './public-document'

function List({ items }: { items: string[] }) {
  return (
    <ul className="list-disc space-y-1.5 pl-5">
      {items.map((item) => (
        <li key={item}>{item}</li>
      ))}
    </ul>
  )
}

/** Readable before sign-in: the root route renders it outside the auth gate. */
export function PrivacyNotice() {
  const t = useMessages(messages)
  const updated = useDocumentDate(PRIVACY_NOTICE_VERSION)
  const email = <ContactEmail />
  return (
    <PageShell
      title={t.title}
      subtitle={t.updated(updated)}
      breadcrumbs={<SettingsBreadcrumbs current={t.title} />}
      contentClassName="max-w-3xl"
    >
      <div className="mt-6 space-y-8 type-body text-foreground [&_p]:text-pretty">
        <p>{t.intro}</p>
        <Section title={t.controllerHeading}>
          <p>{t.controller(OPERATOR.name, email)}</p>
        </Section>
        <Section title={t.storesHeading}>
          <List items={t.stores} />
        </Section>
        <Section title={t.healthHeading}>
          <p>{t.health}</p>
        </Section>
        <Section title={t.whyHeading}>
          <List items={t.why} />
          <p className="type-subhead text-muted-foreground">{t.basis}</p>
        </Section>
        <Section title={t.whoHeading}>
          <List items={t.who} />
        </Section>
        <Section title={t.keepHeading}>
          <p>{t.keep}</p>
          <p>{t.shared}</p>
        </Section>
        <Section title={t.rightsHeading}>
          <p>{t.rights(email)}</p>
        </Section>
        <Section title={t.medicalHeading}>
          <p>{t.medical}</p>
          <p>{t.asIs}</p>
        </Section>
        <Section title={t.changesHeading}>
          <p>{t.changes}</p>
        </Section>
      </div>
    </PageShell>
  )
}
