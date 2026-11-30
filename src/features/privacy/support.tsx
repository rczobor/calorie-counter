import { Link } from '@tanstack/react-router'
import { ChevronRight } from 'lucide-react'
import { LIST_ROW_CLASS } from '@/components/page/list-row'
import { useMessages } from '@/i18n/messages'
import { ContactEmail, PublicDocument, Section } from './public-document'
import { messages } from './support.messages'

export function Support() {
  const t = useMessages(messages)
  return (
    <PublicDocument title={t.title}>
      <div className="space-y-2">
        <p>{t.contact(<ContactEmail />)}</p>
        <p>{t.neverSend}</p>
      </div>
      <Section title={t.connectHeading}>
        <p>{t.connect}</p>
      </Section>
      <Section title={t.saveHeading}>
        <p>{t.save}</p>
      </Section>
      <Section title={t.disconnectHeading}>
        <p>{t.disconnect}</p>
      </Section>
      <nav aria-label={t.documents} className="inset-group inset-rows">
        {(
          [
            ['/privacy', t.privacyNotice],
            ['/terms', t.terms],
          ] as const
        ).map(([to, title]) => (
          <Link key={to} to={to} className={LIST_ROW_CLASS}>
            <span className="min-w-0 flex-1">{title}</span>
            <ChevronRight
              className="size-4 shrink-0 text-muted-foreground"
              aria-hidden="true"
            />
          </Link>
        ))}
      </nav>
    </PublicDocument>
  )
}
