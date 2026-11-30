import { createFileRoute } from '@tanstack/react-router'
import { Support } from '@/features/privacy/support'

// Public text, prerendered so it reads without JavaScript
// (docs/adr/0002-prerender-public-documents.md).
export const Route = createFileRoute('/support')({
  component: Support,
})
