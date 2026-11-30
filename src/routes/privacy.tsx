import { createFileRoute } from '@tanstack/react-router'
import { PrivacyNotice } from '@/features/privacy/privacy-notice'

// Public text, prerendered so it reads without JavaScript
// (docs/adr/0002-prerender-public-documents.md).
export const Route = createFileRoute('/privacy')({
  component: PrivacyNotice,
})
